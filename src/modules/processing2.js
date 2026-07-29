import {
    calcResize,
    loadVideo,
    getCanvas,
    emitEvent,
    requestIdleCB,
    canvToBlob,
} from "./helpers";
import { removeBlurryStart } from "./style";
import { STATUSES } from "../constants.js";

const FRAME_RATE = 1000 / 25; // 25 fps

// threshold for number of consecutive frames that need to be positive for the image to be considered positive
const POSITIVE_THRESHOLD = 1; //at 25 fps, this is 0.04 seconds of consecutive positive detections
// threshold for number of consecutive frames that need to be negative for the image to be considered negative
const NEGATIVE_THRESHOLD = 3; //at 25 fps, this is 0.12 seconds of consecutive negative detections
/**
 * Object containing the possible results of image processing.
 * @typedef {Object} RESULTS
 * @property {string} CLEAR - Indicates that the image is clear and safe to display.
 * @property {string} NSFW - Indicates that the image contains NSFW content and should be blurred.
 * @property {string} FACE - Indicates that the image contains a face and should be blurred.
 * @property {string} ERROR - Indicates that an error occurred during processing.
 */
const RESULTS = {
    CLEAR: "CLEAR",
    NSFW: "NSFW",
    FACE: "FACE",
    ERROR: "ERROR",
};

let activeFrame = false;
let canv, ctx;

const ensureMaskContainer = (img) => {
    if (img.closest && img.closest('.hb-mask-container')) return img.closest('.hb-mask-container');
    const wrapper = document.createElement('span');
    wrapper.className = 'hb-mask-container';
    // Insert wrapper before img and move img inside
    const parent = img.parentNode;
    if (parent) parent.insertBefore(wrapper, img);
    wrapper.appendChild(img);
    return wrapper;
};

const clearFaceWindows = (wrapper) => {
    wrapper.querySelectorAll('.hb-mask-window').forEach((el) => el.remove());
};

const computeBackgroundMapping = (img, clientW, clientH) => {
    const url = img.currentSrc || img.src;
    const style = getComputedStyle(img);
    const fit = style.objectFit || 'fill';
    const pos = style.objectPosition || '50% 50%';
    const naturalW = img.naturalWidth || clientW;
    const naturalH = img.naturalHeight || clientH;
    const imgRatio = naturalW / naturalH;
    const boxRatio = clientW / clientH;

    let bgW = clientW;
    let bgH = clientH;
    if (fit === 'cover') {
        if (imgRatio > boxRatio) {
            bgH = clientH; bgW = Math.ceil(clientH * imgRatio);
        } else {
            bgW = clientW; bgH = Math.ceil(clientW / imgRatio);
        }
    } else if (fit === 'contain') {
        if (imgRatio > boxRatio) {
            bgW = clientW; bgH = Math.ceil(clientW / imgRatio);
        } else {
            bgH = clientH; bgW = Math.ceil(clientH * imgRatio);
        }
    }

    const parsePos = (token, total, bg) => {
        if (!token) return (total - bg) / 2;
        token = token.trim().toLowerCase();
        if (token.endsWith('%')) return (parseFloat(token) / 100) * (total - bg);
        if (token.endsWith('px')) return parseFloat(token);
        if (token === 'left' || token === 'top') return 0;
        if (token === 'right' || token === 'bottom') return total - bg;
        // center/default
        return (total - bg) / 2;
    };
    const [posX, posY] = (pos || '').split(' ');
    const px = parsePos(posX || '50%', clientW, bgW);
    const py = parsePos(posY || '50%', clientH, bgH);

    return { url, bgW, bgH, px, py };
};

const applyFaceWindows = (img, analyzed) => {
    const wrapper = ensureMaskContainer(img);
    const clientW = img.clientWidth;
    const clientH = img.clientHeight;
    // Hide original IMG to avoid any flash
    img.classList.add('hb-hidden');
    // Base blurred layer as background on a sibling overlay
    let base = wrapper.querySelector('.hb-mask-base');
    if (!base) {
        base = document.createElement('span');
        base.className = 'hb-mask-base';
        wrapper.appendChild(base);
    }
    const mapping = computeBackgroundMapping(img, clientW, clientH);
    base.style.backgroundImage = `url("${mapping.url}")`;
    base.style.backgroundSize = `${mapping.bgW}px ${mapping.bgH}px`;
    base.style.backgroundPosition = `${mapping.px}px ${mapping.py}px`;

    clearFaceWindows(wrapper);
    if (!analyzed?.faces?.length) return;
    if (!clientW || !clientH) return;

    analyzed.faces.forEach((f) => {
        const bx = Math.max(0, Math.min(1, f.box?.x ?? 0));
        const by = Math.max(0, Math.min(1, f.box?.y ?? 0));
        const bw = Math.max(0, Math.min(1, f.box?.width ?? 0));
        const bh = Math.max(0, Math.min(1, f.box?.height ?? 0));
        if (bw <= 0 || bh <= 0) return;

        const win = document.createElement('span');
        win.className = 'hb-mask-window';
        const left = bx * clientW;
        const top = by * clientH;
        const width = bw * clientW;
        const height = bh * clientH;
        win.style.left = left + 'px';
        win.style.top = top + 'px';
        win.style.width = width + 'px';
        win.style.height = height + 'px';
        // Use same mapping as base, offset by the window's position so only the face shows
        win.style.backgroundImage = `url("${mapping.url}")`;
        win.style.backgroundSize = `${mapping.bgW}px ${mapping.bgH}px`;
        win.style.backgroundPosition = `${mapping.px - left}px ${mapping.py - top}px`;

        wrapper.appendChild(win);
    });
};

const processImage = (node, STATUSES) => {
    try {
        node.dataset.HBstatus = STATUSES.PROCESSING;
        chrome.runtime.sendMessage(
            {
                type: "imageDetection",
                image: {
                    src: node.src,
                    width: node.width || node.naturalWidth,
                    height: node.height || node.naturalHeight,
                },
            },
            (response) => {
                // console.log("HB== handleElementProcessing", response, node)
                removeBlurryStart(node);
                if (response?.type === "error") {
                    console.warn("HB==Error while processing image", response);
                    node.dataset.HBstatus = STATUSES.ERROR;
                    return;
                }
                // Default: keep blurred unless explicitly safe
                node.dataset.HBstatus = STATUSES.PROCESSED;
                if (response?.type === 'faces') {
                    const femalePresent = !!response.femalePresent;
                    if (femalePresent) {
                        // Keep blurred and reveal all faces
                        applyFaceWindows(node, response);
                        node.dataset.HBresult = 'face';
                    } else {
                        // No females present: unblur fully
                        const _wrapper = node.closest?.('.hb-mask-container');
                        const base = _wrapper?.querySelector?.('.hb-mask-base');
                        if (base) base.remove();
                        node.classList.remove('hb-hidden');
                        if (_wrapper) clearFaceWindows(_wrapper);
                        delete node.dataset.HBresult;
                    }
                } else if (response === false) {
                    // Unknown => stay blurred (do nothing)
                    node.classList.add('hb-blur');
                    node.dataset.HBresult = 'unknown';
                } else {
                    // Unknown shape => stay blurred
                    node.classList.add('hb-blur');
                    node.dataset.HBresult = 'unknown';
                }
            }
        );
    } catch (e) {
        console.log("HB==ERROR", e);
    }
};

const processFrame = async (video, { width, height }) => {
    if (!video || video.ended) {
        return;
    }
    return new Promise(async (resolve, reject) => {
        try {
            ctx.drawImage(video, 0, 0, width, height);

            const blob = await canvToBlob(canv, {
                type: "image/jpeg",
                quality: 0.6,
            });
            let data = URL.createObjectURL(blob);
            chrome.runtime.sendMessage(
                {
                    type: "videoDetection",
                    frame: {
                        data: data,
                        timestamp: video.currentTime,
                    },
                },
                (response) => {
                    // revoke the object url to free up memory
                    URL.revokeObjectURL(data);
                    resolve(response);
                }
            );
        } catch (e) {
            reject(e);
        }
    });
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
        video.classList.remove("hb-blur");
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
                        .then(({ result, timestamp }) => {
                            if (result === "error") {
                                throw new Error("HB==Error from processFrame");
                            }

                            // if frame was skipped, don't process it
                            if (result === "skipped") {
                                // console.log( "skipped frame");
                                return;
                            }

                            // if the frame is too old, don't process it
                            if (video.currentTime - timestamp > 0.5) {
                                // console.log("too old frame");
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
        // remove onplay listener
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

        removeBlurryStart(node);

        // start the video detection loop but don't block the main thread
        requestIdleCB(() => {
            videoDetectionLoop(node, { width: newWidth, height: newHeight });
        });
    } catch (e) {
        console.log("HB== processVideo error", e);
    }
};

const processVideoDetections = (result, video) => {
    const prevResult = video.dataset.HBresult;
    const isPrevResultClear = prevResult === RESULTS.CLEAR || !prevResult;
    const currentPositiveCount = parseInt(video.HBpositiveCount ?? 0);
    const currentNegativeCount = parseInt(video.HBnegativeCount ?? 0);
    let shouldBlur = null;

    if (result === "nsfw") {
        video.dataset.HBresult = RESULTS.NSFW;
        video.HBpositiveCount = currentPositiveCount + !isPrevResultClear;
        video.HBnegativeCount = 0;
        // if the positive count is greater than the threshold (i.e it's not a momentary blip), add the blur
        if (currentPositiveCount + !isPrevResultClear >= POSITIVE_THRESHOLD) {
            // video.pause()
            shouldBlur = true;
            video.HBpositiveCount = 0;
        }
    } else if (result === "face") {
        video.dataset.HBresult = RESULTS.FACE;
        video.HBpositiveCount = currentPositiveCount + !isPrevResultClear;
        video.HBnegativeCount = 0;
        // if the positive count is greater than the threshold (i.e it's not a momentary blip), add the blur
        if (currentPositiveCount + !isPrevResultClear >= POSITIVE_THRESHOLD) {
            // video.pause()
            shouldBlur = true;
            video.HBpositiveCount = 0;
        }
    } else {
        video.dataset.HBresult = RESULTS.CLEAR;
        video.HBnegativeCount = currentNegativeCount + isPrevResultClear;
        video.HBpositiveCount = 0;
        // if the negative count is greater than the threshold (i.e it's not a momentary blip), remove the blur
        if (currentNegativeCount + isPrevResultClear >= NEGATIVE_THRESHOLD) {
            shouldBlur = false;
            video.HBnegativeCount = 0;
        }
    }

    if (shouldBlur !== null) {
        shouldBlur
            ? video.classList.add("hb-blur")
            : video.classList.remove("hb-blur");
    }
};
export { processImage, processVideo };
