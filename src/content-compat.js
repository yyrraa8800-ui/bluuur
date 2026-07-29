// content-compat.js
// Entry point for the Orion/Safari build: same observers, styling, and
// decision logic as the Chrome build, but the Human models run directly in
// the page (localDetection) because these browsers have no offscreen API.
// Every chrome.* call in the shared modules is guarded so a missing or
// partial WebExtension implementation degrades to "blur everything"
// instead of crashing.

// Some WebKit-based browsers only expose the `browser` namespace
if (typeof globalThis.chrome === "undefined" && globalThis.browser) {
    globalThis.chrome = globalThis.browser;
}

// Human library (generated wrapper that pins the `Human` global used by
// detector.js — see scripts/make-human-global.mjs)
import "../tfjs/human.global.js";

import {
    attachObserversListener,
    initMutationObserver,
    killObserver,
} from "./modules/observers";
import Settings from "./modules/settings";
import { attachStyleListener } from "./modules/style";
import { setDetectionBackend } from "./modules/processing2";
import {
    localImageDetection,
    localFrameDetection,
} from "./modules/localDetection";

setDetectionBackend({
    image: localImageDetection,
    frame: localFrameDetection,
});

const attachAllListeners = () => {
    attachStyleListener();
    attachObserversListener();

    // listen for getCurrentWebsite from popup.js (top frame only)
    if (window.self === window.top) {
        try {
            chrome.runtime.onMessage.addListener(
                (request, sender, sendResponse) => {
                    if (request.type === "getCurrentWebsite") {
                        sendResponse({
                            currentWebsite: window.location.hostname,
                        });
                    }
                }
            );
        } catch (e) {}
    }
};

console.log("HB== compat content script active on", window.location.hostname);
attachAllListeners();
initMutationObserver();
Settings.init()
    .then((settings) => {
        if (
            settings
                .getWhitelist()
                .includes(
                    window.location.hostname?.split("www.")?.[1] ??
                        window.location.hostname
                )
        ) {
            console.log("HB==WHITELISTED SITE");
            killObserver();
            return;
        }
        settings.toggleOnOffStatus();
    })
    .catch((e) => {
        console.log("HB==INITIALIZATION ERROR", e);
    });
