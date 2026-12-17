"use strict";

const $ = selector => document.querySelector(selector);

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

function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = name;
    anchor.click();

    URL.revokeObjectURL(url);
}

/** A small DOM-only form builder: entered values are never inserted as HTML. */
function formField(form, labelText, value = "", options = {}) {
    const label = document.createElement("label");
    label.className = "measurement-field";
    const caption = document.createElement("span");
    caption.textContent = labelText;
    const input = document.createElement(options.choices ? "select" : options.multiline ? "textarea" : "input");
    if (options.choices) {
        for (const [id, text] of options.choices) {
            const item = document.createElement("option");
            item.value = id; item.textContent = text; input.append(item);
        }
    }
    input.value = value;
    input.required = Boolean(options.required);
    input.readOnly = Boolean(options.readOnly);
    label.append(caption, input);
    form.append(label);
    return input;
}

function actionButton(text, action, className = "") {
    const button = document.createElement("button");
    button.type = "button"; button.textContent = text; button.className = className;
    button.addEventListener("click", async () => {
        button.disabled = true;
        try { await action(); }
        catch (error) { toast(error.message); }
        finally { button.disabled = false; }
    });
    return button;
}

function openEditor(title, setup) {
    const dialog = document.createElement("dialog");
    dialog.className = "measurement-dialog";
    const form = document.createElement("form");
    const heading = document.createElement("h2"); heading.textContent = title;
    const body = document.createElement("div");
    const errors = document.createElement("p"); errors.className = "measurement-error"; errors.setAttribute("role", "alert");
    const actions = document.createElement("div"); actions.className = "measurement-actions";
    const cancel = actionButton("Cancel", () => dialog.close());
    const save = document.createElement("button"); save.type = "submit"; save.textContent = "Save"; save.className = "primary";
    actions.append(cancel, save); form.append(heading, body, errors, actions); dialog.append(form);
    const submit = setup(body);
    let saving = false;
    dialog.addEventListener("cancel", event => { if (saving) event.preventDefault(); });
    form.addEventListener("submit", async event => {
        event.preventDefault();
        if (saving) return;
        saving = true; save.disabled = true; cancel.disabled = true; errors.textContent = "Validating…";
        try { await submit(); dialog.close(); }
        catch (error) { errors.textContent = error.message; }
        finally { saving = false; save.disabled = false; cancel.disabled = false; }
    });
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog); dialog.showModal();
    return dialog;
}