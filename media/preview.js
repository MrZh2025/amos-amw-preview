// Client-side pan/zoom for the AMOS diagram webview.
//
// Strategy: keep the SVG at its intrinsic pixel size (the renderer wrote a
// viewBox using the AMOS page dimensions × 96 DPI). We then apply
// `transform: matrix(scale, 0, 0, scale, tx, ty)` to the `.stage` div to
// move/zoom the SVG inside the viewport. Wheel events zoom toward the
// cursor; left-mouse drag pans.

(function () {
    'use strict';

    const viewport = document.getElementById('viewport');
    const stage = document.getElementById('stage');
    const zoomLabel = document.getElementById('zoomLevel');
    if (!viewport || !stage || !zoomLabel) return;

    const svgEl = stage.querySelector('svg');
    if (!svgEl) return;

    // Read the SVG's intrinsic page size (set via viewBox by the renderer).
    const viewBox = svgEl.getAttribute('viewBox');
    let pageW = 816;   // fallback: 8.5 * 96
    let pageH = 1056;  // fallback: 11  * 96
    if (viewBox) {
        const parts = viewBox.split(/\s+/).map(Number);
        if (parts.length === 4 && parts.every(Number.isFinite)) {
            pageW = parts[2];
            pageH = parts[3];
        }
    }
    // Lock the SVG to its natural size so the transform math is simple.
    svgEl.setAttribute('width', String(pageW));
    svgEl.setAttribute('height', String(pageH));

    const state = {
        scale: 1,
        tx: 0,
        ty: 0,
        minScale: 0.1,
        maxScale: 8
    };

    function apply() {
        stage.style.transform = `matrix(${state.scale}, 0, 0, ${state.scale}, ${state.tx}, ${state.ty})`;
        zoomLabel.textContent = Math.round(state.scale * 100) + '%';
    }

    function fit() {
        const vw = viewport.clientWidth;
        const vh = viewport.clientHeight;
        const pad = 24;
        const sx = (vw - pad * 2) / pageW;
        const sy = (vh - pad * 2) / pageH;
        const s = Math.max(state.minScale, Math.min(state.maxScale, Math.min(sx, sy)));
        state.scale = s;
        state.tx = (vw - pageW * s) / 2;
        state.ty = (vh - pageH * s) / 2;
        apply();
    }

    function reset() {
        state.scale = 1;
        // Centre the page horizontally, anchor 24px from top.
        state.tx = Math.max(0, (viewport.clientWidth - pageW) / 2);
        state.ty = 24;
        apply();
    }

    function zoomAt(clientX, clientY, factor) {
        const rect = viewport.getBoundingClientRect();
        const x = clientX - rect.left;
        const y = clientY - rect.top;
        const newScale = Math.max(state.minScale, Math.min(state.maxScale, state.scale * factor));
        const ratio = newScale / state.scale;
        state.tx = x - (x - state.tx) * ratio;
        state.ty = y - (y - state.ty) * ratio;
        state.scale = newScale;
        apply();
    }

    // Wheel = zoom around cursor; Shift+wheel = pan horizontally; plain
    // touchpad pan delivers small deltaX/deltaY too, so we treat a pinch
    // (ctrlKey true from the browser) as zoom.
    viewport.addEventListener('wheel', (e) => {
        e.preventDefault();
        if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            const factor = Math.pow(1.0015, -e.deltaY);
            zoomAt(e.clientX, e.clientY, factor);
        } else {
            state.tx -= e.deltaX;
            state.ty -= e.deltaY;
            apply();
        }
    }, { passive: false });

    // Drag-to-pan with primary mouse button.
    let dragging = false;
    let dragStart = { x: 0, y: 0, tx: 0, ty: 0 };
    viewport.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        dragging = true;
        dragStart = { x: e.clientX, y: e.clientY, tx: state.tx, ty: state.ty };
        viewport.classList.add('panning');
    });
    window.addEventListener('mousemove', (e) => {
        if (!dragging) return;
        state.tx = dragStart.tx + (e.clientX - dragStart.x);
        state.ty = dragStart.ty + (e.clientY - dragStart.y);
        apply();
    });
    window.addEventListener('mouseup', () => {
        if (!dragging) return;
        dragging = false;
        viewport.classList.remove('panning');
    });

    // Double-click = reset.
    viewport.addEventListener('dblclick', () => reset());

    // Toolbar buttons.
    document.querySelectorAll('.toolbar button').forEach((btn) => {
        btn.addEventListener('click', () => {
            const action = btn.getAttribute('data-action');
            const cx = viewport.clientWidth / 2 + viewport.getBoundingClientRect().left;
            const cy = viewport.clientHeight / 2 + viewport.getBoundingClientRect().top;
            switch (action) {
                case 'zoom-in':  zoomAt(cx, cy, 1.25); break;
                case 'zoom-out': zoomAt(cx, cy, 0.8);  break;
                case 'reset':    reset(); break;
                case 'fit':      fit();   break;
            }
        });
    });

    // Keyboard shortcuts while the viewport has focus.
    viewport.addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey) {
            if (e.key === '=' || e.key === '+') { e.preventDefault(); zoomAt(viewport.clientWidth/2, viewport.clientHeight/2, 1.25); }
            else if (e.key === '-') { e.preventDefault(); zoomAt(viewport.clientWidth/2, viewport.clientHeight/2, 0.8); }
            else if (e.key === '0') { e.preventDefault(); reset(); }
        }
    });

    // First paint: 1:1 scale (AMOS default 100% view). User can press Fit to scale down.
    window.addEventListener('resize', () => { /* no auto-refit on resize */ });
    // Use requestAnimationFrame so the viewport has been laid out.
    requestAnimationFrame(() => reset());
})();
