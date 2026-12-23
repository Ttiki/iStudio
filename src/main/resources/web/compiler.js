"use strict";

function saveSource() {
    try {
        localStorage.setItem("istudio-source", source.value);
    } catch (error) {
        toast("Browser storage is unavailable. Save your .path file to keep these edits.");
    }
}

function applyCompiledData(data, compiledSource) {
    const firstSuccessfulCompile = !state.data;
    state.data = data;
    state.compiledSource = compiledSource;
    if (!data.nodes.some(node => node.id === state.selected)) state.selected = null;
    $("#summary").textContent = `${data.nodes.length} blocks · ${data.links.length} connections`;
    $("#compiler-out").innerHTML = `<div class="ok">✓ ${esc(data.summary)}</div><div>Order · ${esc(data.topology)}</div>`;
    $("#source-state").textContent = "● Compiled";
    draw();
    if (state.selected) inspect(state.selected);
    else clearInspector();
    if (firstSuccessfulCompile) requestAnimationFrame(fitGraph);
}

function showCompileFailure(data) {
    state.data = null;
    state.compiledSource = null;
    state.from = null;
    $("#summary").textContent = `${data.diagnostics?.length || 1} issue(s)`;
    $("#compiler-out").innerHTML = (data.diagnostics?.length ? data.diagnostics : [{ code: "COMPILE", message: data.error || "Compilation failed." }])
        .map(d => `<div class="diag">${d.line ? "Line " + d.line + " · " : ""}${esc(d.code)}: ${esc(d.message)}</div>`).join("");
    $("#source-state").textContent = "● Needs attention";
    $("#nodes").replaceChildren();
    $("#edges").replaceChildren();
    clearInspector();
}

async function compile() {
    clearTimeout(state.timer);
    const sequence = ++state.compileSequence;
    const text = source.value;
    saveSource();
    try {
        const data = await post("/api/compile", { source: text });
        // A slow response must not restore a previous source version or stale line numbers.
        if (sequence !== state.compileSequence || source.value !== text) return false;
        if (!data.ok) {
            showCompileFailure(data);
            return false;
        }
        applyCompiledData(data, text);
        return true;
    } catch (error) {
        if (sequence === state.compileSequence && source.value === text) showCompileFailure({ error: error.message });
        return false;
    }
}

function queueCompile() {
    clearTimeout(state.timer);
    $("#source-state").textContent = "● Changes pending";
    state.timer = setTimeout(compile, 300);
}