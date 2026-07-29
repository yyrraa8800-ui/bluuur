import { Detector } from "./modules/detector.js";
import Queue from "./modules/queues.js";
import Settings from "./modules/settings.js";

var settings;
var queue;
var detector = new Detector();
// resolves true when models are usable, false when every backend failed
var modelsReady = Promise.resolve(false);
// human-readable analyzer state, surfaced in the popup's status panel
var modelState = "starting";
var detectionCount = 0;

// Try progressively simpler backends so detection always comes up somewhere:
// humangl -> webgl -> wasm -> cpu (slow but universal)
const loadModels = async () => {
    const backends = ["humangl", "webgl", "wasm", "cpu"];
    modelState = "loading models";
    for (const backend of backends) {
        try {
            await detector.initHuman(backend);
            console.log("HB== models ready on backend:", backend);
            modelState = "ready (" + backend + ")";
            return true;
        } catch (e) {
            console.warn("HB== backend failed:", backend, e?.message || e);
        }
    }
    console.error(
        "HB== all backends failed to load models; media stays blurred (fail-safe)"
    );
    modelState = "failed to load models";
    return false;
};

const handleImageDetection = async (request, sender, sendResponse) => {
    await initPromise;
    const ok = await modelsReady;
    if (!ok) {
        sendResponse({ type: "error", message: "models not available" });
        return;
    }
    queue.add(
        request.image,
        (result) => {
            sendResponse(result);
        },
        (error) => {
            error.type = "error";
            sendResponse(error);
        }
    );
};
let activeFrame = false;
let frameImage = new Image();

const handleVideoDetection = async (request, sender, sendResponse) => {
    const { frame } = request;
    const { data, timestamp } = frame;
    await initPromise;
    const ok = await modelsReady;
    if (!ok) {
        sendResponse({ result: "error" });
        return;
    }
    if (activeFrame) {
        sendResponse({ result: "skipped" });
        return;
    }
    activeFrame = true;
    frameImage.onload = () => {
        runDetection(frameImage, true)
            .then((result) => {
                activeFrame = false;
                sendResponse({ type: "detectionResult", result, timestamp });
            })
            .catch((e) => {
                console.log("HB== error in detectImage", e);
                activeFrame = false;
                sendResponse({ result: "error" });
            });
    };
    frameImage.onerror = (e) => {
        console.log("HB== image error", e);
        activeFrame = false;
        sendResponse({ result: "error" });
    };
    frameImage.src = data;
};

const startListening = () => {
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.type === "imageDetection") {
            handleImageDetection(request, sender, sendResponse);
        }
        if (request.type === "videoDetection") {
            handleVideoDetection(request, sender, sendResponse);
        }
        if (request.type === "analyzerStatus") {
            sendResponse({ state: modelState, detections: detectionCount });
        }
        return true;
    });
};

const runDetection = async (img, isVideo = false) => {
    if (!settings?.shouldDetect() || !img) return false;
    const tf = detector.human.tf;
    const tensor = tf.browser.fromPixels(img);
    try {
        const predictions = await detector.humanModelClassify(tensor);
        const width = img.width || img.naturalWidth || 224;
        const height = img.height || img.naturalHeight || 224;
        const analyzed = detector.analyzeDetections(predictions, width, height);
        detectionCount++;
        // Structured result for both images and video frames:
        // { shouldBlur, reasons, femalePresent, faces, bodies }
        return { type: "detection", ...analyzed };
    } catch (e) {
        console.log("HB== error in runDetection", e);
        return { type: "error", message: e?.message || "runDetection error" };
    } finally {
        tf.dispose(tensor);
        activeFrame = false;
    }
};

const init = async () => {
    let stored;
    try {
        stored = await new Promise((resolve) => {
            chrome.runtime.sendMessage({ type: "getSettings" }, (response) => {
                void chrome.runtime.lastError;
                resolve(response);
            });
        });
    } catch (e) {
        console.warn("HB== could not fetch settings, using defaults", e);
    }
    // Fresh installs may not have stored settings yet — Settings falls back
    // to defaults, and detection must never depend on this succeeding
    settings = await Settings.init(stored?.["hb-settings"]);
    console.log("HB== settings loaded", settings.getSettings());

    queue = new Queue(runDetection);
    modelsReady = loadModels();
    await modelsReady;
};

// Attach the message listener synchronously, before any async setup:
// requests that arrive while settings/models are still loading wait on
// initPromise/modelsReady instead of going unanswered ("port closed")
startListening();
const initPromise = init();
