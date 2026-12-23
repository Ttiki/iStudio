"use strict";

function editDatasource(id = null, afterSave = null) {
    const expected = SourceEdits.snapshot();
    const record = id ? SourceEdits.declaration(id) : null;
    const value = key => record ? SourceEdits.properties(record, key)[0] || "" : "";
    openEditor(record ? "Edit shared data source" : "Create data source", form => {
        const identifier = formField(form, "Identifier", record?.id || "source_" + Math.random().toString(36).slice(2, 9), { required: true, readOnly: Boolean(record) });
        const label = formField(form, "Display label", record?.label || "");
        const type = formField(form, "Type", value("type"));
        const connection = formField(form, "Connection name", value("connection"));
        const db = formField(form, "Database", value("db"));
        const table = formField(form, "Table", value("table"));
        const note = document.createElement("p"); note.className = "help";
        note.textContent = "This edits a reusable declaration. Changes apply everywhere it is referenced. A connection name does not establish a data connection.";
        form.append(note);
        return async () => {
            const values = { type: [type.value], connection: [connection.value], db: [db.value], table: [table.value] };
            await SourceEdits.commit(expected, text => record
                ? SourceEdits.updateDeclaration(text, record, label.value, values)
                : SourceEdits.addDatasource(text, identifier.value.trim(), label.value, values));
            if (afterSave) afterSave();
        };
    });
}

function openDatasourceLibrary() {
    SourceEdits.snapshot();
    const dialog = document.createElement("dialog"); dialog.className = "measurement-dialog";
    const title = document.createElement("h2"); title.textContent = "Data source library";
    const list = document.createElement("div");
    function refresh() {
        list.replaceChildren();
        for (const record of SourceEdits.declarations("datasource")) {
            const card = document.createElement("article"); card.className = "measurement-card";
            const name = document.createElement("strong"); name.textContent = record.label;
            const usage = document.createElement("p");
            const references = SourceEdits.datasourceUsages(record.id);
            usage.textContent = `${record.id} · ${references.length} attachment(s)`;
            card.append(name, usage, actionButton("Edit", () => editDatasource(record.id, refresh)));
            for (const reference of references) {
                const row = document.createElement("p");
                row.textContent = `${reference.kind}: ${reference.id}`;
                card.append(row);
            }
            if (!references.length) card.append(actionButton("Delete unused source", async () => {
                const expected = SourceEdits.snapshot();
                if (SourceEdits.datasourceUsages(record.id).length) throw new Error("This source is now referenced. Detach it before deletion.");
                if (!confirm("Delete unused data source " + record.label + "?")) return;
                await SourceEdits.commit(expected, text => SourceEdits.removeDeclaration(text, record));
                refresh();
            }));
            list.append(card);
        }
        if (!list.childElementCount) {
            const empty = document.createElement("p"); empty.textContent = "No data sources declared yet."; list.append(empty);
        }
    }
    refresh();
    dialog.append(title, list, actionButton("＋ Create data source", () => editDatasource(null, refresh)), actionButton("Close", () => dialog.close()));
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog); dialog.showModal();
}

function renderDataSources(parent, block) {
    const section = document.createElement("section"); section.className = "measurement-section";
    const heading = document.createElement("h3"); heading.textContent = "Attached data sources"; section.append(heading);
    const observations = SourceEdits.metadata().observations.filter(o => o.block === block.id);
    for (const observation of observations) {
        const sourceDeclaration = SourceEdits.declaration(observation.datasource);
        const row = document.createElement("article"); row.className = "measurement-card";
        const title = document.createElement("strong"); title.textContent = sourceDeclaration?.label || observation.datasource;
        row.append(title, actionButton("Edit shared source", () => editDatasource(observation.datasource)), actionButton("Detach", async () => {
            const expected = SourceEdits.snapshot();
            await SourceEdits.commit(expected, text => SourceEdits.detach(text, observation));
        }));
        section.append(row);
    }
    if (block.kind === "activity") {
        const help = document.createElement("p"); help.className = "help";
        help.textContent = "Activities use data sources through their indicators. Direct block attachments are supported on outputs, outcomes and impacts.";
        section.append(help);
    } else {
        const form = document.createElement("form");
        const choices = [["", "Choose an existing data source"], ...SourceEdits.declarations("datasource")
            .filter(d => !observations.some(o => o.datasource === d.id)).map(d => [d.id, d.label])];
        const selected = formField(form, "Attach existing source", "", { choices });
        form.append(actionButton("Attach", async () => {
            if (!selected.value) throw new Error("Choose a data source first.");
            const expected = SourceEdits.snapshot();
            await SourceEdits.commit(expected, text => SourceEdits.attach(text, block.id, selected.value));
        }));
        section.append(form);
    }
    section.append(actionButton("Open data source library", openDatasourceLibrary));
    parent.append(section);
}