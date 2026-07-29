// style.js
// This module exports the style sheet and blur effect functions

import { emitEvent, listenToEvent } from "./helpers.js";

let hbStyleSheet, blurryStartStyleSheet, _settings;

const initStylesheets = ({ detail }) => {
    _settings = detail;
    // console.log("HB==INIT STYLESHEETS")
    hbStyleSheet = document.createElement("style");
    hbStyleSheet.id = "hb-stylesheet";
    document.head.appendChild(hbStyleSheet);
};

const setStyle = ({ detail: settings }) => {
    _settings = settings;
    // console.log("HB==SET STYLE")
    if (!hbStyleSheet) {
        initStylesheets();
    }
    if (!_settings.shouldDetect()) {
        hbStyleSheet.innerHTML = "";
        return;
    }
    const shouldBlurImages = _settings.shouldBlurImages();
    const shouldBlurVideos = _settings.shouldBlurVideos();
    const shouldUnblurImagesOnHover = false; // removed to avoid accidental reveal
    const shouldUnblurVideosOnHover = false; // removed to avoid accidental reveal

    let blurSelectors = [];
    if (shouldBlurImages) blurSelectors.push("img" + ".hb-blur");
    if (shouldBlurVideos) blurSelectors.push("video" + ".hb-blur");
    blurSelectors = blurSelectors.join(", ");

    let unblurSelectors = [];
    if (shouldUnblurImagesOnHover)
        unblurSelectors.push("img" + ".hb-blur:hover");
    if (shouldUnblurVideosOnHover)
        unblurSelectors.push("video" + ".hb-blur:hover");
    unblurSelectors = unblurSelectors.join(", ");
    hbStyleSheet.innerHTML = `
    ${blurSelectors} {
      filter: blur(${_settings.getBlurAmount()}px) !important;
      transition: none !important;
      opacity: unset !important;
    }

  `;
    if (unblurSelectors) {
        hbStyleSheet.innerHTML += `
		${unblurSelectors} {
			filter: blur(0px) ${_settings.isGray() ? "grayscale(0%)" : ""} !important;
			transition: filter 0.5s ease !important;
			transition-delay: 1s !important;
		  }
	`;
    }

    hbStyleSheet.innerHTML += `
	#hb-in-canvas {
		display: none !important;
		visibility: hidden !important;
	}

	.hb-mask-container { position: relative !important; display: inline-block !important; }
	.hb-mask-blurred { filter: blur(${_settings.getBlurAmount()}px) !important; display: block !important; }
	.hb-mask-window { position: absolute !important; overflow: hidden !important; pointer-events: none !important; background-repeat: no-repeat !important; background-origin: content-box !important; }
	.hb-mask-window > img, .hb-mask-window > video { display: none !important; }
	.hb-mask-base { position: absolute !important; left: 0 !important; top: 0 !important; right: 0 !important; bottom: 0 !important; filter: blur(${_settings.getBlurAmount()}px) !important; background-repeat: no-repeat !important; }
	.hb-hidden { visibility: hidden !important; }

	/* Prevent layout shift and flashes during wrapping */
	.hb-mask-container, .hb-mask-container > img, .hb-mask-container > video { contain: layout paint style !important; }
	img.hb-blur { visibility: visible !important; }
	img:not(.hb-blur) { visibility: visible !important; }
  `;
};
const applyBlurryStart = (node) => {
    // Always blur immediately to avoid any flash of unblurred content
    node.classList.add("hb-blur");
    try {
        const amt = _settings?.getBlurAmount?.() || 20;
        node.style.filter = `blur(${amt}px)`;
    } catch (e) {}
};

const removeBlurryStart = (node) => {
    // keep as no-op for compatibility; explicit unblur handled elsewhere
};

const attachStyleListener = () => {
    listenToEvent("settingsLoaded", initStylesheets);
    listenToEvent("toggleOnOffStatus", setStyle);
    listenToEvent("changeBlurAmount", setStyle);
    listenToEvent("changeGray", setStyle);
};

export { attachStyleListener, applyBlurryStart, removeBlurryStart };
