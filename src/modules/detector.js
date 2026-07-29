// detector.js
// Human-based face/gender analyzer. NSFW model removed.

const HUMAN_CONFIG = {
    modelBasePath: "https://cdn.jsdelivr.net/npm/@vladmandic/human/models/",
    backend: "humangl",
    // debug: true,
    cacheSensitivity: 0.9,
    warmup: "none",
    async: true,
    filter: {
        enabled: false,
        // width: 224,
        // height: 224,
    },
    face: {
        enabled: true,
        iris: { enabled: false },
        mesh: { enabled: false },
        emotion: { enabled: false },
        detector: {
            modelPath: "blazeface.json",
            maxDetected: 2,
            minConfidence: 0.25,
        },
        description: {
            enabled: true,
            modelPath: "faceres.json",
        },
    },
    body: {
        enabled: false,
    },
    hand: {
        enabled: false,
    },
    gesture: {
        enabled: false,
    },
    object: {
        enabled: false,
    },
};

// No NSFW classes/config required

class Detector {
    constructor() {
        this._human = null;
    }

    get human() {
        return this._human;
    }

    // NSFW model removed

    initHuman = async () => {
        this._human = new Human.Human(HUMAN_CONFIG);
        await this._human.load();
        this._human.tf.enableProdMode();
        // warmup the model
        const tensor = this._human.tf.zeros([1, 224, 224, 3]);
        await this._human.detect(tensor);
        this._human.tf.dispose(tensor);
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

    // Analyze face results and produce normalized boxes and female presence
    analyzeDetections = (detections, imgWidth, imgHeight) => {
        const faces = Array.isArray(detections?.face) ? detections.face : [];
        const MIN_AGE = 14;
        const resultFaces = faces.map((face) => {
            const box = face?.box || [0, 0, 0, 0];
            const [x, y, w, h] = box;
            // Use raw normalized coordinates without post shifts
            const nx = imgWidth ? Math.max(0, x / imgWidth) : 0;
            const ny = imgHeight ? Math.max(0, y / imgHeight) : 0;
            const nw = imgWidth ? Math.max(0, w / imgWidth) : 0;
            const nh = imgHeight ? Math.max(0, h / imgHeight) : 0;
            return {
                box: { x: nx, y: ny, width: nw, height: nh },
                gender: face?.gender,
                genderScore: face?.genderScore,
                age: face?.age,
                score: face?.score ?? face?.boxScore ?? 0,
            };
        });

        const femalePresent = resultFaces.some(
            (f) => (f.age ?? 0) >= MIN_AGE && f.gender === "female" && (f.genderScore ?? 0) > 0.25
        );

        return { femalePresent, faces: resultFaces };
    };
}

// export Detector with HUMAN_CONFIG accessor via instance.human
export { Detector };
