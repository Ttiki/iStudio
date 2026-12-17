"use strict";

/** Edits exact compiled source lines, retaining unrelated statements and comments. */
const SourceEdits = (() => {
    const identifier = /^[A-Za-z_][A-Za-z0-9_-]*$/;
    const nodeKinds = new Set(["activity", "output", "outcome", "impact"]);

    function metadata() {
        return state.data?.metadata || { declarations: [], observations: [] };
    }

    function snapshot() {
        if (!state.data?.metadata) {
            throw new Error("Compile with the updated iStudio server to edit measurement metadata.");
        }
        if (state.compiledSource !== source.value) {
            throw new Error("The source has changed. Compile it before editing these declarations.");
        }
        return source.value;
    }

    function declarations(kind) {
        return metadata().declarations.filter(d => !kind || d.kind === kind);
    }

    function declaration(id) {
        return declarations().find(d => d.id === id);
    }

    function properties(record, key) {
        return record.attributes.filter(a => a.key === key).map(a => a.value);
    }

    function quote(value) {
        value = String(value);
        if (/[\r\n\v\f\u0085\u2028\u2029]/.test(value)) {
            throw new Error("Use one line per property value.");
        }
        return '"' + value.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
    }

    function validateId(id) {
        if (!identifier.test(id)) throw new Error("Use a letter or underscore, then letters, numbers, underscores or hyphens.");
        if (declaration(id)) throw new Error("This identifier is already declared: " + id);
    }

    function lines(text) {
        return text.split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/);
    }

    /** A hash inside a quoted DSL value is not a comment. */
    function commentParts(line) {
        let quoted = false;
        for (let i = 0; i < line.length; i++) {
            if (quoted && line[i] === "\\") i++;
            else if (line[i] === '"') quoted = !quoted;
            else if (line[i] === "#" && !quoted) return [line.slice(0, i), line.slice(i)];
        }
        return [line, ""];
    }

    function indent(line) {
        return line.length - line.trimStart().length;
    }

    function span(record, content) {
        const start = record.line - 1;
        if (!Number.isInteger(start) || start < 0 || start >= content.length) throw new Error("Stale declaration location. Recompile first.");
        const base = indent(content[start]);
        let end = start + 1;
        while (end < content.length) {
            const code = commentParts(content[end])[0];
            if (code.trim() && indent(code) <= base) break;
            end++;
        }
        const firstChild = content.slice(start + 1, end).find(line => commentParts(line)[0].trim());
        return { start, end, indent: base, childIndent: firstChild ? indent(firstChild) : base + 4 };
    }

    function openBlock(content, index) {
        const [code, comment] = commentParts(content[index]);
        if (!code.trimEnd().endsWith(":")) content[index] = code.trimEnd() + ":" + (comment ? " " + comment : "");
    }

    function propertyLines(values, padding) {
        return Object.entries(values).flatMap(([key, entries]) => entries
            .filter(value => value.trim())
            .map(value => " ".repeat(padding) + key + ": " + quote(value)));
    }

    function addIndicator(text, ownerId, id, label, values) {
        validateId(id);
        const owner = declaration(ownerId);
        if (!owner || !nodeKinds.has(owner.kind)) throw new Error("Choose a pathway block for this indicator.");
        const content = lines(text), location = span(owner, content);
        openBlock(content, location.start);
        const properties = propertyLines(values, location.childIndent + 4);
        const heading = " ".repeat(location.childIndent) + "indicator " + id + " " + quote(label || id) + (properties.length ? ":" : "");
        content.splice(location.end, 0, heading, ...properties);
        return content.join("\n");
    }

    function addDatasource(text, id, label, values) {
        validateId(id);
        const properties = propertyLines(values, 4);
        return text.trimEnd() + "\ndatasource " + id + " " + quote(label || id)
            + (properties.length ? ":\n" + properties.join("\n") : "") + "\n";
    }

    function updateDeclaration(text, record, label, values) {
        const content = lines(text), location = span(record, content);
        const replacements = new Map(), added = [];
        for (const [key, entries] of Object.entries(values)) {
            const old = record.attributes.filter(a => a.key === key);
            const nonempty = entries.filter(value => value.trim());
            old.forEach((attribute, index) => {
                const line = content[attribute.line - 1];
                const [, comment] = commentParts(line);
                replacements.set(attribute.line - 1, index < nonempty.length
                    ? " ".repeat(indent(line)) + key + ": " + quote(nonempty[index]) + (comment ? " " + comment : "")
                    : comment ? " ".repeat(indent(line)) + comment : null);
            });
            added.push(...propertyLines({ [key]: nonempty.slice(old.length) }, location.childIndent));
        }
        const [code, comment] = commentParts(content[location.start]);
        const opens = code.trimEnd().endsWith(":") || added.length > 0;
        replacements.set(location.start, " ".repeat(location.indent) + record.kind + " " + record.id
            + " " + quote(label || record.id) + (opens ? ":" : "") + (comment ? " " + comment : ""));
        const result = [];
        for (let i = 0; i <= content.length; i++) {
            if (i === location.end) result.push(...added);
            if (i === content.length) break;
            if (!replacements.has(i)) result.push(content[i]);
            else if (replacements.get(i) !== null) result.push(replacements.get(i));
        }
        return result.join("\n");
    }

    /** Clearing the mark restores the model's default/inherited scope. */
    function setBlockOutside(text, blockId, outside) {
        const block = declaration(blockId);
        if (!block || !nodeKinds.has(block.kind)) throw new Error("Choose an activity, output, outcome or impact.");
        return updateDeclaration(text, block, block.label, {
            not_accountable: outside ? ["true"] : [],
        });
    }

    function removeLines(text, indexes) {
        return lines(text).flatMap((line, index) => {
            if (!indexes.has(index)) return [line];
            const [, comment] = commentParts(line);
            return comment ? [" ".repeat(indent(line)) + comment] : [];
        }).join("\n");
    }

    function removeDeclaration(text, record) {
        const removed = declarations().filter(d => d.id === record.id || d.owner === record.id
            || (nodeKinds.has(record.kind) && d.kind === "link" && d.id.split("->").includes(record.id)));
        const indexes = new Set(removed.flatMap(d => [d.line - 1, ...d.attributes.map(a => a.line - 1)]));
        for (const observation of metadata().observations) {
            if (observation.block === record.id) indexes.add(observation.line - 1);
        }
        return removeLines(text, indexes);
    }

    function attach(text, blockId, datasourceId) {
        const block = declaration(blockId), sourceDeclaration = declaration(datasourceId);
        if (!block || !["output", "outcome", "impact"].includes(block.kind)) throw new Error("Direct source attachments require an output, outcome or impact.");
        if (sourceDeclaration?.kind !== "datasource") throw new Error("Choose a declared data source.");
        if (metadata().observations.some(o => o.block === blockId && o.datasource === datasourceId)) return text;
        return text.trimEnd() + `\nobserve ${blockId} using ${datasourceId}\n`;
    }

    function detach(text, observation) {
        return removeLines(text, new Set([observation.line - 1]));
    }

    function datasourceUsages(id) {
        return [
            ...declarations("indicator").filter(d => properties(d, "source").includes(id)).map(d => ({ id: d.id, kind: "indicator", owner: d.owner })),
            ...metadata().observations.filter(o => o.datasource === id).map(o => ({ id: o.block, kind: "block", owner: o.block })),
        ];
    }

    /** Compile a proposed edit before replacing the current source or visible graph. */
    async function commit(expected, transform) {
        if (snapshot() !== expected) throw new Error("The source changed while this editor was open. Reopen it before saving.");
        const next = transform(expected);
        if (next === expected) return;
        const result = await post("/api/compile", { source: next });
        if (!result.ok) throw new Error(result.error || (result.diagnostics || []).map(d => `Line ${d.line}: ${d.message}`).join("\n") || "The edit did not compile.");
        if (source.value !== expected) throw new Error("The source changed during validation. Your edit was not applied.");
        clearTimeout(state.timer);
        state.compileSequence++;
        source.value = next;
        saveSource();
        applyCompiledData(result, next);
    }

    return { metadata, snapshot, declarations, declaration, properties, quote, validateId,
        addIndicator, addDatasource, updateDeclaration, setBlockOutside, removeDeclaration, attach, detach, datasourceUsages, commit };
})();