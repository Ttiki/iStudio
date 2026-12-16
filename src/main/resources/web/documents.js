"use strict";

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
            `pathway.${type}`,
            state.data[type],
            type === "xml" ? "application/xml" : "text/vnd.graphviz"
        );

        $("#exports").classList.add("hidden");
    };
});