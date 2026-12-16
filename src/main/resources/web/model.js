"use strict";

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