"use strict";

function applyViewport() {
    $("#board-world").style.transform =
        `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;

    $("#zoom-level").textContent =
        `${Math.round(state.zoom * 100)}%`;
}

function zoomAt(factor, localX, localY) {
    const board = $("#board");
    const x = localX ?? board.clientWidth / 2;
    const y = localY ?? board.clientHeight / 2;

    const graphX = (x - state.panX) / state.zoom;
    const graphY = (y - state.panY) / state.zoom;

    state.zoom = Math.max(0.12, Math.min(3, state.zoom * factor));
    state.panX = x - graphX * state.zoom;
    state.panY = y - graphY * state.zoom;

    applyViewport();
}

function fitGraph() {
    if (!state.data?.nodes.length) {
        state.zoom = 1;
        state.panX = 0;
        state.panY = 0;
        applyViewport();
        return;
    }

    const points = state.data.nodes
        .map(node => state.positions[node.id])
        .filter(Boolean);

    if (!points.length) return;

    const marginX = CARD_WIDTH / 2 + 20;
    const marginY = CARD_HEIGHT / 2 + 20;

    const guide = accountabilityCeilingGeometry(state.data.nodes, state.positions);
    const minX = Math.min(
        Math.min(...points.map(point => point.x)) - marginX,
        guide ? guide.left - 4 : Infinity
    );
    const maxX = Math.max(
        Math.max(...points.map(point => point.x)) + marginX,
        guide ? guide.right + 4 : -Infinity
    );
    const minY = Math.min(
        Math.min(...points.map(point => point.y)) - marginY,
        guide ? guide.y - guide.labelHeight / 2 - 8 : Infinity
    );
    const maxY = Math.max(
        Math.max(...points.map(point => point.y)) + marginY,
        guide ? guide.y + guide.labelHeight / 2 + 8 : -Infinity
    );

    const graphWidth = Math.max(1, maxX - minX);
    const graphHeight = Math.max(1, maxY - minY);
    const board = $("#board");
    const padding = 28;

    state.zoom = Math.min(
        (board.clientWidth - padding * 2) / graphWidth,
        (board.clientHeight - padding * 2) / graphHeight,
        1.5
    );

    state.panX =
        (board.clientWidth - graphWidth * state.zoom) / 2
        - minX * state.zoom;

    state.panY =
        (board.clientHeight - graphHeight * state.zoom) / 2
        - minY * state.zoom;

    applyViewport();
}

const board = $("#board");
let panDrag = null;

board.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;

    // Leave block dragging and controls unchanged.
    if (
        event.target instanceof Element &&
        event.target.closest(".card, button, input, textarea")
    ) {
        return;
    }

    panDrag = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        panX: state.panX,
        panY: state.panY
    };

    board.setPointerCapture(event.pointerId);
    board.classList.add("panning");
    event.preventDefault();
});

board.addEventListener("pointermove", event => {
    if (!panDrag || event.pointerId !== panDrag.pointerId) return;

    state.panX = panDrag.panX + event.clientX - panDrag.startX;
    state.panY = panDrag.panY + event.clientY - panDrag.startY;

    applyViewport();
});

function stopPanning(event) {
    if (!panDrag || event.pointerId !== panDrag.pointerId) return;

    panDrag = null;
    board.classList.remove("panning");
}

board.addEventListener("pointerup", stopPanning);
board.addEventListener("pointercancel", stopPanning);


document.querySelectorAll("[data-view]").forEach(button => {
    button.addEventListener("click", () => {
        state.view = button.dataset.view;
        state.positions = {};
        state.layerSignatures = {};

        document.querySelectorAll("[data-view]").forEach(item => {
            const active = item === button;
            item.classList.toggle("active", active);
            item.setAttribute("aria-pressed", String(active));
        });

        draw();
        fitGraph();
    });
});

$("#zoom-in").addEventListener("click", () => {
    zoomAt(1.2);
});

$("#zoom-out").addEventListener("click", () => {
    zoomAt(1 / 1.2);
});

$("#fit-graph").addEventListener("click", fitGraph);

$("#board").addEventListener("wheel", event => {
    if (!event.ctrlKey && !event.metaKey) return;

    event.preventDefault();

    const bounds = $("#board").getBoundingClientRect();
    const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;

    zoomAt(
        factor,
        event.clientX - bounds.left,
        event.clientY - bounds.top
    );
}, { passive: false });

window.addEventListener("resize", () => {
    if (state.data) fitGraph();
});