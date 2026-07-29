if (typeof globalThis.chrome === "undefined" && globalThis.browser) {
    globalThis.chrome = globalThis.browser;
}

var settings = {};

initPopup();

const refreshableSettings = ["blurImages", "blurVideos", "whitelist"];

const allSettings = ["blurAmount", ...refreshableSettings];

var currentWebsite, refreshMessage, container;

const initCalls = () => {
    const browserLang = navigator.language?.split("-")[0] ?? "en";
    changeLanguage(settings.language ?? browserLang, settings);
    displaySettings(settings);
    addListeners();
    loadStatus();
};

function setStatusLine(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
}

/* loadStatus - diagnostic panel: is the analyzer alive, is the extension
   running on the current page, and what has it done there */
function loadStatus() {
    try {
        setStatusLine(
            "status-version",
            chrome.runtime?.getManifest?.().version ?? "?"
        );
    } catch (e) {}
    try {
        chrome.runtime.sendMessage({ type: "analyzerStatus" }, (r) => {
            void chrome.runtime.lastError;
            setStatusLine(
                "status-analyzer",
                r?.state
                    ? r.state +
                          (r.detections ? `, ${r.detections} detections` : "")
                    : "not responding — remove and re-add the extension"
            );
        });
    } catch (e) {
        setStatusLine("status-analyzer", "unavailable");
    }
    try {
        if (!chrome.tabs?.query) return;
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (!tabs?.[0]?.id) return;
            chrome.tabs.sendMessage(tabs[0].id, { type: "pageStatus" }, (r) => {
                void chrome.runtime.lastError;
                if (!r) {
                    setStatusLine(
                        "status-page",
                        "not running here — refresh the tab; works on http/https pages only"
                    );
                    return;
                }
                setStatusLine(
                    "status-page",
                    `${r.processed} media found, ${r.blurred} blurred, ${r.faces} faces revealed`
                );
                if (r.analyzer) setStatusLine("status-analyzer", r.analyzer);
            });
        });
    } catch (e) {}
}

function initPopup() {
    loadLocalSettings()
        .then(() => getCurrentWebsite())
        .then(() => {
            if (document.readyState === "complete" || "interactive") {
                initCalls();
            } else {
                document.addEventListener("DOMContentLoaded", initCalls);
            }
        });
}

function getCurrentWebsite() {
    return new Promise(function (resolve) {
        if (!chrome.tabs?.query) {
            resolve();
            return;
        }
        try {
            chrome.tabs.query(
                { active: true, currentWindow: true },
                function (tabs) {
                    if (!tabs?.[0]?.id) {
                        resolve();
                        return;
                    }
                    chrome.tabs.sendMessage(
                        tabs[0].id,
                        { type: "getCurrentWebsite" },
                        function (response) {
                            void chrome.runtime.lastError;
                            currentWebsite =
                                response?.currentWebsite?.split("www.")?.[1] ??
                                response?.currentWebsite ??
                                null;
                            resolve();
                        }
                    );
                }
            );
        } catch (e) {
            resolve();
        }
    });
}

function loadLocalSettings() {
    const defaults = {
        status: true,
        blurAmount: 20,
        blurImages: true,
        blurVideos: true,
        whitelist: [],
    };
    return new Promise(function (resolve) {
        try {
            chrome.storage.sync.get(["hb-settings"], function (storage) {
                // fall back to defaults if the install hasn't written them yet
                settings = storage["hb-settings"] ?? defaults;
                resolve();
            });
        } catch (e) {
            settings = defaults;
            resolve();
        }
    });
}

function toggleAllInputs() {
    if (container) {
        container.style.opacity = settings.status ? 1 : 0.5;
    }
    allSettings.forEach(function (setting) {
        document.querySelector("input[name=" + setting + "]").disabled =
            !settings.status;
    });
}

function displaySettings(settings) {
    console.log("display settings", settings);
    document.querySelector("input[name=status]").checked = settings.status;
    // blurryStart disabled: always blur at load
    document.querySelector("input[name=blurAmount]").value =
        settings.blurAmount;
    document.getElementById("blur-amount-value").innerHTML =
        `${settings.blurAmount}%`;
    // removed grayscale and strictness
    document.querySelector("input[name=blurImages]").checked =
        settings.blurImages;
    document.querySelector("input[name=blurVideos]").checked =
        settings.blurVideos;
    // removed gender and unblur-on-hover options
    document.getElementById("language").value = settings.language;
    displayWhiteList();
    toggleAllInputs();
}

/* addListeners - (1) Listen for changes to popup modal inputs (2) route to appropriate function  */
function addListeners() {
    document
        .querySelector("input[name=status]")
        .addEventListener("change", updateStatus);
    // removed blurryStartMode
    document
        .querySelector("input[name=blurImages]")
        .addEventListener("change", updateCheckbox("blurImages"));
    document
        .querySelector("input[name=blurVideos]")
        .addEventListener("change", updateCheckbox("blurVideos"));
    // removed gender toggles
    document
        .querySelector("input[name=blurAmount]")
        .addEventListener("change", updateBlurAmount);
    // removed grayscale and strictness
    // removed unblur on hover
    document.getElementById("language").addEventListener("change", function () {
        changeLanguage(this.value, settings);
    });
    document
        .getElementById("whitelist")
        .addEventListener("change", updateWhitelist);

    refreshMessage = document.querySelector("#refresh-message");
    container = document.querySelector("#container");
}

function displayWhiteList(skipSet = false) {
    const whiteListContainer = document.getElementById("whitelist-container");
    const whiteList = document.getElementById("whitelist");
    const websiteName = document.getElementById("website-name");
    const whiteListStatusOn = document.getElementById("whitelist-status-on");
    const whiteListStatusOff = document.getElementById("whitelist-status-off");
    if (!currentWebsite) {
        whiteListContainer.classList.add("hidden");
        return;
    } else {
        whiteListContainer.classList.remove("hidden");
    }
    if (!skipSet) {
        websiteName.innerHTML = currentWebsite;
        whiteList.checked = !settings.whitelist.includes(currentWebsite);
    }
    if (whiteList.checked) {
        whiteListStatusOn.classList.remove("hidden");
        whiteListStatusOff.classList.add("hidden");
    } else {
        whiteListStatusOn.classList.add("hidden");
        whiteListStatusOff.classList.remove("hidden");
    }
}

function updateStatus() {
    settings.status = document.querySelector("input[name=status]").checked;
    chrome.storage.sync.set({ "hb-settings": settings });
    toggleAllInputs();
    sendUpdatedSettings("status");
    showRefreshMessage("status");
}

function updateBlurAmount() {
    settings.blurAmount = document.querySelector(
        "input[name=blurAmount]"
    ).value;
    document.querySelector("span[id=blur-amount-value]").innerHTML =
        settings.blurAmount + "%";
    chrome.storage.sync.set({ "hb-settings": settings });
    sendUpdatedSettings("blurAmount");
    showRefreshMessage("blurAmount");
}

// strictness removed

function updateCheckbox(key) {
    return function () {
        settings[key] = document.querySelector(
            "input[name=" + key + "]"
        ).checked;
        chrome.storage.sync.set({ "hb-settings": settings });
        sendUpdatedSettings(key);
        showRefreshMessage(key);
    };
}

function changeLanguage(lang, settings) {
    document.body.lang = lang;
    document.getElementById("container").dir = HB_TRANSLATIONS_DIR[lang];

    const translations = getTranslations(settings)?.[lang];
    const keys = Object.keys(translations);
    keys.forEach((key) => {
        const elements = document.querySelectorAll(key);
        elements.forEach((element) => {
            element.innerHTML = translations[key];
            // change direction of element
            if (HB_TRANSLATIONS_DIR[lang]) {
                element.dir = HB_TRANSLATIONS_DIR[lang];
            }
        });
    });

    settings.language = lang;
    chrome.storage.sync.set({ "hb-settings": settings });
}

function updateWhitelist(e) {
    if (e.target.checked) {
        settings.whitelist = settings.whitelist.filter(
            (item) => item !== currentWebsite
        );
    } else {
        settings.whitelist.push(currentWebsite);
    }
    chrome.storage.sync.set({ "hb-settings": settings });
    sendUpdatedSettings("whitelist");
    showRefreshMessage("whitelist");
    displayWhiteList(true);
}

/* sendUpdatedSettings - Send updated settings object to tab.js to modify active tab blur CSS */
function sendUpdatedSettings(key) {
    const message = {
        type: "updateSettings",
        newSetting: {
            key: key,
            value: settings[key],
        },
    };

    chrome.runtime.sendMessage(message);
    chrome.tabs.query({ currentWindow: true, active: true }, function (tabs) {
        var activeTab = tabs[0];
        chrome.tabs.sendMessage(activeTab.id, message);
    });
}

function showRefreshMessage(key) {
    if (refreshableSettings.includes(key)) {
        refreshMessage.classList.remove("hidden");
    }
}
