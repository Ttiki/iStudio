"use strict";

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