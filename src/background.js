// when installed or updated load settings

const defaultSettings = {
    status: true,
    blurAmount: 20,
    blurImages: true,
    blurVideos: true,
    whitelist: [],
};

chrome.runtime.onInstalled.addListener(function () {
    chrome.storage.sync.get(["hb-settings"], function (result) {
        if (
            result["hb-settings"] === undefined ||
            result["hb-settings"] === null
        ) {
            chrome.storage.sync.set({ "hb-settings": defaultSettings });
        } else {
            // if there are any new settings, add them to the settings object
            chrome.storage.sync.set({
                "hb-settings": { ...defaultSettings, ...result["hb-settings"] },
            });
        }
    });
});

const createOffscreenDoc = () => {
    chrome?.offscreen
        .createDocument({
            url: chrome.runtime.getURL("src/offscreen.html"),
            reasons: ["DOM_PARSER"],
            justification: "Process Images",
        })
        .then((document) => {
            console.log("offscreen document created");
        })
        .catch((e) => {
            // "single offscreen document" error on service worker restarts
            // is expected — the existing document keeps working
            console.log("HB== offscreen document:", e?.message || e);
        });
};

createOffscreenDoc();

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.type === "getSettings") {
        chrome.storage.sync.get(["hb-settings"], function (result) {
            // Fresh installs can race the onInstalled defaults write:
            // always answer with a complete settings object
            const stored = result["hb-settings"];
            const merged = { ...defaultSettings, ...(stored || {}) };
            if (!stored) {
                chrome.storage.sync.set({ "hb-settings": merged });
            }
            sendResponse(merged);

            const isVideoEnabled = merged.status && merged.blurVideos;
            try {
                chrome.contextMenus.update("enable-detection", {
                    enabled: isVideoEnabled,
                    checked: isVideoEnabled,
                    title: isVideoEnabled
                        ? "Enabled for this video"
                        : "Please enable video detection in settings",
                });
            } catch (e) {}
        });
        return true;
    } else if (request.type === "video-status") {
        chrome.contextMenus.update("enable-detection", {
            checked: request.status,
        });
        return true;
    } else if (request.type === "reloadExtension") {
        // kill the offscreen document
        chrome?.offscreen?.closeDocument();
        // recreate the offscreen document
        createOffscreenDoc();
    }
});

// context menu: "enable detection on this video"
// (removeAll first: service worker restarts re-run this top-level code and
// creating a duplicate id would throw)
chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create(
        {
            id: "enable-detection",
            title: "Enable for this video",
            contexts: ["all"],
            type: "checkbox",
            enabled: true,
            checked: true,
        },
        () => void chrome.runtime.lastError
    );
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
    console.log("HB== context menu clicked", info, tab);
    if (info.menuItemId === "enable-detection") {
        if (info.checked) {
            chrome.tabs.sendMessage(tab.id, {
                type: "enable-detection",
            });
        } else {
            chrome.tabs.sendMessage(tab.id, {
                type: "disable-detection",
            });
        }
    }

    return true;
});

// on install, onboarding
chrome.runtime.onInstalled.addListener(function (details) {
    if (details?.reason === "install") {
        chrome.tabs.create({
            url: "https://onboard.haramblur.com/",
        });
    } else if (details?.reason === "update") {
        // const currentVersion = chrome.runtime.getManifest().version;
        // if (currentVersion == "0.2.4" || currentVersion == "0.2.5") return; // no need to show update page for this version
        // const previousVersion = details.previousVersion;
        // if (currentVersion != previousVersion) {
        // 	chrome.tabs.create({
        // 		url: "https://update.haramblur.com/",
        // 	});
        // }
    }
});

// on uninstall
chrome.runtime.setUninstallURL("https://forms.gle/RovVrtp29vK3Z7To7");
