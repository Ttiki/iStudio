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
const source = $("#source");

const state = {
    data: null,
    selected: null,
    from: null,
    positions: new Map(),
    timer: null,
    compileRequest: 0
};

const SVG_NS = "http://www.w3.org/2000/svg";
const PADDING = 32;
const ROW_GAP = 155;
const COLUMN_GAP = 32;

source.value = localStorage.getItem("istudio-source") ?? EXAMPLE;

function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

async function post(url, data) {
    const response = await fetch(url, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(data)
    });
    return response.json();
}

function toast(message) {
    const element = $("#toast");
    element.textContent = message;
    element.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => element.classList.remove("show"), 2100);
}

async function compile() {
    clearTimeout(state.timer);
    const request = ++state.compileRequest;
    const text = source.value;
    localStorage.setItem("istudio-source", text);

    try {
        const result = await post("/api/compile", {source: text});
        if (request !== state.compileRequest || text !== source.value) return null;

        if (!result.ok) {
            state.data = null;
            const diagnostics = result.diagnostics ?? [];
            $("#summary").textContent = `${diagnostics.length || 1} issue(s)`;
            $("#compiler-out").innerHTML = diagnostics.length
                ? diagnostics.map(d =>
                    `<div class="diag">Line ${esc(d.line)} · ${esc(d.code)}: ${esc(d.message)}</div>`
                ).join("")
                : `<div class="diag">${esc(result.error || "Compilation failed")}</div>`;
            $("#source-state").textContent = "● Needs attention";
            clearBoard();
            return null;
        }

        state.data = result;
        $("#summary").textContent =
            `${result.nodes.length} blocks · ${result.links.length} connections`;
        $("#compiler-out").innerHTML =
            `<div class="ok">✓ ${esc(result.summary)}</div>` +
            `<div>Order · ${esc(result.topology)}</div>`;
        $("#source-state").textContent = "● Compiled";

        draw();
        return result;
    } catch (error) {
        if (request !== state.compileRequest || text !== source.value) return null;
        state.data = null;
        clearBoard();
        $("#compiler-out").textContent = error.message;
        $("#summary").textContent = "Compiler unavailable";
        $("#source-state").textContent = "● Compile failed";
        return null;
    }
}

function queueCompile() {
    ++state.compileRequest;
    clearTimeout(state.timer);
    $("#source-state").textContent = "● Changes pending";
    state.timer = setTimeout(compile, 300);
}

function clearBoard() {
    $("#nodes").replaceChildren();
    $("#edges").replaceChildren();
    $("#empty").classList.add("hidden");
    $("#inspect").classList.add("hidden");
    $("#empty-inspector").classList.remove("hidden");
    state.selected = null;
    state.from = null;
}

/*
 * Impacts occupy the top row. Other blocks are ranked by their longest
 * contribution path to an impact. Detached branches go below those rows.
 */
function rankByGraph(nodes, links) {
    const outgoing = new Map(nodes.map(node => [node.id, []]));
    const indegree = new Map(nodes.map(node => [node.id, 0]));
    const byId = new Map(nodes.map(node => [node.id, node]));

    for (const {from, to} of links) {
        if (!byId.has(from) || !byId.has(to)) continue;
        outgoing.get(from).push(to);
        indegree.set(to, indegree.get(to) + 1);
    }

    const order = nodes.filter(node => indegree.get(node.id) === 0)
        .map(node => node.id);

    for (let i = 0; i < order.length; i++) {
        for (const next of outgoing.get(order[i])) {
            indegree.set(next, indegree.get(next) - 1);
            if (indegree.get(next) === 0) order.push(next);
        }
    }

    const impactRank = new Map();
    const sinkDepth = new Map();
    let deepestImpactRank = 0;

    for (let i = order.length - 1; i >= 0; i--) {
        const id = order[i];
        let depth = 0;
        let rank = -1;

        for (const child of outgoing.get(id)) {
            depth = Math.max(depth, 1 + sinkDepth.get(child));
            if (impactRank.has(child)) {
                rank = Math.max(rank, 1 + impactRank.get(child));
            }
        }

        sinkDepth.set(id, depth);
        if (byId.get(id).kind === "impact") rank = 0;
        if (rank >= 0) {
            impactRank.set(id, rank);
            deepestImpactRank = Math.max(deepestImpactRank, rank);
        }
    }

    return new Map(nodes.map(node => [
        node.id,
        impactRank.get(node.id) ?? deepestImpactRank + 1 + sinkDepth.get(node.id)
    ]));
}

function makeCard(node) {
    const card = document.createElement("div");
    card.className = "card";
    card.dataset.id = node.id;
    card.dataset.kind = node.kind;
    card.classList.toggle("selected", state.selected === node.id);
    card.classList.toggle("linking", state.from === node.id);
    card.classList.toggle("outside", node.accountability === "OUTSIDE");
    card.style.touchAction = "none";

    const kind = document.createElement("div");
    kind.className = "kind";
    kind.textContent = `●  ${node.kind}` +
        (node.accountability === "OUTSIDE" ? " · Outside ceiling" : "");

    const title = document.createElement("div");
    title.className = "title";
    title.textContent = node.label;
    title.title = node.label;

    const id = document.createElement("div");
    id.className = "id";
    id.textContent = node.id;
    card.append(kind, title, id);
    return card;
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(value, max));
}

/*
 * All geometry is in board pixels. Each box stores its center and the
 * measured size of its card. The SVG uses the same origin and scale.
 */
function edgePath(from, to) {
    if (from.rank !== to.rank) {
        const direction = to.y < from.y ? -1 : 1;
        const startY = from.y + direction * from.height / 2;
        const endY = to.y - direction * (to.height / 2 + 2);
        const bend = Math.abs(endY - startY) * 0.45;

        return `M ${from.x} ${startY}
                C ${from.x} ${startY + direction * bend},
                  ${to.x} ${endY - direction * bend},
                  ${to.x} ${endY}`;
    }

    const direction = to.x >= from.x ? 1 : -1;
    const startX = from.x + direction * from.width / 2;
    const endX = to.x - direction * (to.width / 2 + 2);
    const middle = (startX + endX) / 2;

    return `M ${startX} ${from.y}
            C ${middle} ${from.y}, ${middle} ${to.y}, ${endX} ${to.y}`;
}

function draw() {
    if (!state.data) return;

    const {nodes, links} = state.data;
    const board = $("#board");
    const layer = $("#nodes");
    const svg = $("#edges");
    const ranks = rankByGraph(nodes, links);
    // Keep automatic rows available even when their last card is dragged away.
    const rows = new Map([...ranks.values()].map(rank => [rank, []]));
    const rowCenters = new Map();
    const boxes = new Map();
    const cards = new Map();

    layer.replaceChildren();
    svg.innerHTML = `
        <defs>
            <marker id="arrow" viewBox="0 0 10 10"
                    refX="10" refY="5" markerWidth="8" markerHeight="8"
                    markerUnits="userSpaceOnUse" orient="auto">
                <path d="M0 0L10 5 0 10z" fill="#84968a"></path>
            </marker>
        </defs>`;
    $("#empty").classList.toggle("hidden", nodes.length > 0);

    // Insert the cards before measuring them. A wrapped ID or label can
    // make a card taller than the other cards in its row.
    for (const node of nodes) {
        const card = makeCard(node);
        cards.set(node.id, card);
        layer.append(card);
    }

    for (const node of nodes) {
        const card = cards.get(node.id);
        const rank = state.positions.get(node.id)?.manualRank ?? ranks.get(node.id);
        const box = {
            id: node.id,
            rank,
            width: card.offsetWidth,
            height: card.offsetHeight,
            x: 0,
            y: 0
        };

        boxes.set(node.id, box);
        if (!rows.has(rank)) rows.set(rank, []);
        rows.get(rank).push(box);
    }

    function rowWidth(row) {
        return row.reduce((sum, box) => sum + box.width, 0)
            + Math.max(0, row.length - 1) * COLUMN_GAP;
    }

    let width = Math.max(1060, board.clientWidth);
    for (const row of rows.values()) {
        width = Math.max(width, rowWidth(row) + 2 * PADDING);
    }

    // Measure rows before snapping cards to their vertical centers.
    let rowTop = PADDING;
    const sortedRanks = [...rows.keys()].sort((a, b) => a - b);

    for (const rank of sortedRanks) {
        const row = rows.get(rank);
        const rowHeight = row.length ? Math.max(...row.map(box => box.height)) : 80;
        rowCenters.set(rank, rowTop + rowHeight / 2);
        let nextLeft = (width - rowWidth(row)) / 2;

        for (const box of row) {
            const saved = state.positions.get(box.id);
            const centeredX = nextLeft + box.width / 2;
            const preferredX = saved?.rank === rank ? saved.x : centeredX;

            box.x = clamp(
                preferredX,
                PADDING + box.width / 2,
                width - PADDING - box.width / 2
            );
            box.y = rowTop + rowHeight / 2;
            nextLeft += box.width + COLUMN_GAP;

            const card = cards.get(box.id);
            card.style.left = `${box.x - box.width / 2}px`;
            card.style.top = `${box.y - box.height / 2}px`;
        }

        rowTop += Math.max(ROW_GAP, rowHeight + 48);
    }

    let height = Math.max(680, board.clientHeight);
    for (const centerY of rowCenters.values()) {
        height = Math.max(height, centerY + PADDING);
    }
    for (const box of boxes.values()) {
        height = Math.max(height, box.y + box.height / 2 + PADDING);
    }

    // Use identical pixel dimensions for both layers. The board itself
    // scrolls when the graph is larger than the visible area.
    for (const element of [layer, svg]) {
        Object.assign(element.style, {
            position: "absolute",
            left: "0",
            top: "0",
            right: "auto",
            bottom: "auto",
            width: `${width}px`,
            height: `${height}px`
        });
    }

    board.style.overflow = "auto";
    svg.style.overflow = "visible";
    svg.style.pointerEvents = "none";
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    const incidentEdges = new Map(nodes.map(node => [node.id, []]));

    for (const link of links) {
        const from = boxes.get(link.from);
        const to = boxes.get(link.to);
        if (!from || !to) continue;

        const path = document.createElementNS(SVG_NS, "path");
        path.setAttribute("class", link.crossesCeiling ? "edge crossing" : "edge");
        if (link.crossesCeiling) path.style.strokeDasharray = "6 4";
        path.setAttribute("marker-end", "url(#arrow)");
        path.setAttribute("d", edgePath(from, to));
        svg.append(path);

        const edge = {path, from, to};
        incidentEdges.get(link.from).push(edge);
        incidentEdges.get(link.to).push(edge);
    }

    for (const [id, card] of cards) {
        const box = boxes.get(id);
        let suppressClick = false;

        card.addEventListener("click", () => {
            if (suppressClick) return;

            if (state.from) {
                if (state.from === id) {
                    toast("Choose another block as the target");
                    return;
                }
                source.value = `${source.value.trimEnd()}\nlink ${state.from} -> ${id}\n`;
                state.from = null;
                queueCompile();
                return;
            }

            state.selected = id;
            for (const [otherId, otherCard] of cards) {
                otherCard.classList.toggle("selected", otherId === id);
            }
            inspect(id);
        });

        card.addEventListener("pointerdown", event => {
            if (event.button !== 0 || !event.isPrimary || state.from) return;

            suppressClick = false;
            const pointerId = event.pointerId;
            const startX = box.x;
            const startY = box.y;
            const pointerX = event.clientX;
            const pointerY = event.clientY;
            const scrollTop = board.scrollTop;
            const scrollLeft = board.scrollLeft;
            card.setPointerCapture(pointerId);

            function move(e) {
                if (e.pointerId !== pointerId) return;

                const dx = e.clientX - pointerX + board.scrollLeft - scrollLeft;
                const dy = e.clientY - pointerY + board.scrollTop - scrollTop;
                if (!suppressClick && Math.hypot(dx, dy) <= 4) return;
                suppressClick = true;

                box.x = clamp(
                    startX + dx,
                    PADDING + box.width / 2,
                    width - PADDING - box.width / 2
                );

                box.y = clamp(startY + dy, PADDING + box.height / 2,
                    height - PADDING - box.height / 2);
                card.style.top = `${box.y - box.height / 2}px`;
                card.style.left = `${box.x - box.width / 2}px`;

                for (const edge of incidentEdges.get(id)) {
                    edge.path.setAttribute("d", edgePath(edge.from, edge.to));
                }
            }

            function finish(e) {
                if (e.pointerId !== pointerId) return;
                card.removeEventListener("pointermove", move);
                card.removeEventListener("pointerup", finish);
                card.removeEventListener("pointercancel", finish);
                card.removeEventListener("lostpointercapture", finish);
                if (card.hasPointerCapture(pointerId)) {
                    card.releasePointerCapture(pointerId);
                }

                if (!suppressClick) return;
                if (e.type === "pointerup") {
                    let nearest = box.rank;
                    for (const [rank, center] of rowCenters) {
                        if (Math.abs(box.y - center) < Math.abs(box.y - rowCenters.get(nearest))) {
                            nearest = rank;
                        }
                    }
                    const saved = {x: box.x, rank: nearest};
                    if (nearest !== ranks.get(id)) saved.manualRank = nearest;
                    state.positions.set(id, saved);
                }
                draw();
            }

            card.addEventListener("pointermove", move);
            card.addEventListener("pointerup", finish);
            card.addEventListener("pointercancel", finish);
            card.addEventListener("lostpointercapture", finish);
        });
    }

    if (state.selected && boxes.has(state.selected)) {
        inspect(state.selected);
    } else {
        state.selected = null;
        $("#inspect").classList.add("hidden");
        $("#empty-inspector").classList.remove("hidden");
    }
}

function inspect(id) {
    if (!state.data) return;

    const byId = new Map(state.data.nodes.map(node => [node.id, node]));
    const node = byId.get(id);
    if (!node) return;

    const outgoing = state.data.links.filter(link => link.from === id)
        .map(link => byId.get(link.to)?.label ?? link.to);
    const incoming = state.data.links.filter(link => link.to === id)
        .map(link => byId.get(link.from)?.label ?? link.from);

    function rows(labels, arrow, emptyText) {
        if (!labels.length) return `<div class="row">${emptyText}</div>`;
        return labels.map(label => `<div class="row">${arrow} ${esc(label)}</div>`).join("");
    }

    const panel = $("#inspect");
    $("#empty-inspector").classList.add("hidden");
    panel.classList.remove("hidden");
    panel.innerHTML = `
        <div class="inspect-kind">${esc(node.kind)}</div>
        <div class="inspect-title">${esc(node.label)}</div>
        <div class="inspect-id">${esc(id)} · line ${node.line}</div>
        <div class="inspect-label">Contributes to</div>
        ${rows(outgoing, "↗", "No downstream blocks")}
        <div class="inspect-label">Supported by</div>
        ${rows(incoming, "↙", "No upstream blocks")}
        <p><button id="connect">＋ Connect</button> <button id="remove">Delete</button></p>`;

    $("#connect").onclick = () => {
        state.from = id;
        toast("Select a block this one contributes to");
        draw();
    };

    $("#remove").onclick = () => {
        const linesToRemove = new Set([node.line]);
        const lines = source.value.split("\n");
        const attachedLinks = new RegExp(
            `^link\\s+(?:${id}\\s*->\\s*[\\w-]+|[\\w-]+\\s*->\\s*${id})(?=\\s|:|#|$)`
        );
        const observation = new RegExp(`^observe\\s+${id}\\s+using\\s+`);

        lines.forEach((line, index) => {
            if (attachedLinks.test(line) || observation.test(line)) {
                linesToRemove.add(index + 1);
            }
        });

        let removingBlock = false;
        source.value = lines.filter((line, index) => {
            if (linesToRemove.has(index + 1)) {
                removingBlock = true;
                return false;
            }
            if (line.trim() && !line.trimStart().startsWith("#") && /^\S/.test(line)) {
                removingBlock = false;
            }
            return !removingBlock || !line.trim() || line.trimStart().startsWith("#");
        }).join("\n");

        state.positions.delete(id);
        state.selected = null;
        state.from = null;
        panel.classList.add("hidden");
        $("#empty-inspector").classList.remove("hidden");
        queueCompile();
    };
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

    source.value = `${source.value.trimEnd()}\n${kind} ${id} ${JSON.stringify(label)}\n`;
    $("#source-panel").classList.remove("hidden");
    queueCompile();
}

function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], {type}));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$("#compile").onclick = async () => {
    if (await compile()) toast("Pathway compiled");
};

source.oninput = queueCompile;

document.querySelectorAll(".add").forEach(button => {
    button.onclick = () => add(button.dataset.kind);
});

$("#first").onclick = () => add("impact");
$("#toggle-source").onclick = () => $("#source-panel").classList.toggle("hidden");
$("#close-source").onclick = () => $("#source-panel").classList.add("hidden");

$("#save").onclick = () => {
    download("pathway.path", source.value.trimEnd() + "\n", "text/plain");
};

$("#open").onclick = () => $("#file").click();

$("#file").onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    source.value = await file.text();
    state.positions.clear();
    state.selected = null;
    state.from = null;
    $("#board").scrollTo(0, 0);
    $("#project-title").textContent = file.name.replace(/\.path$/i, "");
    event.target.value = "";
    await compile();
};

$("#export").onclick = () => $("#exports").classList.toggle("hidden");

document.querySelectorAll("[data-type]").forEach(button => {
    button.onclick = async () => {
        const data = await compile();
        if (!data) return toast("Fix compiler messages first");

        const type = button.dataset.type;
        download(
            `pathway.${type}`,
            data[type],
            type === "xml" ? "application/xml" : "text/vnd.graphviz"
        );
        $("#exports").classList.add("hidden");
    };
});

document.querySelectorAll(".tab").forEach(button => {
    button.onclick = () => {
        for (const tab of document.querySelectorAll(".tab")) {
            tab.classList.toggle("active", tab === button);
        }
        $("#compiler-out").classList.toggle("hidden", button.dataset.tab !== "compile");
        $("#debug-panel").classList.toggle("hidden", button.dataset.tab !== "debug");
    };
});

$("#debug-form").onsubmit = async event => {
    event.preventDefault();
    const command = $("#command").value.trim();
    if (!command) return;
    if (!await compile()) return toast("Compile successfully first");

    try {
        const result = await post("/api/debug", {source: source.value, command});
        $("#debug-out").textContent +=
            `\nipathway› ${command}\n${result.output || result.error}`;
        $("#command").value = "";
    } catch (error) {
        toast(error.message);
    }
};

fetch("/api/status")
    .then(response => response.json())
    .then(data => {
        $("#engine").textContent = `● Connected · ${data.revision}`;
    })
    .catch(() => {
        $("#engine").textContent = "Compiler unavailable";
    });

compile();
