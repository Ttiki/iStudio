"use strict";

/** Diagram names travel with .path files as comments, requiring no DSL changes. */
const DIAGRAM_NAME_PREFIX = "# Diagram: ";
const DEFAULT_DIAGRAM_NAME = "Untitled pathway";

function validateDiagramName(value) {
    if (typeof value !== "string") throw new Error("Enter a diagram name.");
    const name = value.trim();
    if (!name) throw new Error("Enter a diagram name.");
    if (name.length > 160) throw new Error("Keep the diagram name within 160 characters.");
    if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(name)) throw new Error("Use a single-line diagram name.");
    return name;
}

/** Only leading comments are metadata; comments within blocks remain untouched. */
function diagramNameHeaders(text) {
    const lines = text.split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/);
    const headers = [];
    for (let index = 0; index < lines.length; index++) {
        const line = lines[index].trim();
        if (line && !line.startsWith("#")) break;
        const match = line.match(/^#\s*Diagram:\s*(.*)$/);
        if (!match) continue;
        try {
            headers.push({ index, name: validateDiagramName(JSON.parse(match[1])) });
        } catch { /* An ordinary or incomplete comment is not a valid name header. */ }
    }
    return { lines, headers };
}

function diagramNameFromSource(text) {
    return diagramNameHeaders(text).headers[0]?.name || null;
}

function sourceWithDiagramName(text, value) {
    const name = validateDiagramName(value);
    const { lines, headers } = diagramNameHeaders(text);
    const header = DIAGRAM_NAME_PREFIX + JSON.stringify(name);
    if (!headers.length) return header + "\n" + text;
    const first = headers[0].index;
    const duplicates = new Set(headers.slice(1).map(item => item.index));
    return lines.flatMap((line, index) => duplicates.has(index) ? [] : [index === first ? header : line]).join("\n");
}

function setDiagramName(value) {
    const name = validateDiagramName(value);
    state.diagramName = name;
    $("#project-title").textContent = name;
    $("#project-title").setAttribute("title", "Rename diagram");
    $("#project-title").setAttribute("aria-label", "Rename diagram: " + name);
    document.title = name + " — iStudio";
    try { localStorage.setItem("istudio-diagram-name", name); }
    catch { /* The .path comment still preserves the name when the file is saved. */ }
}

function syncDiagramNameFromSource(fallback = state.diagramName || DEFAULT_DIAGRAM_NAME) {
    setDiagramName(diagramNameFromSource(source.value) || fallback);
}

function diagramDownloadName(extension) {
    if (!/^[a-z0-9]+$/i.test(extension)) throw new Error("Invalid export extension.");
    let name = (state.diagramName || DEFAULT_DIAGRAM_NAME).normalize("NFKC")
        .replace(/[\u0000-\u001f\u007f-\u009f<>:"/\\|?*]/g, "-")
        .replace(/\s+/g, " ")
        .replace(/^[. ]+|[. ]+$/g, "")
        .slice(0, 160).replace(/[. ]+$/g, "");
    if (!name) name = "diagram";
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = "_" + name;
    return name + "." + extension;
}

function renameDiagram() {
    const expected = source.value;
    openEditor("Rename diagram", form => {
        const input = formField(form, "Diagram name", state.diagramName, { required: true });
        input.maxLength = 160;
        return () => {
            if (source.value !== expected) throw new Error("The document changed. Reopen Rename diagram before saving.");
            const name = validateDiagramName(input.value);
            source.value = sourceWithDiagramName(expected, name);
            setDiagramName(name);
            saveSource();
            // Naming also works on an unfinished draft; the compiler ignores the header comment.
            queueCompile();
        };
    });
}

let restoredDiagramName = DEFAULT_DIAGRAM_NAME;
try {
    restoredDiagramName = validateDiagramName(localStorage.getItem("istudio-diagram-name") || DEFAULT_DIAGRAM_NAME);
} catch { /* Use the default when browser storage is unavailable or malformed. */ }
syncDiagramNameFromSource(restoredDiagramName);
$("#project-title").onclick = renameDiagram;

$("#save").onclick = () => {
    const namedSource = sourceWithDiagramName(source.value, state.diagramName);
    if (namedSource !== source.value) {
        source.value = namedSource;
        saveSource();
        queueCompile();
    }
    download(
        diagramDownloadName("path"),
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
        const fallbackName = file.name.replace(/\.path$/i, "")
            .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
            .trim().slice(0, 160) || DEFAULT_DIAGRAM_NAME;
        syncDiagramNameFromSource(fallbackName);

        state.data = null;
        state.compiledSource = null;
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
        if (!await compile()) {
            toast("Fix compiler messages first");
            return;
        }

        const type = button.dataset.type;

        download(
            diagramDownloadName(type),
            state.data[type],
            type === "xml" ? "application/xml" : "text/vnd.graphviz"
        );

        $("#exports").classList.add("hidden");
    };
});