"use strict";

function inspect(id) {
    const node = state.data?.nodes.find(item => item.id === id);
    if (!node) { clearInspector(); return; }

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

    $("#remove").onclick = async () => {
        try {
            const expected = SourceEdits.snapshot();
            if (!confirm("Delete this block, its indicators, links and source attachments?")) return;
            const record = SourceEdits.declaration(id);
            await SourceEdits.commit(expected, text => SourceEdits.removeDeclaration(text, record));
        } catch (error) { toast(error.message); }
    };
    if (state.data.metadata) {
        renderIndicators(inspector, node);
        renderDataSources(inspector, node);
    } else {
        const help = document.createElement("p");
        help.textContent = "Update StudioServer and MetadataJson to enable indicator and data source editing.";
        inspector.append(help);
    }
}

function clearInspector() {
    $("#inspect").replaceChildren();
    $("#inspect").classList.add("hidden");
    $("#empty-inspector").classList.remove("hidden");
}