// localDetection.js
// In-page detection backend for browsers without the chrome.offscreen API
// (Orion, Safari). The Human models run directly in the content script and
// results use the exact same shapes as the offscreen analyzer, so all
// decision/masking logic is shared with the Chrome build.

import { Detector } from "./detector.js";
import { loadImage } from "./helpers.js";

const detector = new Detector();
let modelsReady = null;
// human-readable analyzer state, surfaced in the popup's status panel
let analyzerState = "idle (loads on first image)";

const getAnalyzerState = () => analyzerState;

// Models load lazily on the first detection request so pages without
// media pay nothing.
const loadModelsOnce = () => {
    if (!modelsReady) {
        modelsReady = (async () => {
            const backends = ["humangl", "webgl", "wasm", "cpu"];
            analyzerState = "loading models";
            for (const backend of backends) {
                try {
                    await detector.initHuman(backend);
                    console.log("HB== models ready on backend:", backend);
                    analyzerState = "ready (" + backend + ")";
                    return true;
                } catch (e) {
                    console.warn(
                        "HB== backend failed:",
                        backend,
                        e?.message || e
                    );
                }
            }
            console.error(
                "HB== all backends failed to load models; media stays blurred (fail-safe)"
            );
            analyzerState = "failed to load models";
            return false;
        })();
    }
    return modelsReady;
};

const analyze = async (el, width, height) => {
    const tf = detector.human.tf;
    const tensor = tf.browser.fromPixels(el);
    try {
        const predictions = await detector.humanModelClassify(tensor);
        return {
            type: "detection",
            ...detector.analyzeDetections(predictions, width, height),
        };
    } finally {
        tf.dispose(tensor);
    }
};

// Last resort for CORS-blocked images: ask the background script (when the
// browser provides one) to fetch the bytes with host permissions.
const fetchViaBackground = (src) =>
    new Promise((resolve) => {
        try {
            chrome.runtime.sendMessage({ type: "fetchImage", src }, (r) => {
                void chrome.runtime.lastError;
                resolve(r?.dataUrl ?? null);
            });
        } catch (e) {
            resolve(null);
        }
    });

const loadDetectableImage = async (src) => {
    try {
        // data:/same-origin URLs and CORS-enabled hosts load directly
        return await loadImage(src);
    } catch (e) {
        const dataUrl = await fetchViaBackground(src);
        if (!dataUrl) throw new Error("image not loadable for detection");
        return await loadImage(dataUrl);
    }
};

const localImageDetection = async ({ src, width, height }) => {
    const ok = await loadModelsOnce();
    if (!ok) return { type: "error", message: "models not available" };
    try {
        const img = await loadDetectableImage(src);
        const w = img.naturalWidth || width || 224;
        const h = img.naturalHeight || height || 224;
        return await analyze(img, w, h);
    } catch (e) {
        return { type: "error", message: e?.message || "detection failed" };
    }
};

let activeFrame = false;

const localFrameDetection = async (canvas, video) => {
    const ok = await loadModelsOnce();
    if (!ok) return { result: "error" };
    if (activeFrame) return { result: "skipped" };
    activeFrame = true;
    try {
        const result = await analyze(canvas, canvas.width, canvas.height);
        return {
            type: "detectionResult",
            result,
            timestamp: video.currentTime,
        };
    } catch (e) {
        // tainted canvas (no-CORS video) or backend failure: report an
        // error so the loop counts it; the video stays blurred
        return { result: "error" };
    } finally {
        activeFrame = false;
    }
};

export { localImageDetection, localFrameDetection, getAnalyzerState };
