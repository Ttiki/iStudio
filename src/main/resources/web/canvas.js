"use strict";

function draw() {
    if (!state.data) return;

    const nodes = state.data.nodes;
    const links = state.data.links;

    const ranks = state.view === "topology"
        ? rankByGraph()
        : rankByType();

    const layers = new Map();

    for (const node of nodes) {
        const rank = ranks.get(node.id);

        if (!layers.has(rank)) {
            layers.set(rank, []);
        }

        layers.get(rank).push(node);
    }

    const largestLayer = Math.max(
        1,
        ...[...layers.values()].map(layer => layer.length)
    );

    const boardWidth = Math.max(
        1060,
        280 + 184 * (largestLayer - 1)
    );

    const rowGap = 155;
    const top = 100;
    const largestRank = Math.max(0, ...ranks.values());
    const boardHeight = Math.max(
        680,
        top + largestRank * rowGap + 120
    );

    const positions = state.positions;

    for (const [rank, layer] of layers) {
        const spacing = layer.length < 2
            ? 0
            : Math.min(230, (boardWidth - 220) / (layer.length - 1));

        const left = boardWidth / 2
            - ((layer.length - 1) * spacing) / 2;

        const y = top + rank * rowGap;
        const layerSignature = layer.map(node => node.id).join("|");
        const needsRelayout =
            state.layerSignatures[rank] !== layerSignature;

        layer.forEach((node, index) => {
            const previous = positions[node.id];

            if (!previous || previous.rank !== rank || needsRelayout) {
                positions[node.id] = {
                    x: left + index * spacing,
                    y,
                    rank
                };
            } else {
                positions[node.id] = {
                    ...previous,
                    y,
                    rank
                };
            }
        });
    }

    state.layerSignatures = Object.fromEntries(
        [...layers.entries()].map(([rank, layer]) => [
            rank,
            layer.map(node => node.id).join("|")
        ])
    );

    const world = $("#board-world");
    const edgeSvg = $("#edges");
    const nodeLayer = $("#nodes");

    world.style.width = `${boardWidth}px`;
    world.style.height = `${boardHeight}px`;

    edgeSvg.style.width = `${boardWidth}px`;
    edgeSvg.style.height = `${boardHeight}px`;
    edgeSvg.setAttribute(
        "viewBox",
        `0 0 ${boardWidth} ${boardHeight}`
    );

    nodeLayer.style.width = `${boardWidth}px`;
    nodeLayer.style.height = `${boardHeight}px`;

    const edgePorts = createEdgePorts(links, positions);

    edgeSvg.innerHTML = `
    <defs>
      <marker
        id="arrow"
        viewBox="0 0 10 10"
        refX="15"
        refY="5"
        markerWidth="9"
        markerHeight="9"
        markerUnits="userSpaceOnUse"
        orient="auto"
      >
        <path d="M0 0L10 5 0 10z" fill="#84968a"></path>
      </marker>
    </defs>
  ` + links.map((link, index) => {
        const path = edgePath(edgePorts[index], index);

        if (!path) return "";

        return `
      <path
        class="edge"
        d="${path}"
        marker-end="url(#arrow)"
      ></path>
    `;
    }).join("");

    nodeLayer.innerHTML = nodes.map(node => {
        const position = positions[node.id];
        const selected = state.selected === node.id ? "selected" : "";
        const linking = state.from === node.id ? "linking" : "";

        return `
      <div
        class="card ${selected} ${linking}"
        data-id="${esc(node.id)}"
        data-kind="${esc(node.kind)}"
        style="left:${position.x - CARD_WIDTH / 2}px;top:${position.y - CARD_HEIGHT / 2}px"
      >
        <div class="kind">● &nbsp; ${esc(node.kind)}</div>
        <div class="title">${esc(node.label)}</div>
        <div class="id">${esc(node.id)}</div>
      </div>
    `;
    }).join("");

    $("#empty").classList.toggle("hidden", nodes.length > 0);

    document.querySelectorAll(".card").forEach(card => {
        const id = card.dataset.id;

        card.addEventListener("click", () => {
            if (state.from) {
                if (id !== state.from) {
                    source.value = source.value.trimEnd()
                        + `\nlink ${state.from} -> ${id}\n`;

                    state.from = null;
                    queueCompile();
                } else {
                    toast("Choose another block as the target");
                }

                return;
            }

            state.selected = id;
            draw();
            inspect(id);
        });

        card.addEventListener("pointerdown", event => {
            if (state.from) return;

            const start = positions[id];
            const startX = event.clientX;
            let moved = false;

            card.setPointerCapture(event.pointerId);

            card.onpointermove = moveEvent => {
                const deltaX = (moveEvent.clientX - startX) / state.zoom;

                if (Math.abs(deltaX) > 4) {
                    moved = true;
                }

                if (!moved) return;

                positions[id] = {
                    ...positions[id],
                    x: start.x + deltaX
                };

                card.style.left =
                    `${positions[id].x - CARD_WIDTH / 2}px`;
            };

            card.onpointerup = () => {
                card.onpointermove = null;

                if (moved) {
                    draw();
                }
            };
        });
    });

    applyViewport();
}