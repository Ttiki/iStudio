"use strict";

function draw() {
    if (!state.data) return;

    const nodes = state.data.nodes;
    const links = state.data.links;

    const ranks = accountabilityLayoutRanks(nodes, state.view === "topology"
        ? rankByGraph()
        : rankByType());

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
        class="edge ${link.crossesCeiling === true ? "ceiling-crossing" : ""}"
        d="${path}"
        marker-end="url(#arrow)"
      ></path>
    `;
    }).join("");

    // The guide belongs to the graph world, so zoom and panning apply to it too.
    edgeSvg.innerHTML += accountabilityCeilingSvg(nodes, positions);

    nodeLayer.innerHTML = nodes.map(node => {
        const position = positions[node.id];
        const selected = state.selected === node.id ? "selected" : "";
        const linking = state.from === node.id ? "linking" : "";
        const outside = node.accountability === "OUTSIDE" ? "outside-accountability" : "";

        return `
      <div
        class="card ${selected} ${linking} ${outside}"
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

/** Keep the compiler's declared outside/inside regions on opposite sides of the guide. */
function accountabilityLayoutRanks(nodes, ranks) {
    const known = node => ["INSIDE", "OUTSIDE"].includes(node.accountability);
    if (!nodes.length || !nodes.every(known)) return ranks;

    const result = new Map();
    let nextRank = 0;
    for (const membership of ["OUTSIDE", "INSIDE"]) {
        const region = nodes.filter(node => node.accountability === membership);
        const levels = [...new Set(region.map(node => ranks.get(node.id)))].sort((a, b) => a - b);
        const mapped = new Map(levels.map((rank, index) => [rank, nextRank + index]));
        for (const node of region) result.set(node.id, mapped.get(ranks.get(node.id)));
        nextRank += levels.length;
    }
    return result;
}

/** Project existing accountability flags; use the impact-row guide when scope is unspecified. */
function accountabilityCeilingGeometry(nodes, positions) {
    const placed = nodes.filter(node => {
        const p = positions[node.id];
        return p && Number.isFinite(p.x) && Number.isFinite(p.y);
    });
    if (!placed.length) return null;
    const inside = placed.filter(node => node.accountability === "INSIDE");
    const outside = placed.filter(node => node.accountability === "OUTSIDE");
    const declared = inside.length + outside.length > 0;
    let y;

    if (declared) {
        // A partial or contradictory projection must not suggest a complete boundary.
        if (inside.length + outside.length !== placed.length) return null;
        const outsideBottom = outside.length
            ? Math.max(...outside.map(node => positions[node.id].y + CARD_HEIGHT / 2)) : null;
        const insideTop = inside.length
            ? Math.min(...inside.map(node => positions[node.id].y - CARD_HEIGHT / 2)) : null;
        if (outsideBottom !== null && insideTop !== null) {
            if (outsideBottom >= insideTop) return null;
            y = (outsideBottom + insideTop) / 2;
        } else {
            y = insideTop !== null ? insideTop - 34 : outsideBottom + 34;
        }
    } else {
        const impacts = placed.filter(node => node.kind === "impact");
        if (!impacts.length) return null;
        const bottom = Math.max(...impacts.map(node => positions[node.id].y + CARD_HEIGHT / 2));
        const followingRows = placed.filter(node => node.kind !== "impact")
            .map(node => positions[node.id].y - CARD_HEIGHT / 2).filter(top => top > bottom);
        const gap = followingRows.length ? Math.min(34, (Math.min(...followingRows) - bottom) / 2) : 34;
        y = bottom + gap;
    }

    const cardLeft = Math.min(...placed.map(node => positions[node.id].x - CARD_WIDTH / 2));
    const left = cardLeft - 224;
    const right = Math.max(...placed.map(node => positions[node.id].x + CARD_WIDTH / 2)) + 16;
    // Put the label beside the cards, leaving contribution arrows readable.
    return { left, right, y, labelX: left + 110, labelWidth: 188, labelHeight: 22, declared };
}

function accountabilityCeilingSvg(nodes, positions) {
    const guide = accountabilityCeilingGeometry(nodes, positions);
    if (!guide) return "";
    const description = guide.declared
        ? "Boundary from the compiler's declared accountability."
        : "Visual guide below the lowest impact; accountability membership is unspecified.";
    return `
      <g class="accountability-ceiling" data-declared="${guide.declared}">
        <title>${description}</title>
        <line x1="${guide.left}" y1="${guide.y}" x2="${guide.right}" y2="${guide.y}" />
        <rect x="${guide.labelX - guide.labelWidth / 2}" y="${guide.y - guide.labelHeight / 2}"
              width="${guide.labelWidth}" height="${guide.labelHeight}" rx="4" />
        <text x="${guide.labelX}" y="${guide.y}" dominant-baseline="central">ACCOUNTABILITY CEILING</text>
      </g>`;
}