import {
    calcResize,
    loadVideo,
    getCanvas,
    requestIdleCB,
    canvToBlob,
} from "./helpers";
import { STATUSES } from "../constants.js";
import {
    applyImageMask,
    resetImageMask,
    clearImageMask,
    updateVideoReveal,
    deactivateVideoReveal,
} from "./reveal.js";

const FRAME_RATE = 1000 / 25; // 25 fps

// Fail-safe timing: blur is applied *instantly* on any positive detection,
// but removing it needs this many consecutive clear detections, so momentary
// misses never reveal anything.
const UNBLUR_STREAK = 6;

// The offscreen analyzer takes a few seconds to boot after install/startup;
// requests sent before its listener exists get no response. Retry instead of
// giving up (the element stays fully blurred in the meantime).
const IMG_RETRY_MAX = 12;
const IMG_RETRY_DELAY = 3000; // ms

let activeFrame = false;
let canv, ctx;

// ---- detection transports ----
// Default: send to the offscreen analyzer via extension messaging (Chrome).
// The Orion/Safari build swaps these for in-page detection with
// setDetectionBackend, since those browsers lack the offscreen API.
const chromeImageDetection = (image) =>
    new Promise((resolve) => {
        chrome.runtime.sendMessage(
            { type: "imageDetection", image },
            (response) => {
                void chrome.runtime.lastError;
                resolve(response);
            }
        );
    });

const chromeFrameDetection = async (canvas, video) => {
    const blob = await canvToBlob(canvas, {
        type: "image/jpeg",
        quality: 0.6,
    });
    const data = URL.createObjectURL(blob);
    return new Promise((resolve) => {
        chrome.runtime.sendMessage(
            {
                type: "videoDetection",
                frame: { data, timestamp: video.currentTime },
            },
            (response) => {
                void chrome.runtime.lastError;
                // revoke the object url to free up memory
                URL.revokeObjectURL(data);
                resolve(response);
            }
        );
    });
};

let imageDetectionFn = chromeImageDetection;
let frameDetectionFn = chromeFrameDetection;

const setDetectionBackend = (backend) => {
    if (backend?.image) imageDetectionFn = backend.image;
    if (backend?.frame) frameDetectionFn = backend.frame;
};

// Remove both the class-based and the inline blur applied at observe time
const clearElementBlur = (node) => {
    node.classList.remove("hb-blur");
    if (node.style?.filter) node.style.filter = "";
};

const processImage = (node, STATUSES) => {
    try {
        const url = node.currentSrc || node.src;
        if (!url) {
            // srcset-only image not resolved yet: wait for it to load
            node.addEventListener("load", () => processImage(node, STATUSES), {
                once: true,
            });
            return;
        }
        node.dataset.HBstatus = STATUSES.PROCESSING;
        // Fail-safe: fully blur the current src (no windows) while detecting.
        // Covers clicked thumbnails/lightboxes that swap in a new src — the
        // new picture starts fully blurred, then faces get assigned.
        resetImageMask(node);
        imageDetectionFn({
            src: url,
            width: node.width || node.naturalWidth,
            height: node.height || node.naturalHeight,
        })
            .then((response) => {
                if (response === undefined) {
                    // no listener answered: offscreen doc still booting.
                    // Element stays fully blurred; try again shortly.
                    const tries = parseInt(node.dataset.HBretries ?? 0) + 1;
                    node.dataset.HBretries = tries;
                    if (tries <= IMG_RETRY_MAX) {
                        setTimeout(
                            () => processImage(node, STATUSES),
                            IMG_RETRY_DELAY
                        );
                        return;
                    }
                }
                if (response?.type === "detection") {
                    node.dataset.HBstatus = STATUSES.PROCESSED;
                    if (response.shouldBlur) {
                        // keep body blurred, reveal the faces
                        node.dataset.HBresult = "blur";
                        applyImageMask(node, response.faces);
                    } else {
                        // confidently clear: unblur fully
                        node.dataset.HBresult = "clear";
                        clearImageMask(node);
                        clearElementBlur(node);
                    }
                } else {
                    // error or unknown result -> when not sure, blur everything
                    if (response?.type === "error")
                        console.warn(
                            "HB==Error while processing image",
                            response
                        );
                    node.dataset.HBstatus =
                        response?.type === "error"
                            ? STATUSES.ERROR
                            : STATUSES.PROCESSED;
                    node.dataset.HBresult = "unknown";
                    resetImageMask(node);
                }
            })
            .catch((e) => {
                // transport itself failed: stay blurred
                console.warn("HB== image detection failed", e);
                node.dataset.HBstatus = STATUSES.ERROR;
                node.dataset.HBresult = "unknown";
                resetImageMask(node);
            });
    } catch (e) {
        console.log("HB==ERROR", e);
    }
};

const processFrame = async (video, { width, height }) => {
    if (!video || video.ended) {
        return;
    }
    ctx.drawImage(video, 0, 0, width, height);
    return frameDetectionFn(canv, video);
};

const videoDetectionLoop = async (video, { width, height }) => {
    // get the current timestamp
    const currTime = performance.now();

    if (!video?.HBprevTime) {
        video.HBprevTime = currTime;
    }

    // calculate the time difference
    const diffTime = currTime - video.HBprevTime;

    if (video.dataset.HBstatus === STATUSES.DISABLED) {
        clearElementBlur(video);
        deactivateVideoReveal(video);
    }
    if (
        !video.ended &&
        !video.paused &&
        video.dataset.HBstatus !== STATUSES.DISABLED
    ) {
        try {
            if (diffTime >= FRAME_RATE) {
                // store the current timestamp
                video.HBprevTime = currTime;

                if (!activeFrame) {
                    activeFrame = true;
                    processFrame(video, { width, height })
                        .then((response) => {
                            if (!response) return;
                            const { result, timestamp } = response;
                            if (
                                result === "error" ||
                                result?.type === "error"
                            ) {
                                throw new Error("HB==Error from processFrame");
                            }

                            // if frame was skipped, don't process it
                            if (result === "skipped") {
                                return;
                            }

                            // if the frame is too old, don't process it
                            if (
                                timestamp !== undefined &&
                                video.currentTime - timestamp > 0.5
                            ) {
                                return;
                            }

                            // process the result
                            processVideoDetections(result, video);
                        })
                        .catch((error) => {
                            throw error;
                        })
                        .finally(() => {
                            activeFrame = false;
                        });
                }
            }
        } catch (error) {
            console.log("HB==Video detection loop error", error, video);
            video.dataset.HBerrored =
                parseInt(video.dataset.HBerrored ?? 0) + 1;
        }
    }

    if (video.dataset.HBerrored > 10) {
        // give up on detection; the video stays blurred (fail-safe)
        video.onplay = null;
        cancelAnimationFrame(video.HBrafId);
        video.removeAttribute("crossorigin");
        return;
    }
    if (!video.paused) {
        video.HBrafId = requestAnimationFrame(() =>
            videoDetectionLoop(video, { width, height })
        );
    } else {
        video.onplay = () => {
            video.HBrafId = requestAnimationFrame(() =>
                videoDetectionLoop(video, { width, height })
            );
        };
    }
};

const processVideo = async (node) => {
    try {
        node.dataset.HBstatus = STATUSES.LOADING;
        await loadVideo(node);
        node.dataset.HBstatus = STATUSES.PROCESSING;
        const { newWidth, newHeight } = calcResize(
            node.videoWidth ?? node.clientWidth,
            node.videoHeight ?? node.clientHeight,
            "video"
        );
        if (!canv) {
            canv = getCanvas(newWidth, newHeight, true);
            ctx = canv.getContext("2d", {
                alpha: false,
                willReadFrequently: true,
            });
        }
        // set the width and height of the video
        node.width = newWidth;
        node.height = newHeight;

        if (canv.width !== newWidth || canv.height !== newHeight) {
            canv.width = newWidth;
            canv.height = newHeight;
        }

        // start the video detection loop but don't block the main thread
        requestIdleCB(() => {
            videoDetectionLoop(node, { width: newWidth, height: newHeight });
        });
    } catch (e) {
        console.log("HB== processVideo error", e);
    }
};

const processVideoDetections = (result, video) => {
    // structured detection result from the offscreen analyzer
    if (result && typeof result === "object" && result.type === "detection") {
        if (result.shouldBlur) {
            // blur immediately — no threshold on the way in
            video.HBclearStreak = 0;
            video.dataset.HBresult = "blur";
            video.classList.add("hb-blur");
            updateVideoReveal(video, result.faces);
        } else {
            const streak = (video.HBclearStreak ?? 0) + 1;
            video.HBclearStreak = streak;
            if (streak >= UNBLUR_STREAK) {
                video.dataset.HBresult = "clear";
                clearElementBlur(video);
                deactivateVideoReveal(video);
            }
            // while the streak builds, stay blurred
        }
        return;
    }
    // anything else (errors, unknown shapes): keep the current state —
    // a blurred video stays blurred
};
export { processImage, processVideo, setDetectionBackend };
