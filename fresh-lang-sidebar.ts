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
type SourceLocation = { uri: string; position: CallPosition };
type SitePicker = { sites: SourceLocation[]; selected: number };

type Branch = {
    item: CallHierarchyItem;
    sites: SourceLocation[];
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

type OutlineSymbol = {
    name: string;
    selectionRange: CallRange;
    children?: OutlineSymbol[];
};

type FlatOutlineSymbol = {
    name: string;
    location: { uri: string; range: CallRange };
};

type OutlineRow = {
    key: string;
    name: string;
    site: SourceLocation;
    depth: number;
    hasChildren: boolean;
};

type Outline = {
    windowId: number;
    bufferId: number;
    treeKey: string;
    path: string | null;
    rows: OutlineRow[];
    expanded: Set<string>;
    selected: number;
    status: string;
};

type SidebarView = "calls" | "outline";
const sidebarViews = new Map<number, SidebarView>();
const outlines = new Map<number, Outline>();

function showSidebar(windowId: number, view: SidebarView, children: WidgetSpec[]) {
    const previous = sidebarViews.get(windowId);
    if (previous && previous !== view) {
        const owner = previous === "calls" ? panels.get(windowId) : outlines.get(windowId);
        if (owner) pendingJumps.delete(owner);
    }

    const tab = (tabView: SidebarView, label: string): WidgetSpec => ({
        ...button(`view-${tabView}`, markSelection(label, view === tabView)),
        // Keep Fresh's native focus cycle on the direction controls and tree.
        // The command palette provides keyboard access to both views.
        focusable: false,
        intent: view === tabView ? "primary" : "normal",
    });
    const tabs: WidgetSpec = {
        kind: "row", wrap: true, justifyEnd: false,
        children: [tab("calls", "Call Hierarchy"), tab("outline", "Outline")],
    };
    const spec: WidgetSpec = { kind: "col", children: [tabs, ...children] };
    sidebarViews.set(windowId, view);
    if (previous) editor.updateFloatingWidget(windowId, spec);
    else editor.mountSidebarSection(windowId, spec, "Language Sidebar", 14, { scope: { window: windowId } });
}

function markSelection(label: string, selected: boolean) {
    return `${selected ? "▌" : " "} ${label}`;
}

function makeBranch(item: CallHierarchyItem, parent: Branch | null, sites: SourceLocation[] = []): Branch {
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
    return panels.get(panel.windowId) === panel && sidebarViews.get(panel.windowId) === "calls" &&
        editor.activeWindow() === panel.windowId;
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

function button(key: string, label: string): Extract<WidgetSpec, { kind: "button" }> {
    return { kind: "button", key, label, focused: false, intent: "normal", disabled: false,
        focusable: true, bare: false, fullWidth: false };
}

function treeWidgetKey(panel: Panel) {
    const selected = currentTree(panel).selected;
    return panel.picker && selected ? `sites-${branchKey(selected)}` : `calls-${panel.direction}`;
}

function render(panel: Panel, update: "structure" | "selection" = "structure") {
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
    const nodes = picker
        ? picker.sites.map((site, index) => ({ text: { text: markSelection(`${editor.pathBasename(editor.fileUriToPath(site.uri))}:${site.position.line + 1}:${site.position.character + 1}`, index === selected) }, depth: 0, hasChildren: false }))
        : rows.map((branch, index) => {
            const file = editor.pathBasename(editor.fileUriToPath(branch.item.uri));
            const suffix = branch.recursive ? " [recursive]" : "";
            const count = branch.sites.length > 1 ? ` (${branch.sites.length} sites)` : "";
            return {
                text: { text: markSelection(`${branch.item.name}${count}${suffix}${file ? ` (${file})` : ""}`, index === selected) },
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

    showSidebar(panel.windowId, "calls", children);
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
        if (panelIsVisible(panel) && panel.direction === direction) editor.setStatus(`Call Hierarchy: ${String(error)}`);
    } finally {
        pendingBranches.delete(branch);
        if (panelIsVisible(panel) && panel.direction === direction) render(panel);
    }
}

const pendingJumps = new WeakMap<Panel | Outline, symbol>();

async function jumpToSite(
    owner: Panel | Outline,
    splitId: number,
    site: SourceLocation,
    isVisible: () => boolean,
    messages: { view: string; unavailable: string },
    beforeJump?: () => void,
) {
    const token = Symbol();
    pendingJumps.set(owner, token);
    const current = () => pendingJumps.get(owner) === token && isVisible();
    try {
        const path = editor.fileUriToPath(site.uri);
        const buffer = path ? editor.findBufferByPath(path) : 0;
        const text = path ? buffer ? await editor.getBufferText(buffer) : editor.readFile(path) : null;
        if (!current()) return;
        const sourceSplit = editor.listSplits().find(split => split.splitId === splitId);
        let lineStart = 0;
        for (let line = 0; text && line < site.position.line; line++) {
            lineStart = text.indexOf("\n", lineStart) + 1;
            if (lineStart === 0) break;
        }
        if (text === null || !sourceSplit || (site.position.line > 0 && lineStart === 0)) {
            editor.setStatus(messages.unavailable);
            return;
        }

        // Fresh takes UTF-8 byte offsets. LSP uses UTF-16 code units.
        const location = lineStart + site.position.character;
        const column = editor.utf8ByteLength(text.slice(lineStart, location)) + 1;
        beforeJump?.();
        editor.floatingPanelControl(owner.windowId, "blur", 0);
        editor.openFileInSplit(sourceSplit.splitId, path, site.position.line + 1, column);
    } catch (error) {
        if (current()) editor.setStatus(`${messages.view}: ${String(error)}`);
    }
}

function jump(panel: Panel, site: SourceLocation) {
    return jumpToSite(panel, panel.sourceSplitId, site, () => panelIsVisible(panel), {
        view: "Call Hierarchy", unavailable: "Call Hierarchy: the call site is unavailable.",
    }, () => {
        panel.picker = null;
        render(panel);
    });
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
    const outline = outlines.get(active_id);
    if (outline && outlineIsVisible(outline) && outline.bufferId === editor.getActiveBufferId()) renderOutline(outline);
});

function forgetSidebar(windowId: number) {
    requests.delete(windowId);
    panels.delete(windowId);
    outlines.delete(windowId);
    sidebarViews.delete(windowId);
}

editor.on("window_closed", ({ id }) => forgetSidebar(id));

editor.on("widget_event", async event => {
    const windowId = event.panel_id;
    if (!sidebarViews.has(windowId)) return;
    if (event.event_type === "cancel") {
        forgetSidebar(windowId);
        return;
    }
    if (windowId === editor.activeWindow() && event.event_type === "activate") {
        if (event.widget_key === "view-calls") {
            focusCallHierarchy(windowId);
            return;
        }
        if (event.widget_key === "view-outline") {
            requests.delete(windowId);
            if (sidebarViews.get(windowId) !== "outline") await showOutline(windowId);
            return;
        }
    }
    if (sidebarViews.get(windowId) === "outline") {
        await handleOutlineEvent(windowId, event);
        return;
    }
    const panel = panels.get(windowId);
    if (!panel) return;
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

        const panel: Panel = { windowId, sourceSplitId, language: buffer.language, direction: "incoming", trees, picker: null };
        panels.set(windowId, panel);
        render(panel);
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

function focusCallHierarchy(windowId: number) {
    requests.delete(windowId);
    const panel = panels.get(windowId);
    if (panel) render(panel);
    else showSidebar(windowId, "calls", [{
        kind: "label", text: "Run Show Call Hierarchy on a function to see its calls.",
        labelWidth: 0, wrap: true, elide: "none",
    }]);

    editor.floatingPanelControl(windowId, "focus", 0);
    if (panel && (panel.picker || currentTree(panel).root.children?.length)) {
        editor.widgetMutate(windowId, { kind: "setFocusKey", widgetKey: treeWidgetKey(panel) });
    }
}

registerHandler("call_hierarchy_focus", () => focusCallHierarchy(editor.activeWindow()));
editor.registerCommand("Focus Call Hierarchy", "Return to the existing call hierarchy", "call_hierarchy_focus", null);
editor.addMenuItem({ menu: "Go", label: "Focus Call Hierarchy", action: "call_hierarchy_focus", after: "call_hierarchy_show" });


function comparePositions(a: CallPosition, b: CallPosition) {
    return a.line - b.line || a.character - b.character;
}

function outlineRows(symbols: (OutlineSymbol | FlatOutlineSymbol)[], uri: string): OutlineRow[] {
    const rows: OutlineRow[] = [];
    const flatParents: FlatOutlineSymbol[] = [];

    function addSymbol(symbol: OutlineSymbol, depth: number) {
        rows.push({
            key: String(rows.length), name: symbol.name, site: { uri, position: symbol.selectionRange.start },
            depth, hasChildren: !!symbol.children?.length,
        });
        symbol.children?.forEach(child => addSymbol(child, depth + 1));
    }

    for (const symbol of symbols) {
        if (!("location" in symbol)) {
            addSymbol(symbol, 0);
            continue;
        }

        // Fresh 0.5.10 does not advertise hierarchical symbols. Clangd's
        // flat response is in depth-first order and includes whole ranges.
        const { start, end } = symbol.location.range;
        while (flatParents.length) {
            const parent = flatParents[flatParents.length - 1].location;
            const startOrder = comparePositions(parent.range.start, start);
            const endOrder = comparePositions(end, parent.range.end);
            if (parent.uri === symbol.location.uri && startOrder <= 0 && endOrder <= 0 && (startOrder < 0 || endOrder < 0)) break;
            flatParents.pop();
        }
        rows.push({
            key: String(rows.length), name: symbol.name, site: { uri: symbol.location.uri, position: start },
            depth: flatParents.length, hasChildren: false,
        });
        flatParents.push(symbol);
    }

    for (let index = 0; index + 1 < rows.length; index++) {
        if (rows[index + 1].depth > rows[index].depth) rows[index].hasChildren = true;
    }
    return rows;
}

function outlineIsVisible(outline: Outline) {
    return outlines.get(outline.windowId) === outline && sidebarViews.get(outline.windowId) === "outline" &&
        editor.activeWindow() === outline.windowId;
}

let nextOutlineTree = 0;

function renderOutline(outline: Outline, update: "structure" | "selection" = "structure") {
    const children: WidgetSpec[] = [];
    if (outline.path) children.push({
        kind: "label", text: `Outline for ${editor.pathBasename(outline.path)}`, labelWidth: 0, wrap: false, elide: "tail",
    });
    if (outline.rows.length) {
        children.push({
            kind: "tree", key: outline.treeKey,
            nodes: outline.rows.map((row, index) => ({
                text: { text: markSelection(row.name, index === outline.selected) },
                depth: row.depth, hasChildren: row.hasChildren,
            })),
            itemKeys: outline.rows.map(row => row.key), expandedKeys: [...outline.expanded], selectedIndex: outline.selected,
            visibleRows: 12, checkable: false, itemHeight: 1, cardBorders: true, toggleOnClick: false, indentCols: 1,
        });
    } else {
        children.push({ kind: "label", text: outline.status, labelWidth: 0, wrap: true, elide: "none" });
    }
    showSidebar(outline.windowId, "outline", children);
    if (outline.rows.length && update === "structure") {
        editor.widgetMutate(outline.windowId, { kind: "setExpandedKeys", widgetKey: outline.treeKey, keys: [...outline.expanded] });
        editor.widgetMutate(outline.windowId, { kind: "setSelectedIndex", widgetKey: outline.treeKey, index: outline.selected });
    }
}

async function loadOutline(windowId: number, bufferId: number, focus: boolean) {
    const buffer = editor.getBufferInfo(bufferId);
    const path = buffer?.path ?? null;
    const uri = path && editor.pathToFileUri(path);
    const existing = outlines.get(windowId);
    if (!focus && existing?.bufferId === bufferId && existing.path === path) return;
    const supported = buffer?.language === "c" || buffer?.language === "cpp";
    const outline: Outline = {
        windowId, bufferId, path, treeKey: `outline-symbols-${++nextOutlineTree}`, rows: [], expanded: new Set(), selected: -1,
        status: supported && uri ? "Loading document symbols…" : "Open a C or C++ source file to see its Outline.",
    };
    outlines.set(windowId, outline);
    renderOutline(outline);
    if (focus) editor.floatingPanelControl(windowId, "focus", 0);
    if (!supported || !uri) return;

    try {
        const symbols = await editor.sendLspRequest(buffer.language, "textDocument/documentSymbol", {
            textDocument: { uri },
        }) as (OutlineSymbol | FlatOutlineSymbol)[] | null;
        if (outlines.get(windowId) !== outline) return;
        outline.rows = outlineRows(symbols ?? [], uri);
        outline.selected = outline.rows.length ? 0 : -1;
        outline.status = "No document symbols.";
    } catch (error) {
        if (outlines.get(windowId) !== outline) return;
        outline.status = `Could not load document symbols: ${String(error)}`;
    }

    if (!outlineIsVisible(outline)) return;
    renderOutline(outline);
    if (outline.rows.length) editor.widgetMutate(windowId, { kind: "setFocusKey", widgetKey: outline.treeKey });
}

async function handleOutlineEvent(windowId: number, event: HookEventMap["widget_event"]) {
    const outline = outlines.get(windowId);
    if (!outline) return;
    if (event.event_type === "blur") pendingJumps.delete(outline);
    if (!outlineIsVisible(outline) || event.widget_key !== outline.treeKey) return;

    const index = outline.rows.findIndex(row => row.key === event.payload.key);
    if (index < 0) return;
    const row = outline.rows[index];
    if (event.event_type === "expand") {
        pendingJumps.delete(outline);
        if (event.payload.expanded === true) outline.expanded.add(row.key);
        else {
            outline.expanded.delete(row.key);
            for (let child = index + 1; outline.rows[child]?.depth > row.depth; child++) {
                if (child === outline.selected) outline.selected = index;
            }
        }
        renderOutline(outline);
    } else if (event.event_type === "select" || event.event_type === "activate") {
        pendingJumps.delete(outline);
        outline.selected = index;
        renderOutline(outline, "selection");
        if (event.event_type === "activate" || event.payload.via === "click") {
            await jumpToSite(outline, editor.getActiveSplitId(), row.site, () => outlineIsVisible(outline), {
                view: "Outline", unavailable: "Outline: the declaration is unavailable.",
            });
        }
    }
}

editor.on("active_buffer_changed", ({ window_id, buffer_id }) => {
    if (sidebarViews.get(window_id) === "outline") return loadOutline(window_id, buffer_id, false);
});

function showOutline(windowId: number) {
    requests.delete(windowId);
    return loadOutline(windowId, editor.getActiveBufferId(), true);
}

registerHandler("outline_show", () => showOutline(editor.activeWindow()));
editor.registerCommand("Show Outline", "Show the current source file’s document symbols", "outline_show", null);
editor.addMenuItem({ menu: "Go", label: "Show Outline", action: "outline_show", after: "call_hierarchy_focus" });
