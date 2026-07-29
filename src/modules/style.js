// style.js
// This module exports the style sheet and blur effect functions

import { listenToEvent } from "./helpers.js";

let hbStyleSheet, _settings;

const initStylesheets = ({ detail }) => {
    _settings = detail;
    hbStyleSheet = document.createElement("style");
    hbStyleSheet.id = "hb-stylesheet";
    (document.head || document.documentElement).appendChild(hbStyleSheet);
};

const setStyle = ({ detail: settings }) => {
    _settings = settings;
    if (!hbStyleSheet) {
        initStylesheets({ detail: settings });
    }
    if (!_settings.shouldDetect()) {
        hbStyleSheet.innerHTML = "";
        return;
    }
    const shouldBlurImages = _settings.shouldBlurImages();
    const shouldBlurVideos = _settings.shouldBlurVideos();
    const blurAmount = _settings.getBlurAmount();

    let blurSelectors = [];
    if (shouldBlurImages) blurSelectors.push("img.hb-blur");
    if (shouldBlurVideos) blurSelectors.push("video.hb-blur");
    blurSelectors = blurSelectors.join(", ");

    hbStyleSheet.innerHTML = `
    ${blurSelectors} {
      filter: blur(${blurAmount}px) !important;
      transition: none !important;
      opacity: unset !important;
    }

	#hb-in-canvas {
		display: none !important;
		visibility: hidden !important;
	}

	.hb-mask-container { position: relative !important; display: inline-block !important; }
	.hb-mask-window { position: absolute !important; overflow: hidden !important; pointer-events: none !important; background-repeat: no-repeat !important; background-origin: content-box !important; border-radius: 50% !important; }
	.hb-mask-window > img, .hb-mask-window > video { display: none !important; }
	.hb-mask-base { position: absolute !important; left: 0 !important; top: 0 !important; right: 0 !important; bottom: 0 !important; filter: blur(${blurAmount}px) !important; background-repeat: no-repeat !important; }
	.hb-hidden { visibility: hidden !important; }

	/* face-reveal overlay canvas for videos */
	canvas.hb-face-reveal {
		position: absolute !important;
		pointer-events: none !important;
		z-index: 2 !important;
		background: transparent !important;
		max-width: none !important;
		max-height: none !important;
		margin: 0 !important;
		padding: 0 !important;
		border: 0 !important;
	}

	/* Prevent layout shift and flashes during wrapping */
	.hb-mask-container, .hb-mask-container > img, .hb-mask-container > video { contain: layout paint style !important; }
	img.hb-blur { visibility: visible !important; }
	img:not(.hb-blur) { visibility: visible !important; }
  `;
};

const applyBlurryStart = (node) => {
    // Always blur immediately to avoid any flash of unblurred content;
    // the inline filter also covers the window before the stylesheet exists
    node.classList.add("hb-blur");
    try {
        const amt = _settings?.getBlurAmount?.() || 20;
        node.style.filter = `blur(${amt}px)`;
    } catch (e) {}
};

const attachStyleListener = () => {
    listenToEvent("settingsLoaded", initStylesheets);
    listenToEvent("toggleOnOffStatus", setStyle);
    listenToEvent("changeBlurAmount", setStyle);
    listenToEvent("changeGray", setStyle);
};

export { attachStyleListener, applyBlurryStart };
