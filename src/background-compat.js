// background-compat.js
// Background script for the Orion/Safari build. Plain script (no modules,
// no offscreen documents, no context menus) to maximize compatibility with
// partial WebExtension implementations. Provides:
//  - settings storage with defaults
//  - a CORS fetch proxy so the content script can analyze images from
//    hosts that don't send permissive CORS headers

if (typeof globalThis.chrome === "undefined" && globalThis.browser) {
    globalThis.chrome = globalThis.browser;
}

const defaultSettings = {
    status: true,
    blurAmount: 20,
    blurImages: true,
    blurVideos: true,
    whitelist: [],
};

try {
    chrome.runtime.onInstalled.addListener(function () {
        try {
            chrome.storage.sync.get(["hb-settings"], function (result) {
                chrome.storage.sync.set({
                    "hb-settings": {
                        ...defaultSettings,
                        ...(result["hb-settings"] || {}),
                    },
                });
            });
        } catch (e) {}
    });
} catch (e) {}

const bufferToDataUrl = (buffer, contentType) => {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return "data:" + (contentType || "image/jpeg") + ";base64," + btoa(binary);
};

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.type === "getSettings") {
        try {
            chrome.storage.sync.get(["hb-settings"], function (result) {
                const stored = result["hb-settings"];
                const merged = { ...defaultSettings, ...(stored || {}) };
                if (!stored) {
                    try {
                        chrome.storage.sync.set({ "hb-settings": merged });
                    } catch (e) {}
                }
                sendResponse(merged);
            });
        } catch (e) {
            sendResponse(defaultSettings);
        }
        return true;
    }
    if (request.type === "fetchImage") {
        fetch(request.src)
            .then(async (resp) => {
                if (!resp.ok) throw new Error("fetch failed " + resp.status);
                const contentType = resp.headers.get("content-type");
                const buffer = await resp.arrayBuffer();
                // cap at ~20MB to avoid huge base64 strings
                if (buffer.byteLength > 20 * 1024 * 1024)
                    throw new Error("image too large");
                sendResponse({ dataUrl: bufferToDataUrl(buffer, contentType) });
            })
            .catch((e) => {
                sendResponse({ error: e?.message || "fetch failed" });
            });
        return true;
    }
    if (request.type === "video-status") {
        // no context menu in the compat build; acknowledge and move on
        sendResponse({});
        return true;
    }
    if (request.type === "analyzerStatus") {
        // detection runs in-page in this build; the page status line in
        // the popup carries the real analyzer state
        sendResponse({ state: "in-page (see page status)" });
        return true;
    }
});
