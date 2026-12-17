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
        renderAccountability(inspector, node);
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

/** Author an explicit exclusion, leaving inherited/default scope to the compiler. */
function renderAccountability(parent, node) {
    const record = SourceEdits.declaration(node.id);
    if (!record) return;
    const section = document.createElement("section");
    section.className = "measurement-section";
    const heading = document.createElement("h3");
    heading.textContent = "Accountability";
    const status = document.createElement("p");
    status.className = "help";
    status.textContent = node.accountability === "OUTSIDE"
        ? "Current scope: outside the accountability ceiling."
        : node.accountability === "INSIDE"
            ? "Current scope: inside the accountability ceiling."
            : "Current scope: unspecified.";

    const label = document.createElement("label");
    label.className = "accountability-toggle";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = record.attributes.some(attribute => attribute.key === "not_accountable");
    const caption = document.createElement("span");
    caption.textContent = "Mark explicitly outside the accountability ceiling";
    const explanation = document.createElement("p");
    explanation.className = "help";
    explanation.id = "accountability-help-" + node.id;
    explanation.textContent = "This applies to this block. Clearing the mark restores the model's default or inherited scope.";
    checkbox.setAttribute("aria-describedby", explanation.id);
    const error = document.createElement("p");
    error.className = "measurement-error";
    error.setAttribute("role", "alert");

    checkbox.onchange = async () => {
        const outside = checkbox.checked;
        checkbox.disabled = true;
        error.textContent = "";
        try {
            const expected = SourceEdits.snapshot();
            await SourceEdits.commit(expected, text => SourceEdits.setBlockOutside(text, node.id, outside));
        } catch (failure) {
            checkbox.checked = record.attributes.some(attribute => attribute.key === "not_accountable");
            error.textContent = failure.message;
        } finally {
            checkbox.disabled = false;
        }
    };
    label.append(checkbox, caption);
    section.append(heading, status, label, explanation, error);
    parent.append(section);
}