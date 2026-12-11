const EXAMPLE = `activity workshops "Facilitate team workshops"
output teams "Teams formed"
outcome collaboration "Collaboration"
impact community "Community strengthened"
impact research "Research partnerships"
link workshops -> teams
link teams -> collaboration
link collaboration -> community
link collaboration -> research`;

const $ = selector => document.querySelector(selector);

const state = {
    data: null,
    selected: null,
    from: null,
    positions: {},
    layerSignatures: {},
    timer: null,
    view: "topology",
    zoom: 1,
    panX: 0,
    panY: 0
};

// Keep these values aligned with the card dimensions in styles.css.
const CARD_WIDTH = 168;
const CARD_HEIGHT = 68;

const source = $("#source");
source.value = localStorage.getItem("istudio-source") || EXAMPLE;

const esc = value =>
    String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);

async function post(url, data) {
    const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
    });

    return response.json();
}

function toast(message) {
    const element = $("#toast");

    element.textContent = message;
    element.classList.add("show");

    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => {
        element.classList.remove("show");
    }, 2100);
}

async function compile() {
    localStorage.setItem("istudio-source", source.value);

    try {
        const data = await post("/api/compile", {
            source: source.value
        });

        if (!data.ok) {
            state.data = null;

            $("#summary").textContent =
                `${data.diagnostics?.length || 1} issue(s)`;

            $("#compiler-out").innerHTML = (data.diagnostics || [])
                .map(diagnostic => `
          <div class="diag">
            Line ${diagnostic.line} ·
            ${esc(diagnostic.code)}:
            ${esc(diagnostic.message)}
          </div>
        `)
                .join("");

            $("#source-state").textContent = "● Needs attention";
            return;
        }

        const firstSuccessfulCompile = !state.data;
        state.data = data;

        $("#summary").textContent =
            `${data.nodes.length} blocks · ${data.links.length} connections`;

        $("#compiler-out").innerHTML = `
      <div class="ok">✓ ${esc(data.summary)}</div>
      <div>Order · ${esc(data.topology)}</div>
    `;

        $("#source-state").textContent = "● Compiled";

        draw();

        if (firstSuccessfulCompile) {
            requestAnimationFrame(fitGraph);
        }
    } catch (error) {
        $("#compiler-out").textContent = error.message;
    }
}

/*
 * Compute vertical ranks from the graph.
 * Impacts are pinned to rank 0; upstream blocks are placed below them.
 */
function rankByGraph() {
    const nodes = state.data.nodes;
    const links = state.data.links;
    const nodeById = new Map(nodes.map(node => [node.id, node]));
    const outgoing = new Map(nodes.map(node => [node.id, []]));
    const indegree = new Map(nodes.map(node => [node.id, 0]));

    for (const link of links) {
        if (!nodeById.has(link.from) || !nodeById.has(link.to)) continue;

        outgoing.get(link.from).push(link.to);
        indegree.set(link.to, indegree.get(link.to) + 1);
    }

    const ready = nodes
        .filter(node => indegree.get(node.id) === 0)
        .map(node => node.id);

    const topologicalOrder = [];

    while (ready.length > 0) {
        const id = ready.shift();
        topologicalOrder.push(id);

        for (const next of outgoing.get(id)) {
            indegree.set(next, indegree.get(next) - 1);

            if (indegree.get(next) === 0) {
                ready.push(next);
            }
        }
    }

    const impactRank = new Map();

    for (const id of [...topologicalOrder].reverse()) {
        if (nodeById.get(id).kind === "impact") {
            impactRank.set(id, 0);
            continue;
        }

        const childRanks = outgoing.get(id)
            .map(child => impactRank.get(child))
            .filter(rank => rank !== undefined);

        if (childRanks.length > 0) {
            impactRank.set(id, Math.max(...childRanks) + 1);
        }
    }

    const deepestImpactRank = Math.max(0, ...impactRank.values());
    const distanceToSink = new Map();

    for (const id of [...topologicalOrder].reverse()) {
        const childDepths = outgoing.get(id)
            .map(child => distanceToSink.get(child) ?? 0);

        distanceToSink.set(
            id,
            childDepths.length > 0
                ? Math.max(...childDepths) + 1
                : 0
        );
    }

    const ranks = new Map();

    for (const node of nodes) {
        const rank = impactRank.has(node.id)
            ? impactRank.get(node.id)
            : deepestImpactRank + 1 + distanceToSink.get(node.id);

        ranks.set(node.id, rank);
    }

    return ranks;
}

/*
 * Fixed semantic rows: impacts, outcomes, outputs, activities.
 */
function rankByType() {
    const rankByKind = {
        impact: 0,
        outcome: 1,
        output: 2,
        activity: 3
    };

    return new Map(
        state.data.nodes.map(node => [
            node.id,
            rankByKind[node.kind]
        ])
    );
}

/*
 * Spread connections along block edges so multiple links do not all
 * enter or leave through the same point.
 */
function createEdgePorts(links, positions) {
    const outgoing = new Map();
    const incoming = new Map();

    links.forEach((link, index) => {
        if (!positions[link.from] || !positions[link.to]) return;

        if (!outgoing.has(link.from)) outgoing.set(link.from, []);
        if (!incoming.has(link.to)) incoming.set(link.to, []);

        outgoing.get(link.from).push({ link, index });
        incoming.get(link.to).push({ link, index });
    });

    const sourceOffsets = new Map();
    const targetOffsets = new Map();

    function spreadPorts(groups, offsetMap, otherId) {
        for (const edges of groups.values()) {
            edges.sort((a, b) =>
                positions[otherId(a.link)].x - positions[otherId(b.link)].x
            );

            edges.forEach((edge, index) => {
                const offset = edges.length === 1
                    ? 0
                    : -CARD_WIDTH * 0.38
                    + (CARD_WIDTH * 0.76 * index) / (edges.length - 1);

                offsetMap.set(edge.index, offset);
            });
        }
    }

    spreadPorts(outgoing, sourceOffsets, link => link.to);
    spreadPorts(incoming, targetOffsets, link => link.from);

    return links.map((link, index) => {
        const from = positions[link.from];
        const to = positions[link.to];

        if (!from || !to) return null;

        const sourceOffset = sourceOffsets.get(index) || 0;
        const targetOffset = targetOffsets.get(index) || 0;
        const vertical = Math.abs(to.y - from.y) >= 1;

        if (vertical) {
            const goingUp = to.y < from.y;

            return {
                vertical: true,
                sx: from.x + sourceOffset,
                sy: from.y + (goingUp ? -CARD_HEIGHT / 2 : CARD_HEIGHT / 2),
                ex: to.x + targetOffset,
                ey: to.y + (goingUp ? CARD_HEIGHT / 2 : -CARD_HEIGHT / 2)
            };
        }

        const goingRight = to.x > from.x;

        return {
            vertical: false,
            sx: from.x + (goingRight ? CARD_WIDTH / 2 : -CARD_WIDTH / 2),
            sy: from.y + sourceOffset * 0.35,
            ex: to.x + (goingRight ? -CARD_WIDTH / 2 : CARD_WIDTH / 2),
            ey: to.y + targetOffset * 0.35
        };
    });
}

/*
 * Draw vertical links between rows and horizontal links within a row.
 * Endpoints sit on the block edges so arrowheads meet their targets.
 */
function edgePath(port) {
    if (!port) return "";

    const dx = port.ex - port.sx;
    const dy = port.ey - port.sy;
    const tipLead = 14;

    if (port.vertical) {
        const direction = Math.sign(dy);
        const lineStartY = port.ey - direction * tipLead;
        const curveGap = Math.abs(lineStartY - port.sy);
        const bend = Math.min(
            curveGap * 0.42,
            Math.max(18, Math.abs(dx) * 0.22)
        );
        const leadControl = Math.min(18, bend * 0.5);

        return `M${port.sx},${port.sy}
      C${port.sx},${port.sy + direction * bend}
       ${port.ex},${lineStartY - direction * leadControl}
       ${port.ex},${lineStartY}
      L${port.ex},${port.ey}`;
    }

    const direction = Math.sign(dx);
    const lineStartX = port.ex - direction * tipLead;
    const curveGap = Math.abs(lineStartX - port.sx);
    const bend = Math.min(
        curveGap * 0.42,
        Math.max(18, Math.abs(dy) * 0.8)
    );
    const leadControl = Math.min(18, bend * 0.5);

    return `M${port.sx},${port.sy}
    C${port.sx + direction * bend},${port.sy}
     ${lineStartX - direction * leadControl},${port.ey}
     ${lineStartX},${port.ey}
    L${port.ex},${port.ey}`;
}

function minimizeCrossings(layers, ranks, links, sweeps = 5) {
    const maxRank = Math.max(0, ...ranks.values());

    function sortLayer(rank, direction) {
        const layer = layers.get(rank);
        if (!layer || layer.length < 2) return;

        const order = new Map();

        for (const [otherRank, otherLayer] of layers) {
            otherLayer.forEach((node, index) => {
                order.set(node.id, { rank: otherRank, index });
            });
        }

        const scored = layer.map((node, previousIndex) => {
            let neighborIds;

            if (direction === "up") {
                neighborIds = links
                    .filter(link =>
                        link.from === node.id &&
                        ranks.get(link.to) < rank
                    )
                    .map(link => link.to);

                if (neighborIds.length) {
                    const nearestRank = Math.max(
                        ...neighborIds.map(id => ranks.get(id))
                    );

                    neighborIds = neighborIds.filter(
                        id => ranks.get(id) === nearestRank
                    );
                }
            } else {
                neighborIds = links
                    .filter(link =>
                        link.to === node.id &&
                        ranks.get(link.from) > rank
                    )
                    .map(link => link.from);

                if (neighborIds.length) {
                    const nearestRank = Math.min(
                        ...neighborIds.map(id => ranks.get(id))
                    );

                    neighborIds = neighborIds.filter(
                        id => ranks.get(id) === nearestRank
                    );
                }
            }

            const neighborIndexes = neighborIds
                .map(id => order.get(id)?.index)
                .filter(index => index !== undefined);

            const score = neighborIndexes.length
                ? neighborIndexes.reduce((sum, index) => sum + index, 0)
                / neighborIndexes.length
                : previousIndex;

            return { node, score, previousIndex };
        });

        scored.sort((a, b) =>
            a.score - b.score || a.previousIndex - b.previousIndex
        );

        layer.splice(0, layer.length, ...scored.map(item => item.node));
    }

    for (let sweep = 0; sweep < sweeps; sweep++) {
        // Arrange lower rows using the positions of their linked upper nodes.
        for (let rank = 1; rank <= maxRank; rank++) {
            sortLayer(rank, "up");
        }

        // Arrange upper rows using the positions of their linked lower nodes.
        for (let rank = maxRank - 1; rank >= 0; rank--) {
            sortLayer(rank, "down");
        }
    }
}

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

    const minX = Math.min(...points.map(point => point.x)) - marginX;
    const maxX = Math.max(...points.map(point => point.x)) + marginX;
    const minY = Math.min(...points.map(point => point.y)) - marginY;
    const maxY = Math.max(...points.map(point => point.y)) + marginY;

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

function inspect(id) {
    const node = state.data.nodes.find(item => item.id === id);

    const outgoing = state.data.links
        .filter(link => link.from === id)
        .map(link =>
            state.data.nodes.find(item => item.id === link.to)?.label
        );

    const incoming = state.data.links
        .filter(link => link.to === id)
        .map(link =>
            state.data.nodes.find(item => item.id === link.from)?.label
        );

    $("#empty-inspector").classList.add("hidden");

    const inspector = $("#inspect");
    inspector.classList.remove("hidden");

    inspector.innerHTML = `
    <div class="inspect-kind">${esc(node.kind)}</div>
    <div class="inspect-title">${esc(node.label)}</div>
    <div class="inspect-id">${esc(node.id)} · line ${node.line}</div>

    <div class="inspect-label">Connects to</div>
    ${(outgoing.length ? outgoing : ["No downstream blocks"])
        .map(label => `<div class="row">↗ ${esc(label)}</div>`)
        .join("")}

    <div class="inspect-label">Connected from</div>
    ${(incoming.length ? incoming : ["No upstream blocks"])
        .map(label => `<div class="row">↙ ${esc(label)}</div>`)
        .join("")}

    <p>
      <button id="connect" type="button">＋ Connect</button>
      <button id="remove" type="button">Delete</button>
    </p>
  `;

    $("#connect").onclick = () => {
        state.from = id;
        toast("Select a block this one connects to");
        draw();
    };

    $("#remove").onclick = () => {
        const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

        source.value = source.value
            .split("\n")
            .filter(line => !new RegExp(
                `^${node.kind}\\s+${escapedId}(?:\\s|$)`
                + `|^\\s*link\\s+${escapedId}\\s*->`
                + `|^\\s*link\\s+\\w+\\s*->\\s*${escapedId}(?:\\s|$)`
            ).test(line))
            .join("\n");

        state.selected = null;
        inspector.classList.add("hidden");
        $("#empty-inspector").classList.remove("hidden");
        queueCompile();
    };
}

function queueCompile() {
    clearTimeout(state.timer);

    $("#source-state").textContent = "● Changes pending";
    state.timer = setTimeout(compile, 300);
}

function add(kind) {
    const id = prompt(`Identifier for ${kind}`);
    if (!id) return;

    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(id)) {
        toast("Invalid identifier");
        return;
    }

    const label = prompt("Display label", id);
    if (label === null) return;

    source.value = source.value.trimEnd()
        + `\n${kind} ${id} ${JSON.stringify(label)}\n`;

    $("#source-panel").classList.remove("hidden");
    queueCompile();
}

function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = name;
    anchor.click();

    URL.revokeObjectURL(url);
}

$("#compile").onclick = async () => {
    await compile();

    if (state.data) {
        toast("Pathway compiled");
    }
};

source.oninput = queueCompile;

document.querySelectorAll(".add").forEach(button => {
    button.onclick = () => add(button.dataset.kind);
});

$("#first").onclick = () => add("impact");

$("#toggle-source").onclick = () => {
    $("#source-panel").classList.toggle("hidden");
};

$("#close-source").onclick = () => {
    $("#source-panel").classList.add("hidden");
};

$("#save").onclick = () => {
    download(
        "pathway.path",
        source.value.trimEnd() + "\n",
        "text/plain"
    );
};

$("#open").addEventListener("click", () => {
    $("#file").click();
});

$("#file").addEventListener("change", async event => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
        source.value = await file.text();
        $("#project-title").textContent =
            file.name.replace(/\.path$/i, "");

        state.data = null;
        state.positions = {};
        state.layerSignatures = {};
        state.selected = null;
        state.from = null;

        $("#summary").textContent = `Loading ${file.name}…`;
        $("#source-panel").classList.remove("hidden");

        await compile();

        if (state.data) {
            toast(`Loaded ${file.name}`);
        } else {
            toast("File loaded; check compiler messages");
        }
    } catch (error) {
        $("#summary").textContent = "Could not load file";
        $("#compiler-out").innerHTML =
            `<div class="diag">${esc(error.message)}</div>`;
        toast("Could not load .path file");
    } finally {
        // Allows selecting the same file again.
        event.target.value = "";
    }
});

$("#export").onclick = () => {
    $("#exports").classList.toggle("hidden");
};

document.querySelectorAll("[data-type]").forEach(button => {
    button.onclick = async () => {
        await compile();

        if (!state.data) {
            toast("Fix compiler messages first");
            return;
        }

        const type = button.dataset.type;

        download(
            `pathway.${type}`,
            state.data[type],
            type === "xml" ? "application/xml" : "text/vnd.graphviz"
        );

        $("#exports").classList.add("hidden");
    };
});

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

document.querySelectorAll(".tab").forEach(button => {
    button.onclick = () => {
        document.querySelectorAll(".tab").forEach(tab => {
            tab.classList.toggle("active", tab === button);
        });

        $("#compiler-out").classList.toggle(
            "hidden",
            button.dataset.tab !== "compile"
        );

        $("#debug-panel").classList.toggle(
            "hidden",
            button.dataset.tab !== "debug"
        );
    };
});

$("#debug-form").onsubmit = async event => {
    event.preventDefault();

    const command = $("#command").value.trim();
    if (!command) return;

    await compile();

    if (!state.data) {
        toast("Compile successfully first");
        return;
    }

    const result = await post("/api/debug", {
        source: source.value,
        command
    });

    $("#debug-out").textContent +=
        `\nipathway› ${command}\n${result.output || result.error}`;

    $("#command").value = "";
};

fetch("/api/status")
    .then(response => response.json())
    .then(data => {
        $("#engine").textContent = `● Connected · ${data.revision}`;
    })
    .catch(() => {});

compile();