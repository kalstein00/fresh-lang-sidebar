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
        tree.selected = tree.root.children[0] ?? null;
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

async function switchDirection(panel: Panel, direction: Direction) {
    if (panel.direction === direction && currentTree(panel).state !== "failed") return;
    pendingJumps.delete(panel);
    panel.direction = direction;
    panel.picker = null;

    const tree = currentTree(panel);
    const pending = tree.state === "idle" || tree.state === "failed"
        ? loadTree(panel.language, direction, tree) : null;
    render(panel);
    if (pending) await pending;
    if (!panelIsVisible(panel) || panel.direction !== direction) return;
    if (pending) render(panel);
    if (tree.root.children?.length) {
        editor.widgetMutate(panel.windowId, { kind: "setFocusKey", widgetKey: `calls-${direction}` });
    }
}

function panelIsVisible(panel: Panel) {
    return panels.get(panel.windowId) === panel && editor.activeWindow() === panel.windowId;
}

function branches(root: Branch): Branch[] {
    const rows: Branch[] = [];
    function visit(branch: Branch) {
        rows.push(branch);
        branch.children?.forEach(visit);
    }
    root.children?.forEach(visit);
    return rows;
}

const branchKeys = new WeakMap<Branch, string>();
let nextBranchKey = 0;
function branchKey(branch: Branch) {
    let key = branchKeys.get(branch);
    if (!key) {
        key = String(++nextBranchKey);
        branchKeys.set(branch, key);
    }
    return key;
}

function button(key: string, label: string): WidgetSpec {
    return { kind: "button", key, label, focused: false, intent: "normal", disabled: false,
        focusable: true, bare: false, fullWidth: false };
}

function treeWidgetKey(panel: Panel) {
    const selected = currentTree(panel).selected;
    return panel.picker && selected ? `sites-${branchKey(selected)}` : `calls-${panel.direction}`;
}

function render(panel: Panel, update: "mount" | "structure" | "selection" = "structure") {
    const tree = currentTree(panel);
    const rows = branches(tree.root);
    const picker = panel.picker;
    const direction = panel.direction === "incoming" ? "Incoming" : "Outgoing";
    const caption = picker ? `Call sites for ${tree.selected?.item.name}` : `${direction} calls for ${tree.root.item.name}`;
    const children: WidgetSpec[] = [
        { kind: "row", wrap: true, justifyEnd: false, children: [button("incoming", "Callers"), button("outgoing", "Callees")] },
        { kind: "label", text: caption, labelWidth: 0, wrap: false, elide: "tail" },
    ];
    const treeKey = treeWidgetKey(panel);
    const expanded = picker ? [] : rows.filter(branch => branch.expanded).map(branchKey);
    const selected = picker ? picker.selected : tree.selected ? rows.indexOf(tree.selected) : -1;
    if (picker) children.push(button("back", "Back"));
    const markSelection = (label: string, index: number) => `${index === selected ? "▌" : " "} ${label}`;
    const nodes = picker
        ? picker.sites.map((site, index) => ({ text: { text: markSelection(`${editor.pathBasename(editor.fileUriToPath(site.uri))}:${site.position.line + 1}:${site.position.character + 1}`, index) }, depth: 0, hasChildren: false }))
        : rows.map((branch, index) => {
            const file = editor.pathBasename(editor.fileUriToPath(branch.item.uri));
            const suffix = branch.recursive ? " [recursive]" : "";
            const count = branch.sites.length > 1 ? ` (${branch.sites.length} sites)` : "";
            return {
                text: { text: markSelection(`${branch.item.name}${count}${suffix}${file ? ` (${file})` : ""}`, index) },
                depth: branch.depth,
                hasChildren: !branch.recursive && branch.children?.length !== 0,
            };
        });
    if (nodes.length > 0) {
        children.push({
            kind: "tree", key: treeKey, nodes, itemKeys: picker ? nodes.map((_, index) => String(index)) : rows.map(branchKey),
            visibleRows: picker ? 10 : 11, selectedIndex: selected, expandedKeys: expanded, checkable: false, itemHeight: 1,
            // Single-line nodes in this renderer remain clickable when selected on Fresh 0.5.10.
            cardBorders: true, toggleOnClick: false, indentCols: 1,
        });
    } else {
        const status = tree.state === "unsupported" ? `${direction} calls are not supported.`
            : tree.state === "failed" ? `Could not load ${panel.direction} calls: ${tree.error}`
            : tree.state === "loading" ? `Loading ${panel.direction} calls…`
            : `No ${panel.direction} calls.`;
        children.push({ kind: "label", text: status, labelWidth: 0, wrap: true, elide: "none" });
    }

    const spec: WidgetSpec = { kind: "col", children };
    if (update === "mount") {
        editor.mountSidebarSection(panel.windowId, spec, "Language Sidebar", 14, { scope: { window: panel.windowId } });
    } else {
        editor.updateFloatingWidget(panel.windowId, spec);
    }
    if (nodes.length > 0 && update !== "selection") {
        editor.widgetMutate(panel.windowId, { kind: "setExpandedKeys", widgetKey: treeKey, keys: expanded });
        editor.widgetMutate(panel.windowId, { kind: "setSelectedIndex", widgetKey: treeKey, index: selected });
    }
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
    return panels.get(editor.activeWindow());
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
        editor.floatingPanelControl(panel.windowId, "blur", 0);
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
        editor.widgetMutate(panel.windowId, { kind: "setFocusKey", widgetKey: treeWidgetKey(panel) });
    }
}

const panels = new Map<number, Panel>();
const requests = new Map<number, symbol>();

editor.on("active_window_changed", ({ active_id }) => {
    const panel = panels.get(active_id);
    if (panel && panelIsVisible(panel)) render(panel);
});

editor.on("widget_event", async event => {
    const panel = panels.get(event.panel_id);
    if (!panel) return;
    if (event.event_type === "cancel") {
        requests.delete(panel.windowId);
        panels.delete(panel.windowId);
        return;
    }
    if (event.event_type === "blur") pendingJumps.delete(panel);
    if (event.event_type === "focus" && event.focus_key === `calls-${panel.direction}`) {
        const tree = currentTree(panel);
        if (tree.selected) editor.widgetMutate(panel.windowId, {
            kind: "setSelectedIndex", widgetKey: event.focus_key, index: branches(tree.root).indexOf(tree.selected),
        });
    }
    if (!panelIsVisible(panel)) return;

    const key = event.widget_key;
    if (event.event_type === "activate" && (key === "incoming" || key === "outgoing")) {
        await switchDirection(panel, key);
        return;
    }
    if (event.event_type === "activate" && key === "back") {
        pendingJumps.delete(panel);
        panel.picker = null;
        render(panel);
        editor.widgetMutate(panel.windowId, { kind: "setFocusKey", widgetKey: `calls-${panel.direction}` });
        return;
    }
    if (key !== treeWidgetKey(panel)) return;

    const { index, via, expanded, key: itemKey } = event.payload;
    const tree = currentTree(panel);
    const rows = branches(tree.root);
    if (event.event_type === "expand" && !panel.picker) {
        pendingJumps.delete(panel);
        const branch = rows.find(branch => branchKey(branch) === itemKey);
        if (!branch) return;
        if (expanded === true) await expand(panel, branch);
        else {
            branch.expanded = false;
            if (tree.selected && tree.selected !== branch) {
                for (let node = tree.selected.parent; node; node = node.parent) {
                    if (node !== branch) continue;
                    tree.selected = branch;
                    break;
                }
            }
            render(panel);
        }
        return;
    }

    if (typeof index !== "number" || (event.event_type !== "select" && event.event_type !== "activate")) return;
    pendingJumps.delete(panel);
    if (panel.picker) {
        if (!panel.picker.sites[index]) return;
        panel.picker.selected = index;
    } else {
        const branch = rows.find(branch => branchKey(branch) === itemKey);
        if (!branch) return;
        tree.selected = branch;
    }
    render(panel, "selection");
    if (event.event_type === "activate" || via === "click") await openSelection(panel);
});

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

        const mounted = panels.has(windowId);
        const panel: Panel = { windowId, sourceSplitId, language: buffer.language, direction: "incoming", trees, picker: null };
        panels.set(windowId, panel);
        render(panel, mounted ? "structure" : "mount");
        editor.floatingPanelControl(windowId, "focus", 0);
        editor.widgetMutate(windowId, { kind: "setFocusKey", widgetKey: "calls-incoming" });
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
