// detector.js
// Human-based face + body analyzer with a fail-safe "when not sure, blur" policy.
//
// Detection stack:
// - blazeface (rotation enabled) + facemesh: finds faces at many angles/tilts
// - faceres: gender + age per face
// - movenet-multipose: finds up to 6 bodies in any pose, even when the face
//   is turned away or undetectable
//
// All models are bundled locally with the extension (src/assets/models/human/)
// so detection works offline and never depends on a CDN.

const MODELS_PATH = (() => {
    try {
        return chrome.runtime.getURL("src/assets/models/human/");
    } catch (e) {
        return "../assets/models/human/";
    }
})();

const HUMAN_CONFIG = {
    modelBasePath: MODELS_PATH,
    backend: "humangl",
    // 0 disables result caching: every frame is analyzed fresh so video
    // detections never go stale while people move around
    cacheSensitivity: 0,
    warmup: "none",
    async: true,
    filter: {
        enabled: false,
    },
    face: {
        enabled: true,
        iris: { enabled: false },
        emotion: { enabled: false },
        // mesh + rotation align tilted/turned faces before analysis, which
        // makes both detection and gender classification work at far more
        // positions than the frontal-only default
        mesh: { enabled: true, modelPath: "facemesh.json" },
        detector: {
            modelPath: "blazeface.json",
            rotation: true,
            maxDetected: 20,
            minConfidence: 0.15,
            iouThreshold: 0.1,
            skipFrames: 0,
            skipTime: 0,
        },
        description: {
            enabled: true,
            modelPath: "faceres.json",
            skipFrames: 0,
            skipTime: 0,
            minConfidence: 0.1,
        },
    },
    body: {
        enabled: true,
        modelPath: "movenet-multipose.json", // multi-person, any pose
        maxDetected: 6,
        minConfidence: 0.2,
        skipFrames: 0,
        skipTime: 0,
    },
    hand: { enabled: false },
    gesture: { enabled: false },
    object: { enabled: false },
    segmentation: { enabled: false },
};

// ---- decision thresholds (fail-safe: when not sure -> blur) ----
// faces younger than this never trigger the blur on their own
const MIN_AGE = 14;
// a face only counts as "safely male" above this gender confidence;
// anything less certain is treated as possibly female -> blur
const MALE_CONFIDENCE = 0.6;
// min body score for a body with no visible face to force a blur
const BODY_TRIGGER_SCORE = 0.3;
// min keypoint score for a body's head landmarks to be used for matching
const HEAD_KP_SCORE = 0.2;
// how much a face box is expanded when pairing it with a body's head
const FACE_MATCH_EXPAND = 1.9;

const HEAD_KEYPOINTS = ["nose", "leftEye", "rightEye", "leftEar", "rightEar"];

const clamp01 = (v) => Math.max(0, Math.min(1, v));

// Normalize a detection box to 0..1 coordinates. Prefers the library's own
// normalized boxRaw; falls back to dividing the pixel box by the frame size.
const toNormBox = (raw, px, w, h) => {
    let b;
    if (Array.isArray(raw) && raw.length === 4) {
        b = raw;
    } else if (Array.isArray(px) && px.length === 4) {
        b = [
            px[0] / (w || 1),
            px[1] / (h || 1),
            px[2] / (w || 1),
            px[3] / (h || 1),
        ];
    } else {
        b = [0, 0, 0, 0];
    }
    const x = clamp01(b[0]);
    const y = clamp01(b[1]);
    return {
        x,
        y,
        width: Math.min(1 - x, Math.max(0, b[2])),
        height: Math.min(1 - y, Math.max(0, b[3])),
    };
};

const expandBox = (box, factor) => {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const w = box.width * factor;
    const h = box.height * factor;
    return { x: cx - w / 2, y: cy - h / 2, width: w, height: h };
};

// female  -> triggers blur
// male    -> confidently male, safe
// child   -> under MIN_AGE, doesn't trigger blur
// unknown -> can't tell -> fail-safe, triggers blur
const classifyFace = (f) => {
    if (typeof f.age === "number" && f.age > 0 && f.age < MIN_AGE)
        return "child";
    if (f.gender === "female") return "female";
    if (f.gender === "male" && (f.genderScore ?? 0) >= MALE_CONFIDENCE)
        return "male";
    return "unknown";
};

// Normalized head landmark positions (nose/eyes/ears) of a detected body
const headPoints = (body, w, h) => {
    const kps = Array.isArray(body?.keypoints) ? body.keypoints : [];
    const pts = [];
    for (const kp of kps) {
        if (!HEAD_KEYPOINTS.includes(kp?.part)) continue;
        if ((kp?.score ?? 0) < HEAD_KP_SCORE) continue;
        let x, y;
        if (Array.isArray(kp.positionRaw)) {
            [x, y] = kp.positionRaw;
        } else if (kp.positionRaw && typeof kp.positionRaw === "object") {
            ({ x, y } = kp.positionRaw);
        } else if (Array.isArray(kp.position)) {
            x = kp.position[0] / (w || 1);
            y = kp.position[1] / (h || 1);
        } else if (kp.position && typeof kp.position === "object") {
            x = kp.position.x / (w || 1);
            y = kp.position.y / (h || 1);
        }
        if (typeof x === "number" && typeof y === "number")
            pts.push({ x: clamp01(x), y: clamp01(y) });
    }
    return pts;
};

// A body belongs to a face when one of its head landmarks falls inside the
// (expanded) face box; without confident head landmarks, fall back to the
// face center sitting in the upper part of the body box.
const faceMatchesBody = (face, body) => {
    const fb = expandBox(face.box, FACE_MATCH_EXPAND);
    if (body.head.length) {
        return body.head.some(
            (p) =>
                p.x >= fb.x &&
                p.x <= fb.x + fb.width &&
                p.y >= fb.y &&
                p.y <= fb.y + fb.height
        );
    }
    const cx = face.box.x + face.box.width / 2;
    const cy = face.box.y + face.box.height / 2;
    const bb = body.box;
    return (
        cx >= bb.x &&
        cx <= bb.x + bb.width &&
        cy >= bb.y &&
        cy <= bb.y + bb.height * 0.6
    );
};

class Detector {
    constructor() {
        this._human = null;
    }

    get human() {
        return this._human;
    }

    initHuman = async (backend) => {
        const config = backend ? { ...HUMAN_CONFIG, backend } : HUMAN_CONFIG;
        this._human = new Human.Human(config);
        await this._human.load();
        this._human.tf.enableProdMode();
        // warmup the models
        const tensor = this._human.tf.zeros([1, 224, 224, 3]);
        const result = await this._human.detect(tensor);
        this._human.tf.dispose(tensor);
        if (!result || result.error) {
            throw new Error(
                "Human warmup failed: " + (result?.error || "no result")
            );
        }
        console.log("HB==Human model warmed up");
    };

    humanModelClassify = async (tensor, needToResize) => {
        if (!this._human) await this.initHuman();
        return new Promise((resolve, reject) => {
            const promise = needToResize
                ? this._human.detect(tensor, {
                      filter: {
                          enabled: true,
                          width: needToResize?.newWidth,
                          height: needToResize?.newHeight,
                      },
                  })
                : this._human.detect(tensor);
            promise
                .then((res) => {
                    resolve(res);
                })
                .catch((err) => {
                    reject(err);
                });
        });
    };

    // Analyze face + body results and decide whether the frame should be
    // blurred. Blur triggers (any one is enough):
    // - a female face (age >= MIN_AGE, or age unknown)
    // - a face whose gender can't be confidently determined
    // - a body with no matching detected face (person facing away, etc.)
    analyzeDetections = (detections, imgWidth, imgHeight) => {
        const faces = Array.isArray(detections?.face) ? detections.face : [];
        const bodies = Array.isArray(detections?.body) ? detections.body : [];

        const resultFaces = faces.map((face) => {
            const entry = {
                box: toNormBox(face?.boxRaw, face?.box, imgWidth, imgHeight),
                gender: face?.gender,
                genderScore: face?.genderScore,
                age: face?.age,
                score: face?.score ?? face?.boxScore ?? 0,
            };
            entry.category = classifyFace(entry);
            return entry;
        });

        const resultBodies = bodies.map((body) => ({
            box: toNormBox(body?.boxRaw, body?.box, imgWidth, imgHeight),
            score: body?.score ?? 0,
            head: headPoints(body, imgWidth, imgHeight),
        }));

        const reasons = [];
        if (resultFaces.some((f) => f.category === "female"))
            reasons.push("female-face");
        if (resultFaces.some((f) => f.category === "unknown"))
            reasons.push("unverified-face");
        for (const b of resultBodies) {
            if (b.score < BODY_TRIGGER_SCORE) continue;
            if (!resultFaces.some((f) => faceMatchesBody(f, b))) {
                reasons.push("unmatched-body");
                break;
            }
        }

        return {
            shouldBlur: reasons.length > 0,
            reasons,
            femalePresent: resultFaces.some((f) => f.category === "female"),
            faces: resultFaces,
            bodies: resultBodies,
        };
    };
}

// export Detector with HUMAN_CONFIG accessor via instance.human
export { Detector };
