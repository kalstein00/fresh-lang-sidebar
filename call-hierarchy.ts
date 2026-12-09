declare const editor: EditorAPI;

type CallPosition = { line: number; character: number };
type CallRange = { start: CallPosition; end: CallPosition };

type CallHierarchyItem = {
    name: string;
    uri: string;
    selectionRange: CallRange;
    [key: string]: unknown;
};

type IncomingCall = { from: CallHierarchyItem; fromRanges: CallRange[] };
type OutgoingCall = { to: CallHierarchyItem; fromRanges: CallRange[] };
type Direction = "incoming" | "outgoing";
type DirectionTree = {
    root: Branch;
    selected: Branch | null;
    state: "idle" | "loading" | "ready" | "unsupported" | "failed";
    error?: string;
};
type CallSite = { uri: string; position: CallPosition };
type SitePicker = { sites: CallSite[]; selected: number };

type Branch = {
    item: CallHierarchyItem;
    sites: CallSite[];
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
    sourceSplitId: number;
    language: string;
    direction: Direction;
    trees: Record<Direction, DirectionTree>;
    picker: SitePicker | null;
};

function makeBranch(item: CallHierarchyItem, parent: Branch | null, sites: CallSite[] = []): Branch {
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
    return { item, sites, parent, depth: parent ? parent.depth + 1 : -1, recursive, expanded: false };
}

async function related(language: string, branch: Branch, direction: Direction): Promise<Branch[]> {
    const result = await editor.sendLspRequest(language, `callHierarchy/${direction}Calls`, {
        item: branch.item,
    }) as (IncomingCall | OutgoingCall)[] | null;
    return (result ?? []).map(call => {
        const item = "from" in call ? call.from : call.to;
        // Both directions report ranges in the caller, which is the
        // expanded item for outgoing calls and the returned item for incoming.
        const uri = "from" in call ? call.from.uri : branch.item.uri;
        const sites = call.fromRanges.map(({ start }) => ({ uri, position: start }));
        sites.sort((a, b) => a.position.line - b.position.line || a.position.character - b.position.character);
        return makeBranch(item, branch, sites);
    });
}

function makeTree(item: CallHierarchyItem): DirectionTree {
    return { root: makeBranch(item, null), selected: null, state: "idle" };
}

async function loadTree(language: string, direction: Direction, tree: DirectionTree) {
    tree.state = "loading";
    try {
        tree.root.children = await related(language, tree.root, direction);
        tree.state = "ready";
        delete tree.error;
    } catch (error) {
        const message = String(error);
        // Fresh exposes an LSP error as text ending in "(code N)".
        tree.state = /\(code -32601\)$/.test(message) ? "unsupported" : "failed";
        tree.error = message;
    }
}

function currentTree(panel: Panel) {
    return panel.trees[panel.direction];
}

const directionLabels = { incoming: "Callers", outgoing: "Callees" } as const;
const closeLabel = "[Close]";
const controlsGap = "  ";

function directionLabel(direction: Direction, current: Direction) {
    const label = directionLabels[direction];
    return direction === current ? `(${label})` : `[${label}]`;
}

async function switchDirection(panel: Panel, direction: Direction) {
    if (panel.direction === direction && currentTree(panel).state !== "failed") return;
    pendingJumps.delete(panel);
    panel.direction = direction;
    panel.picker = null;

    const tree = currentTree(panel);
    const pending = tree.state === "idle" || tree.state === "failed"
        ? loadTree(panel.language, direction, tree) : null;
    render(panel);
    if (!pending) return;
    await pending;
    if (panelIsVisible(panel) && panel.direction === direction) render(panel);
}

function panelIsVisible(panel: Panel) {
    return panels.get(panel.windowId) === panel && editor.activeWindow() === panel.windowId;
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
    const tree = currentTree(panel);
    const controls = [closeLabel, directionLabel("incoming", panel.direction), directionLabel("outgoing", panel.direction)].join(controlsGap);
    if (panel.picker) {
        const lines = [controls, `[Back] Call sites for ${tree.selected?.item.name}`];
        for (const [index, site] of panel.picker.sites.entries()) {
            const file = editor.pathBasename(editor.fileUriToPath(site.uri));
            lines.push(`${index === panel.picker.selected ? "*" : " "} ${file}:${site.position.line + 1}:${site.position.character + 1}`);
        }
        editor.setVirtualBufferContent(panel.bufferId, [{ text: lines.join("\n") + "\n" }]);
        editor.scrollBufferToLine(panel.bufferId, panel.picker.selected + 2);
        return;
    }
    const rows = visibleBranches(tree.root);
    const direction = panel.direction === "incoming" ? "Incoming" : "Outgoing";
    const lines = [controls, `${direction} calls for ${tree.root.item.name}`];
    for (const branch of rows) {
        const selected = branch === tree.selected ? "*" : " ";
        const arrow = branch.recursive || branch.children?.length === 0
            ? " " : branch.expanded ? branch.children ? "v" : "~" : ">";
        const file = editor.pathBasename(editor.fileUriToPath(branch.item.uri));
        const label = file ? `${branch.item.name} (${file})` : branch.item.name;
        const count = branch.sites.length > 1 ? ` (${branch.sites.length} sites)` : "";
        lines.push(`${selected} ${"  ".repeat(branch.depth)}${arrow} ${label}${count}${branch.recursive ? " [recursive]" : ""}`);
    }
    if (tree.state === "unsupported") lines.push(`${direction} calls are not supported by the language server.`);
    else if (tree.state === "failed") lines.push(`Could not load ${panel.direction} calls: ${tree.error}`);
    else if (tree.state === "loading") lines.push(`Loading ${panel.direction} calls…`);
    else if (rows.length === 0) lines.push(`No ${panel.direction} calls.`);
    editor.setVirtualBufferContent(panel.bufferId, [{ text: lines.join("\n") + "\n" }]);
    const selectedRow = tree.selected ? rows.indexOf(tree.selected) + 2 : 0;
    editor.scrollBufferToLine(panel.bufferId, selectedRow);
}

const pendingBranches = new WeakSet<Branch>();

async function expand(panel: Panel, branch: Branch) {
    if (branch.recursive || branch.expanded || branch.children?.length === 0) return;
    const direction = panel.direction;
    branch.expanded = true;
    render(panel);
    if (branch.children || pendingBranches.has(branch)) return;

    pendingBranches.add(branch);
    try {
        branch.children = await related(panel.language, branch, direction);
        if (branch.children.length === 0) branch.expanded = false;
    } catch (error) {
        branch.expanded = false;
        if (activePanel() === panel && panel.direction === direction) editor.setStatus(`Call Hierarchy: ${String(error)}`);
    } finally {
        pendingBranches.delete(branch);
        if (panelIsVisible(panel) && panel.direction === direction) render(panel);
    }
}

function activePanel() {
    const panel = panels.get(editor.activeWindow());
    return panel?.bufferId === editor.getActiveBufferId() ? panel : undefined;
}

const pendingJumps = new WeakMap<Panel, symbol>();

async function jump(panel: Panel, site: CallSite) {
    const token = Symbol();
    pendingJumps.set(panel, token);
    const current = () => pendingJumps.get(panel) === token && activePanel() === panel;
    try {
        const path = editor.fileUriToPath(site.uri);
        const buffer = path ? editor.findBufferByPath(path) : 0;
        const text = path ? buffer ? await editor.getBufferText(buffer) : editor.readFile(path) : null;
        if (!current()) return;
        const sourceSplit = editor.listSplits().find(split => split.splitId === panel.sourceSplitId);
        let lineStart = 0;
        for (let line = 0; text && line < site.position.line; line++) {
            lineStart = text.indexOf("\n", lineStart) + 1;
            if (lineStart === 0) break;
        }
        if (text === null || !sourceSplit || (site.position.line > 0 && lineStart === 0)) {
            editor.setStatus("Call Hierarchy: the call site is unavailable.");
            return;
        }

        // Fresh takes UTF-8 byte offsets. LSP uses UTF-16 code units.
        const location = lineStart + site.position.character;
        const column = editor.utf8ByteLength(text.slice(lineStart, location)) + 1;
        panel.picker = null;
        render(panel);
        editor.openFileInSplit(sourceSplit.splitId, path, site.position.line + 1, column);
    } catch (error) {
        if (current()) editor.setStatus(`Call Hierarchy: ${String(error)}`);
    }
}

async function openSelection(panel: Panel) {
    if (panel.picker) {
        await jump(panel, panel.picker.sites[panel.picker.selected]);
        return;
    }
    const sites = currentTree(panel).selected?.sites;
    if (!sites?.length) return;
    if (sites.length === 1) {
        await jump(panel, sites[0]);
    } else {
        panel.picker = { sites, selected: 0 };
        render(panel);
    }
}

function select(offset: number) {
    const panel = activePanel();
    if (!panel) return;
    pendingJumps.delete(panel);
    if (panel.picker) {
        panel.picker.selected = Math.max(0, Math.min(panel.picker.sites.length - 1, panel.picker.selected + offset));
        render(panel);
        return;
    }
    const tree = currentTree(panel);
    const rows = visibleBranches(tree.root);
    const index = tree.selected ? rows.indexOf(tree.selected) + offset : offset > 0 ? 0 : rows.length - 1;
    tree.selected = rows[Math.max(0, Math.min(rows.length - 1, index))] ?? null;
    render(panel);
}

function collapse(panel: Panel, branch: Branch) {
    branch.expanded = false;
    currentTree(panel).selected = branch;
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
registerHandler("call_hierarchy_open_location", async () => {
    const panel = activePanel();
    if (panel) await openSelection(panel);
});
registerHandler("call_hierarchy_expand", async () => {
    const panel = activePanel();
    if (!panel || panel.picker) return;
    const branch = currentTree(panel).selected;
    if (!branch) return;
    pendingJumps.delete(panel);
    await expand(panel, branch);
});
registerHandler("call_hierarchy_collapse", () => {
    const panel = activePanel();
    if (!panel) return;
    const tree = currentTree(panel);
    const branch = tree.selected;
    if (!branch) return;
    pendingJumps.delete(panel);
    if (panel.picker) {
        panel.picker = null;
        render(panel);
        return;
    }
    if (branch.expanded) {
        collapse(panel, branch);
    } else if (branch.parent && branch.parent !== tree.root) {
        tree.selected = branch.parent;
        render(panel);
    }
});
registerHandler("call_hierarchy_switch_direction", async () => {
    const panel = activePanel();
    if (panel) await switchDirection(panel, panel.direction === "incoming" ? "outgoing" : "incoming");
});
editor.defineMode(mode, [
    ["Tab", "call_hierarchy_switch_direction"],
    ["Escape", "call_hierarchy_close"], ["Enter", "call_hierarchy_open_location"],
    ["Up", "call_hierarchy_up"], ["Down", "call_hierarchy_down"],
    ["Right", "call_hierarchy_expand"], ["Left", "call_hierarchy_collapse"],
], true);

registerHandler("call_hierarchy_click", async (event: MouseClickHookArgs) => {
    const panel = panels.get(editor.activeWindow());
    if (!panel || event.buffer_id !== panel.bufferId || event.button !== "left" ||
        event.buffer_row === null || event.buffer_col === null) return;
    pendingJumps.delete(panel);
    if (event.buffer_row === 0) {
        const column = event.buffer_col;
        const incomingStart = closeLabel.length + controlsGap.length;
        const incomingEnd = incomingStart + directionLabel("incoming", panel.direction).length;
        const outgoingStart = incomingEnd + controlsGap.length;
        const outgoingEnd = outgoingStart + directionLabel("outgoing", panel.direction).length;
        if (column < closeLabel.length) closePanel(panel.bufferId);
        else if (column >= incomingStart && column < incomingEnd) await switchDirection(panel, "incoming");
        else if (column >= outgoingStart && column < outgoingEnd) await switchDirection(panel, "outgoing");
        return;
    }
    if (panel.picker) {
        if (event.buffer_row === 1 && event.buffer_col < 6) {
            panel.picker = null;
            render(panel);
        } else {
            const site = panel.picker.sites[event.buffer_row - 2];
            if (site) await jump(panel, site);
        }
        return;
    }
    const branch = visibleBranches(currentTree(panel).root)[event.buffer_row - 2];
    if (!branch) return;
    currentTree(panel).selected = branch;
    render(panel);
    const arrowColumn = 2 + branch.depth * 2;
    if (event.buffer_col === arrowColumn) {
        if (branch.expanded) collapse(panel, branch);
        else await expand(panel, branch);
    } else {
        const nameColumn = arrowColumn + 2;
        if (event.buffer_col >= nameColumn && event.buffer_col < nameColumn + editor.utf8ByteLength(branch.item.name)) {
            await openSelection(panel);
        }
    }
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

registerHandler("call_hierarchy_window_changed", (event: { active_id: number }) => {
    const panel = panels.get(event.active_id);
    if (panel && panelIsVisible(panel)) render(panel);
});
editor.on("active_window_changed", "call_hierarchy_window_changed");

registerHandler("call_hierarchy_show", async () => {
    const windowId = editor.activeWindow();
    const request = Symbol();
    requests.set(windowId, request);
    const bufferId = editor.getActiveBufferId();
    const sourceSplitId = editor.getActiveSplitId();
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

        const trees = { incoming: makeTree(root), outgoing: makeTree(root) };
        await loadTree(buffer.language, "incoming", trees.incoming);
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
                windowId, sourceSplitId, language: buffer.language, direction: "incoming", trees, picker: null,
            };
        }
        panel = { ...panel, sourceSplitId, language: buffer.language, direction: "incoming", trees, picker: null };
        panels.set(windowId, panel);
        editor.setSplitBuffer(panel.splitId, panel.bufferId);
        render(panel);
        editor.focusSplit(panel.splitId);
    } catch (error) {
        if (isSourceCurrent()) editor.setStatus(`Call Hierarchy: ${String(error)}`);
    }
});
editor.registerCommand("Show Call Hierarchy", "Show callers and callees of the function at the cursor", "call_hierarchy_show", null);
editor.addMenuItem({
    menu: "Go",
    label: "Show Call Hierarchy",
    action: "call_hierarchy_show",
    after: "command_palette",
});
