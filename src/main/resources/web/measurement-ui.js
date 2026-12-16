/** Visual measurement authoring; XML remains the source of truth. */
"use strict";
const MeasurementUI = (() => {
    const NS = PathwayModel.namespace;
    const blockTypes = new Set(["input", "activity", "intervention", "output", "outcome", "impact"]);
    const children = (e, type) => model.children(e, type).filter(n => n.namespaceURI === NS);
    const definitions = () => model.elements(model.initiative).filter(e => e.namespaceURI === NS && e.hasAttribute("id") && !e.hasAttribute("ref"));
    const modern = () => model.languageVersion === "0.2";
    const child = (e, type) => children(e, type)[0];
    const container = (e, type) => child(e, type) || e.appendChild(model.create(type));
    const text = (e, type) => child(e, type)?.textContent || "";
    const sources = () => {
        // Legacy declarations may also be at the document root.
        return model.elements().filter(e => e.namespaceURI === NS && e.hasAttribute("id") && !e.hasAttribute("ref") && (modern() ? e.localName === "source" && e.parentNode.localName === "sources" && model.initiative.contains(e) : e.localName === "dataSource"));
    };
    const resolveSource = ref => sources().find(e => model.id(e) === ref);
    const refs = e => children(e, "dataSource");
    const indicators = owner => definitions().filter(e => e.localName === "indicator" && (e.parentNode === owner || children(e, "observes").some(r => r.getAttribute("ref") === model.id(owner))));
    const editText = (e, type, title) => field(title, text(e, type), value => {
        const existing = child(e, type);
        if (!value) existing?.remove();
        else container(e, type).textContent = value;
    }, true);

    function sourceAttachments(owner) {
        const section = details("Attached data sources · " + refs(owner).length);
        section.append(paragraph(owner.localName === "indicator" ? "Source used to measure this indicator." : "Sources associated directly with this block; indicator sources are listed separately below."));
        for (const ref of refs(owner)) {
            const target = resolveSource(ref.getAttribute("ref"));
            const row = document.createElement("div");
            row.append(paragraph(target ? model.label(target) : "Unresolved source: " + (ref.getAttribute("ref") || "missing ref")));
            if (target) {
                if (text(target, "description")) row.append(paragraph(text(target, "description")));
                row.append(button("Edit shared source", () => navigate(target)));
            }
            row.append(button("Detach", () => change(() => ref.remove(), true)));
            section.append(row);
        }
        const options = sources().filter(s => !refs(owner).some(r => r.getAttribute("ref") === model.id(s)));
        // Version 0.2 currently allows one source per indicator, but multiple on blocks.
        if (!modern() || owner.localName !== "indicator" || !refs(owner).length) {
            section.append(picker("Attach existing source", "", [["", "Choose a source"], ...options.map(e => [model.id(e), model.label(e)])], value => {
                if (!value || !resolveSource(value)) return;
                if (refs(owner).some(r => r.getAttribute("ref") === value)) return;
                const ref = owner.appendChild(model.create("dataSource"));
                ref.setAttribute("ref", value);
            }));
        }
        section.append(button("Create and attach source", () => change(() => {
            if (modern() && owner.localName === "indicator" && refs(owner).length) throw new Error("Detach the current source before replacing it.");
            const source = addSource();
            const ref = owner.appendChild(model.create("dataSource"));
            ref.setAttribute("ref", model.id(source));
            selection = source;
        }, true)));
        return section;
    }

    function addSource() {
        const parent = container(model.initiative, modern() ? "sources" : "monitoring");
        const source = parent.appendChild(model.create(modern() ? "source" : "dataSource"));
        source.setAttribute("id", model.uid("data-source"));
        source.setAttribute("name", "New data source");
        return source;
    }

    function sourceEditor(source) {
        const section = details("Shared data source");
        section.append(paragraph("ID: " + model.id(source)), attributeField(source, "name", "Name"), editText(source, "description", "Description"));
        if (modern()) section.append(editText(source, "citation", "Citation / location"));
        else for (const [key, title] of [["access", "Access conditions"], ["refreshSchedule", "Refresh schedule"]]) section.append(editText(source, key, title));
        const usages = model.elements().filter(e => ["ref", "sourceRef"].some(a => e.getAttribute(a) === model.id(source)));
        section.append(paragraph("Used by " + usages.length + " reference(s). Edits affect every use."));
        for (const ref of usages) {
            let owner = ref.parentNode;
            while (owner && owner.nodeType === 1 && !owner.hasAttribute("id")) owner = owner.parentNode;
            if (owner?.nodeType === 1) section.append(button(model.label(owner), () => navigate(owner)));
        }
        if (!usages.length) section.append(button("Delete unused source", () => change(() => {
            source.remove(); selection = null;
        }, true)));
        section.append(button("Back to programme", () => navigate(null)));
        return section;
    }

    function library() {
        const section = details("Data source library · " + sources().length);
        for (const source of sources()) section.append(button(model.label(source), () => navigate(source)));
        section.append(button("＋ Create data source", () => change(() => { selection = addSource(); }, true)));
        const result = document.createElement("pre");
        result.style.whiteSpace = "pre-wrap";
        const check = button("Check compiler metadata", async () => {
            check.disabled = true;
            result.textContent = "Checking…";
            try {
                const response = await fetch("api/validate", { method: "POST", headers: { "Content-Type": "application/xml", "Accept": "application/json" }, body: model.serialize() });
                const payload = await response.json();
                if (!payload.metadata) throw new Error(payload.message || "The server does not yet return measurement metadata.");
                result.textContent = JSON.stringify({ valid: payload.valid, metadata: payload.metadata, diagnostics: payload.diagnostics }, null, 2);
            } catch (error) { result.textContent = error.message; }
            finally { check.disabled = false; }
        });
        section.append(check, result);
        return section;
    }

    function indicatorEditor(indicator, owner) {
        const card = details(model.label(indicator));
        card.append(paragraph("ID: " + model.id(indicator)), attributeField(indicator, "name", "Indicator name"));
        for (const [key, title] of [["definition", "Definition"], ["method", "Measurement method"], ["calculation", "Calculation / coding rule"], ["unit", "Unit"], ["collectionSchedule", "Collection schedule"]]) {
            if (modern() || key !== "method") card.append(editText(indicator, key, title));
        }
        const actors = definitions().filter(e => e.localName === "actor");
        const existingOwner = child(indicator, "owner")?.getAttribute("ref") || "";
        const ownerOptions = [["", "Unspecified"], ...actors.map(e => [model.id(e), model.label(e)])];
        if (existingOwner && !ownerOptions.some(([id]) => id === existingOwner)) ownerOptions.push([existingOwner, "Unresolved: " + existingOwner]);
        card.append(picker("Indicator owner", existingOwner, ownerOptions, value => {
            if (!value) child(indicator, "owner")?.remove();
            else container(indicator, "owner").setAttribute("ref", value);
        }), sourceAttachments(indicator));
        if (modern()) {
            const targetSection = details("Expected achievement");
            // Do not create empty optional XML elements merely by opening the inspector.
            const achievement = () => container(indicator, "achievement");
            const current = child(indicator, "achievement");
            const target = child(current, "target");
            const population = child(current, "population");
            targetSection.append(picker("Population", population?.getAttribute("ref") || "", [["", "Unspecified"], ...definitions().filter(e => e.localName === "population").map(e => [model.id(e), model.label(e)])], value => {
                if (!value) child(child(indicator, "achievement"), "population")?.remove();
                else container(achievement(), "population").setAttribute("ref", value);
            }));
            targetSection.append(picker("Target kind", target?.getAttribute("kind") || "qualitative", [["qualitative", "Qualitative"], ["count", "Count"], ["proportion", "Proportion (0–1)"]], value => {
                const node = container(achievement(), "target"); node.setAttribute("kind", value);
            }));
            targetSection.append(picker("Target comparison", target?.getAttribute("operator") || "", [["", "Unspecified"], ["eq", "Equal to"], ["ge", "At least"], ["gt", "More than"], ["le", "At most"], ["lt", "Less than"]], value => {
                if (!value) child(child(indicator, "achievement"), "target")?.removeAttribute("operator");
                else {
                    const node = container(achievement(), "target");
                    if (!node.hasAttribute("kind")) node.setAttribute("kind", "qualitative");
                    node.setAttribute("operator", value);
                }
            }));
            targetSection.append(field("Target", target?.textContent || "", value => {
                const node = container(achievement(), "target");
                if (!node.hasAttribute("kind")) node.setAttribute("kind", "qualitative");
                node.textContent = value;
            }, true));
            for (const [key, title] of [["threshold", "Achievement threshold"], ["timeline", "Deadline (relative text)"]]) targetSection.append(field(title, text(current, key), value => {
                const node = child(child(indicator, "achievement"), key);
                if (!value) node?.remove(); else container(achievement(), key).textContent = value;
            }, true));
            const timeline = child(current, "timeline");
            targetSection.append(field("Deadline date (YYYY-MM-DD, optional)", timeline?.getAttribute("date") || "", value => {
                if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Use YYYY-MM-DD. Validate to check the calendar date.");
                if (value) container(achievement(), "timeline").setAttribute("date", value);
                else child(child(indicator, "achievement"), "timeline")?.removeAttribute("date");
            }));
            card.append(targetSection);
        }
        if (!modern()) {
            const expected = details("Expected change");
            for (const [key, title] of [["population", "Who or what changes?"], ["coverage", "How many change?"], ["magnitude", "How much?"], ["deadline", "By when?"]]) expected.append(field(title, text(child(indicator, "change"), key), value => { container(container(indicator, "change"), key).textContent = value; }, true));
            card.append(expected);
        }
        card.append(button("Delete indicator", () => {
            const uses = model.elements().filter(e => ["ref", "indicatorRef"].some(a => e.getAttribute(a) === model.id(indicator)));
            if (uses.length) { toast("This indicator is referenced elsewhere. Remove those references before deleting it."); return; }
            if (confirm("Delete this indicator?")) change(() => { indicator.remove(); if (selection === indicator) selection = owner || null; }, true);
        }));
        return card;
    }

    function blockInspector(owner) {
        const section = details("Indicators · " + indicators(owner).length);
        for (const indicator of indicators(owner)) section.append(indicatorEditor(indicator, owner));
        section.append(button("＋ Add indicator", () => change(() => {
            const indicator = model.addIndicator(owner);
            if (!modern()) for (const ref of children(indicator, "dataSource")) if (!ref.hasAttribute("ref")) ref.remove();
        }, true)));
        const wrapper = document.createElement("div");
        wrapper.append(sourceAttachments(owner), section, button("Open source library", () => navigate(null)));
        return wrapper;
    }
    return { blockTypes, sources, indicators, library, sourceEditor, indicatorEditor, blockInspector };
})();