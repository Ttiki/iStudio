"use strict";

$("#compile").onclick = async () => {
    if (await compile()) toast("Pathway compiled");
};

source.oninput = () => {
    syncDiagramNameFromSource();
    queueCompile();
};

$("#datasources").onclick = async () => {
    try {
        if ((!state.data || state.compiledSource !== source.value) && !await compile()) return;
        openDatasourceLibrary();
    } catch (error) { toast(error.message); }
};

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

    if (!await compile()) {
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