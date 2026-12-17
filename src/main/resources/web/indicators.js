"use strict";

function indicatorsFor(blockId) {
    return SourceEdits.declarations("indicator").filter(indicator => indicator.owner === blockId);
}

function editIndicator(blockId, indicatorId = null) {
    const expected = SourceEdits.snapshot();
    const record = indicatorId ? SourceEdits.declaration(indicatorId) : null;
    const sources = SourceEdits.declarations("datasource");
    const value = key => record ? SourceEdits.properties(record, key)[0] || "" : "";
    openEditor(record ? "Edit indicator" : "Add indicator", form => {
        const id = formField(form, "Identifier", record?.id || "indicator_" + Math.random().toString(36).slice(2, 9), { required: true, readOnly: Boolean(record) });
        const label = formField(form, "Display label", record?.label || "");
        const sourceChoices = [["", "No source yet"], ...sources.map(source => [source.id, source.label])];
        const datasource = formField(form, "Data source", value("source"), { choices: sourceChoices });
        const field = formField(form, "Source field", value("field"));
        const calculation = formField(form, "Calculation / coding rule", value("calculation"));
        const unit = formField(form, "Unit", value("unit"));
        const questions = formField(form, "Validation questions (one per line)", record ? SourceEdits.properties(record, "validation_question").join("\n") : "", { multiline: true });
        return async () => {
            const values = { source: [datasource.value], field: [field.value], calculation: [calculation.value], unit: [unit.value], validation_question: questions.value.split(/\r?\n/).filter(q => q.trim()) };
            await SourceEdits.commit(expected, text => record
                ? SourceEdits.updateDeclaration(text, record, label.value, values)
                : SourceEdits.addIndicator(text, blockId, id.value.trim(), label.value, values));
        };
    });
}

function renderIndicators(parent, block) {
    const section = document.createElement("section"); section.className = "measurement-section";
    const heading = document.createElement("h3");
    const indicators = indicatorsFor(block.id);
    heading.textContent = "Indicators · " + indicators.length;
    section.append(heading);
    for (const indicator of indicators) {
        const card = document.createElement("article"); card.className = "measurement-card";
        const title = document.createElement("strong"); title.textContent = indicator.label;
        const identity = document.createElement("small"); identity.textContent = indicator.id;
        card.append(title, identity);
        for (const attribute of indicator.attributes) {
            const row = document.createElement("p");
            const sourceDeclaration = attribute.key === "source" ? SourceEdits.declaration(attribute.value) : null;
            row.textContent = `${attribute.key}: ${sourceDeclaration?.label || attribute.value}`;
            card.append(row);
            if (sourceDeclaration) card.append(actionButton("Edit shared source", () => editDatasource(sourceDeclaration.id)));
        }
        const actions = document.createElement("div"); actions.className = "measurement-actions";
        actions.append(actionButton("Edit indicator", () => editIndicator(block.id, indicator.id)), actionButton("Delete indicator", async () => {
            const expected = SourceEdits.snapshot();
            if (confirm("Delete indicator " + indicator.label + "?")) await SourceEdits.commit(expected, text => SourceEdits.removeDeclaration(text, indicator));
        }));
        card.append(actions); section.append(card);
    }
    section.append(actionButton("＋ Add indicator", () => editIndicator(block.id)));
    parent.append(section);
}