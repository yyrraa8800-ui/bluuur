// reveal.js
// "Body blurred, face visible" masking for images and videos.
//
// Images: the element is replaced visually by a blurred copy (background
// layer) with elliptical "windows" cut out over each detected face, so the
// face stays visible while everything else — body included — stays blurred.
// Windows are recomputed on resize so they track responsive layouts,
// lightboxes and zoomed views.
//
// Videos: the <video> element itself is blurred with a CSS filter and a
// transparent overlay canvas is placed on top of it. Every animation frame
// the canvas redraws just the (elliptical) face regions from the live video,
// so the face stays sharp while the body and everything else stays blurred.
// Face boxes are smoothed between detections and expire quickly when a face
// is no longer detected (fail-safe: the reveal disappears, blur remains).

// min detection score for a face window to be cut out; anything less
// certain stays blurred
const FACE_REVEAL_SCORE = 0.35;
// slight padding around a detected face box so chin/forehead aren't cut off
const FACE_EXPAND = 1.18;
// how long a video face window survives without being re-detected (ms)
const FACE_HOLD_MS = 1500;
// max normalized center distance to consider a detection the same face
const TRACK_DIST = 0.12;
// smoothing factor when a tracked face moves (0..1, higher = snappier)
const SMOOTHING = 0.45;

const clamp01 = (v) => Math.max(0, Math.min(1, v));

const expandBox = (box, factor) => {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const w = Math.min(1, box.width * factor);
    const h = Math.min(1, box.height * factor);
    const x = clamp01(cx - w / 2);
    const y = clamp01(cy - h / 2);
    return {
        x,
        y,
        width: Math.min(1 - x, w),
        height: Math.min(1 - y, h),
    };
};

/* ----------------------------- images ----------------------------- */

// last detection result per image, so windows can be re-laid-out on resize
const lastFaces = new WeakMap();
let imgResizeObserver;

const ensureResizeObserver = () => {
    if (imgResizeObserver) return imgResizeObserver;
    imgResizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
            const img = entry.target;
            if (lastFaces.has(img)) renderImageMask(img);
        }
    });
    return imgResizeObserver;
};

const ensureMaskContainer = (img) => {
    if (img.closest && img.closest(".hb-mask-container"))
        return img.closest(".hb-mask-container");
    const wrapper = document.createElement("span");
    wrapper.className = "hb-mask-container";
    const parent = img.parentNode;
    if (parent) parent.insertBefore(wrapper, img);
    wrapper.appendChild(img);
    return wrapper;
};

const clearFaceWindows = (wrapper) => {
    wrapper.querySelectorAll(".hb-mask-window").forEach((el) => el.remove());
};

const computeBackgroundMapping = (img, clientW, clientH) => {
    const url = img.currentSrc || img.src;
    const style = getComputedStyle(img);
    const fit = style.objectFit || "fill";
    const pos = style.objectPosition || "50% 50%";
    const naturalW = img.naturalWidth || clientW;
    const naturalH = img.naturalHeight || clientH;
    const imgRatio = naturalW / naturalH;
    const boxRatio = clientW / clientH;

    let bgW = clientW;
    let bgH = clientH;
    if (fit === "cover") {
        if (imgRatio > boxRatio) {
            bgH = clientH;
            bgW = Math.ceil(clientH * imgRatio);
        } else {
            bgW = clientW;
            bgH = Math.ceil(clientW / imgRatio);
        }
    } else if (fit === "contain" || fit === "scale-down") {
        if (imgRatio > boxRatio) {
            bgW = clientW;
            bgH = Math.ceil(clientW / imgRatio);
        } else {
            bgH = clientH;
            bgW = Math.ceil(clientH * imgRatio);
        }
    }

    const parsePos = (token, total, bg) => {
        if (!token) return (total - bg) / 2;
        token = token.trim().toLowerCase();
        if (token.endsWith("%"))
            return (parseFloat(token) / 100) * (total - bg);
        if (token.endsWith("px")) return parseFloat(token);
        if (token === "left" || token === "top") return 0;
        if (token === "right" || token === "bottom") return total - bg;
        // center/default
        return (total - bg) / 2;
    };
    const [posX, posY] = (pos || "").split(" ");
    const px = parsePos(posX || "50%", clientW, bgW);
    const py = parsePos(posY || "50%", clientH, bgH);

    return { url, bgW, bgH, px, py };
};

// (Re)build the blurred base + face windows from the stored detection.
const renderImageMask = (img) => {
    const wrapper = ensureMaskContainer(img);
    const clientW = img.clientWidth;
    const clientH = img.clientHeight;
    // Hide original IMG to avoid any flash of unblurred content
    img.classList.add("hb-hidden");
    let base = wrapper.querySelector(".hb-mask-base");
    if (!base) {
        base = document.createElement("span");
        base.className = "hb-mask-base";
        wrapper.appendChild(base);
    }
    const mapping = computeBackgroundMapping(img, clientW, clientH);
    base.style.backgroundImage = `url("${mapping.url}")`;
    base.style.backgroundSize = `${mapping.bgW}px ${mapping.bgH}px`;
    base.style.backgroundPosition = `${mapping.px}px ${mapping.py}px`;

    clearFaceWindows(wrapper);
    const faces = lastFaces.get(img) || [];
    if (!faces.length || !clientW || !clientH) return;

    faces.forEach((f) => {
        if ((f.score ?? 0) < FACE_REVEAL_SCORE) return;
        const b = expandBox(
            {
                x: clamp01(f.box?.x ?? 0),
                y: clamp01(f.box?.y ?? 0),
                width: clamp01(f.box?.width ?? 0),
                height: clamp01(f.box?.height ?? 0),
            },
            FACE_EXPAND
        );
        if (b.width <= 0 || b.height <= 0) return;

        const win = document.createElement("span");
        win.className = "hb-mask-window";
        const left = b.x * clientW;
        const top = b.y * clientH;
        const width = b.width * clientW;
        const height = b.height * clientH;
        win.style.left = left + "px";
        win.style.top = top + "px";
        win.style.width = width + "px";
        win.style.height = height + "px";
        // Same mapping as base, offset by the window's position so only the
        // face region shows through
        win.style.backgroundImage = `url("${mapping.url}")`;
        win.style.backgroundSize = `${mapping.bgW}px ${mapping.bgH}px`;
        win.style.backgroundPosition = `${mapping.px - left}px ${mapping.py - top}px`;

        wrapper.appendChild(win);
    });
};

// Blur + face windows (called on a positive detection)
const applyImageMask = (img, faces) => {
    lastFaces.set(img, faces || []);
    renderImageMask(img);
    ensureResizeObserver().observe(img);
};

// Full blur with the element's *current* src and no windows. Used while an
// image is (re)processed — e.g. clicking a thumbnail swapped in a bigger
// src — so nothing is revealed until detection confirms where the faces are.
const resetImageMask = (img) => {
    img.classList.add("hb-blur");
    const wrapper = img.closest?.(".hb-mask-container");
    if (!wrapper) return; // not wrapped yet: the hb-blur filter covers it all
    lastFaces.delete(img);
    renderImageMask(img);
};

// Remove every trace of masking and show the image normally.
const clearImageMask = (img) => {
    lastFaces.delete(img);
    imgResizeObserver?.unobserve(img);
    const wrapper = img.closest?.(".hb-mask-container");
    if (wrapper) {
        clearFaceWindows(wrapper);
        wrapper.querySelector(".hb-mask-base")?.remove();
    }
    img.classList.remove("hb-hidden");
};

/* ----------------------------- videos ----------------------------- */

const videoStates = new WeakMap();

const getVideoState = (video) => {
    let st = videoStates.get(video);
    if (!st || !st.canvas.isConnected) {
        st?.canvas?.remove();
        const canvas = document.createElement("canvas");
        canvas.className = "hb-face-reveal";
        // inline fallbacks in case the page stylesheet isn't injected yet
        canvas.style.position = "absolute";
        canvas.style.pointerEvents = "none";
        canvas.style.display = "none";
        video.insertAdjacentElement("afterend", canvas);
        st = {
            canvas,
            ctx: canvas.getContext("2d"),
            faces: [],
            active: false,
            rafId: 0,
            dpr: 1,
            rect: null,
        };
        videoStates.set(video, st);
    }
    return st;
};

// Merge fresh detections into the tracked set (nearest-center matching with
// smoothing, so windows glide instead of jumping between detections).
const updateVideoReveal = (video, faces) => {
    const st = getVideoState(video);
    const now = performance.now();
    for (const f of faces || []) {
        if ((f.score ?? 0) < FACE_REVEAL_SCORE) continue;
        const nb = expandBox(
            {
                x: clamp01(f.box?.x ?? 0),
                y: clamp01(f.box?.y ?? 0),
                width: clamp01(f.box?.width ?? 0),
                height: clamp01(f.box?.height ?? 0),
            },
            FACE_EXPAND
        );
        if (nb.width <= 0 || nb.height <= 0) continue;
        const cx = nb.x + nb.width / 2;
        const cy = nb.y + nb.height / 2;
        let best = null;
        let bestD = TRACK_DIST;
        for (const t of st.faces) {
            const d = Math.hypot(t.cx - cx, t.cy - cy);
            if (d < bestD) {
                best = t;
                bestD = d;
            }
        }
        if (best) {
            best.x += (nb.x - best.x) * SMOOTHING;
            best.y += (nb.y - best.y) * SMOOTHING;
            best.width += (nb.width - best.width) * SMOOTHING;
            best.height += (nb.height - best.height) * SMOOTHING;
            best.cx = best.x + best.width / 2;
            best.cy = best.y + best.height / 2;
            best.lastSeen = now;
        } else {
            st.faces.push({ ...nb, cx, cy, lastSeen: now });
        }
    }
    st.active = true;
    st.canvas.style.display = "block";
    if (!st.rafId) drawLoop(video, st);
};

// Stop revealing faces (used when the video is judged clear or disabled);
// the canvas is cleared and hidden but kept for reuse.
const deactivateVideoReveal = (video) => {
    const st = videoStates.get(video);
    if (!st) return;
    st.active = false;
    st.faces = [];
};

const teardownVideoReveal = (video) => {
    const st = videoStates.get(video);
    if (!st) return;
    if (st.rafId) cancelAnimationFrame(st.rafId);
    st.canvas.remove();
    videoStates.delete(video);
};

// Keep the overlay canvas glued to the video's on-screen box.
const syncCanvas = (video, st) => {
    const { canvas } = st;
    const vr = video.getBoundingClientRect();
    const op = canvas.offsetParent;
    if (op) {
        canvas.style.position = "absolute";
        const pr = op.getBoundingClientRect();
        canvas.style.left =
            vr.left - pr.left - (op.clientLeft || 0) + op.scrollLeft + "px";
        canvas.style.top =
            vr.top - pr.top - (op.clientTop || 0) + op.scrollTop + "px";
    } else {
        // no offset parent (e.g. fixed-position players): track the viewport
        canvas.style.position = "fixed";
        canvas.style.left = vr.left + "px";
        canvas.style.top = vr.top + "px";
    }
    canvas.style.width = vr.width + "px";
    canvas.style.height = vr.height + "px";
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(vr.width * dpr));
    const h = Math.max(1, Math.round(vr.height * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    st.dpr = dpr;
    st.rect = vr;
};

// Where the video content actually sits inside the element box (letterboxing)
const contentBox = (video, rect) => {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh || !rect.width || !rect.height) return null;
    const fit = getComputedStyle(video).objectFit || "contain";
    let dispW = rect.width;
    let dispH = rect.height;
    let offX = 0;
    let offY = 0;
    if (fit !== "fill") {
        const scale =
            fit === "cover"
                ? Math.max(rect.width / vw, rect.height / vh)
                : Math.min(rect.width / vw, rect.height / vh);
        dispW = vw * scale;
        dispH = vh * scale;
        offX = (rect.width - dispW) / 2;
        offY = (rect.height - dispH) / 2;
    }
    return { vw, vh, dispW, dispH, offX, offY };
};

const drawFaces = (video, st) => {
    const { ctx, canvas, dpr, rect } = st;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!st.faces.length || !rect) return;
    const cb = contentBox(video, rect);
    if (!cb) return;
    for (const f of st.faces) {
        const sx = f.x * cb.vw;
        const sy = f.y * cb.vh;
        const sw = f.width * cb.vw;
        const sh = f.height * cb.vh;
        if (sw <= 0 || sh <= 0) continue;
        const dx = (cb.offX + f.x * cb.dispW) * dpr;
        const dy = (cb.offY + f.y * cb.dispH) * dpr;
        const dw = f.width * cb.dispW * dpr;
        const dh = f.height * cb.dispH * dpr;
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(
            dx + dw / 2,
            dy + dh / 2,
            dw / 2,
            dh / 2,
            0,
            0,
            Math.PI * 2
        );
        ctx.clip();
        try {
            ctx.drawImage(video, sx, sy, sw, sh, dx, dy, dw, dh);
        } catch (e) {
            // frame not drawable (e.g. DRM) — window stays empty, blur remains
        }
        ctx.restore();
    }
};

const drawLoop = (video, st) => {
    if (!video.isConnected) {
        teardownVideoReveal(video);
        return;
    }
    if (!st.active) {
        st.ctx.clearRect(0, 0, st.canvas.width, st.canvas.height);
        st.canvas.style.display = "none";
        st.rafId = 0;
        return;
    }
    const now = performance.now();
    // expire faces that stopped being detected: fail-safe back to full blur
    st.faces = st.faces.filter((f) => now - f.lastSeen < FACE_HOLD_MS);
    syncCanvas(video, st);
    drawFaces(video, st);
    st.rafId = requestAnimationFrame(() => drawLoop(video, st));
};

export {
    applyImageMask,
    resetImageMask,
    clearImageMask,
    updateVideoReveal,
    deactivateVideoReveal,
    teardownVideoReveal,
};
