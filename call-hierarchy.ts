declare const editor: EditorAPI;

type CallHierarchyItem = {
    name: string;
    uri: string;
    selectionRange: { start: { line: number; character: number } };
    [key: string]: unknown;
};

type IncomingCall = { from: CallHierarchyItem };

type Branch = {
    item: CallHierarchyItem;
    parent: Branch | null;
    depth: number;
    recursive: boolean;
    expanded: boolean;
    children?: Branch[];
};
type Panel = {
    bufferId: number;
    splitId: number;
    windowId: number;
    language: string;
    root: Branch;
    selected: Branch | null;
};

function makeBranch(item: CallHierarchyItem, parent: Branch | null): Branch {
    const sameItem = (other: CallHierarchyItem) => {
        // Clangd serializes its stable SymbolID as 16 hex digits in data.
        // Other servers may use data for unrelated request context.
        if (typeof item.data === "string" && /^[0-9a-f]{16}$/i.test(item.data) && item.data === other.data) {
            return true;
        }
        const position = item.selectionRange.start;
        const otherPosition = other.selectionRange.start;
        return item.uri === other.uri &&
            position.line === otherPosition.line && position.character === otherPosition.character;
    };
    let recursive = false;
    for (let ancestor = parent; ancestor; ancestor = ancestor.parent) {
        if (!sameItem(ancestor.item)) continue;
        recursive = true;
        break;
    }
    return { item, parent, depth: parent ? parent.depth + 1 : -1, recursive, expanded: false };
}

async function incoming(language: string, branch: Branch): Promise<Branch[]> {
    const calls = await editor.sendLspRequest(language, "callHierarchy/incomingCalls", {
        item: branch.item,
    }) as IncomingCall[] | null;
    return (calls ?? []).map(({ from }) => makeBranch(from, branch));
}

function visibleBranches(root: Branch): Branch[] {
    const rows: Branch[] = [];
    function visit(branch: Branch) {
        rows.push(branch);
        if (branch.expanded) branch.children?.forEach(visit);
    }
    root.children?.forEach(visit);
    return rows;
}

function render(panel: Panel) {
    const rows = visibleBranches(panel.root);
    const lines = ["[Close]", `Incoming calls for ${panel.root.item.name}`];
    for (const branch of rows) {
        const selected = branch === panel.selected ? "*" : " ";
        const arrow = branch.recursive || branch.children?.length === 0
            ? " " : branch.expanded ? branch.children ? "v" : "~" : ">";
        const file = editor.pathBasename(editor.fileUriToPath(branch.item.uri));
        const label = file ? `${branch.item.name} (${file})` : branch.item.name;
        lines.push(`${selected} ${"  ".repeat(branch.depth)}${arrow} ${label}${branch.recursive ? " [recursive]" : ""}`);
    }
    if (rows.length === 0) lines.push("No incoming calls.");
    editor.setVirtualBufferContent(panel.bufferId, [{ text: lines.join("\n") + "\n" }]);
    const selectedRow = panel.selected ? rows.indexOf(panel.selected) + 2 : 0;
    editor.scrollBufferToLine(panel.bufferId, selectedRow);
}

const pendingBranches = new WeakSet<Branch>();

async function expand(panel: Panel, branch: Branch) {
    if (branch.recursive || branch.expanded || branch.children?.length === 0) return;
    branch.expanded = true;
    render(panel);
    if (branch.children || pendingBranches.has(branch)) return;

    pendingBranches.add(branch);
    try {
        branch.children = await incoming(panel.language, branch);
        if (branch.children.length === 0) branch.expanded = false;
    } catch (error) {
        branch.expanded = false;
        if (activePanel() === panel) editor.setStatus(`Call Hierarchy: ${String(error)}`);
    } finally {
        pendingBranches.delete(branch);
        if (panels.get(panel.windowId) === panel) render(panel);
    }
}

function activePanel() {
    const panel = panels.get(editor.activeWindow());
    return panel?.bufferId === editor.getActiveBufferId() ? panel : undefined;
}

function select(offset: number) {
    const panel = activePanel();
    if (!panel) return;
    const rows = visibleBranches(panel.root);
    const index = panel.selected ? rows.indexOf(panel.selected) + offset : offset > 0 ? 0 : rows.length - 1;
    panel.selected = rows[Math.max(0, Math.min(rows.length - 1, index))] ?? null;
    render(panel);
}

function collapse(panel: Panel, branch: Branch) {
    branch.expanded = false;
    panel.selected = branch;
    render(panel);
}

const panelName = "*Call Hierarchy*";
const mode = "call-hierarchy";
const panels = new Map<number, Panel>();
const requests = new Map<number, symbol>();

function closePanel(bufferId: number) {
    for (const [windowId, panel] of panels) {
        if (panel.bufferId === bufferId) {
            requests.delete(windowId);
            editor.closeBuffer(bufferId);
            editor.closeSplit(panel.splitId);
            return;
        }
    }
}

registerHandler("call_hierarchy_close", () => closePanel(editor.getActiveBufferId()));
registerHandler("call_hierarchy_up", () => select(-1));
registerHandler("call_hierarchy_down", () => select(1));
registerHandler("call_hierarchy_expand", async () => {
    const panel = activePanel();
    if (panel?.selected) await expand(panel, panel.selected);
});
registerHandler("call_hierarchy_collapse", () => {
    const panel = activePanel();
    const branch = panel?.selected;
    if (!panel || !branch) return;
    if (branch.expanded) {
        collapse(panel, branch);
    } else if (branch.parent && branch.parent !== panel.root) {
        panel.selected = branch.parent;
        render(panel);
    }
});
editor.defineMode(mode, [
    ["Escape", "call_hierarchy_close"],
    ["Up", "call_hierarchy_up"], ["Down", "call_hierarchy_down"],
    ["Right", "call_hierarchy_expand"], ["Left", "call_hierarchy_collapse"],
], true);

registerHandler("call_hierarchy_click", async (event: MouseClickHookArgs) => {
    const panel = panels.get(editor.activeWindow());
    if (!panel || event.buffer_id !== panel.bufferId || event.button !== "left" ||
        event.buffer_row === null || event.buffer_col === null) return;
    if (event.buffer_row === 0 && event.buffer_col < 7) {
        closePanel(panel.bufferId);
        return;
    }
    const branch = visibleBranches(panel.root)[event.buffer_row - 2];
    if (!branch) return;
    panel.selected = branch;
    render(panel);
    if (event.buffer_col !== 2 + branch.depth * 2) return;
    if (branch.expanded) collapse(panel, branch);
    else await expand(panel, branch);
});
editor.on("mouse_click", "call_hierarchy_click");

registerHandler("call_hierarchy_closed", (event: { buffer_id: number; window_id: number }) => {
    for (const [windowId, panel] of panels) {
        if (panel.bufferId === event.buffer_id) {
            panels.delete(windowId);
            requests.delete(windowId);
        }
    }
});
editor.on("buffer_closed", "call_hierarchy_closed");

registerHandler("call_hierarchy_show", async () => {
    const windowId = editor.activeWindow();
    const request = Symbol();
    requests.set(windowId, request);
    const bufferId = editor.getActiveBufferId();
    const isCurrent = () => requests.get(windowId) === request && editor.activeWindow() === windowId;
    const isSourceCurrent = () => isCurrent() && editor.getActiveBufferId() === bufferId;
    const buffer = editor.getBufferInfo(bufferId);
    const uri = buffer?.path && editor.pathToFileUri(buffer.path);
    const cursor = editor.getPrimaryCursor();
    if (!buffer || !uri || !cursor || cursor.line === null) {
        editor.setStatus("Call Hierarchy: place the cursor on a function in a source file.");
        return;
    }

    try {
        const line = cursor.line;
        const lineStart = await editor.getLineStartPosition(line);
        if (lineStart === null || !isSourceCurrent()) return;
        // Fresh reports bytes. Clangd uses the LSP default UTF-16 positions.
        const prefix = lineStart === cursor.position
            ? "" : await editor.getBufferText(bufferId, lineStart, cursor.position);
        if (!isSourceCurrent()) return;
        const items = await editor.sendLspRequest(buffer.language, "textDocument/prepareCallHierarchy", {
            textDocument: { uri },
            position: { line, character: prefix.length },
        }) as CallHierarchyItem[] | null;
        if (!isSourceCurrent()) return;
        const root = items?.[0];
        if (!root) {
            editor.setStatus("Call Hierarchy: no function at the cursor.");
            return;
        }

        const rootBranch = makeBranch(root, null);
        rootBranch.children = await incoming(buffer.language, rootBranch);
        if (!isSourceCurrent()) return;

        let panel = panels.get(windowId);
        if (panel && !editor.listSplits().some(split => split.splitId === panel?.splitId)) {
            panels.delete(windowId);
            editor.closeBuffer(panel.bufferId);
            panel = undefined;
        }
        if (!panel) {
            const created = await editor.createVirtualBufferInSplit({
                name: panelName, mode, direction: "horizontal", ratio: 0.65,
                readOnly: true, editingDisabled: true, showLineNumbers: false,
                showCursors: false, lineWrap: false,
            });
            if (!isCurrent() || created.splitId === null) {
                editor.closeBuffer(created.bufferId);
                if (created.splitId !== null) editor.closeSplit(created.splitId);
                return;
            }
            panel = {
                bufferId: created.bufferId, splitId: created.splitId,
                windowId, language: buffer.language, root: rootBranch, selected: null,
            };
        }
        panel = { ...panel, language: buffer.language, root: rootBranch, selected: null };
        panels.set(windowId, panel);
        editor.setSplitBuffer(panel.splitId, panel.bufferId);
        render(panel);
        editor.focusSplit(panel.splitId);
    } catch (error) {
        if (isSourceCurrent()) editor.setStatus(`Call Hierarchy: ${String(error)}`);
    }
});
editor.registerCommand("Show Call Hierarchy", "Show callers of the function at the cursor", "call_hierarchy_show", null);
