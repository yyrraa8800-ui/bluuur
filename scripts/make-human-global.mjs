// Generates tfjs/human.global.js: the human.js library with an explicit
// globalThis.Human assignment appended. Needed because bundling human.js
// (a classic script) as an ES module tree-shakes the top-level `var Human`
// binding away while detector.js references it as a global.
import fs from "fs";

const src = fs.readFileSync("tfjs/human.js", "utf8");
fs.writeFileSync(
    "tfjs/human.global.js",
    src + "\n;globalThis.Human = Human;\n"
);
console.log("tfjs/human.global.js generated");
