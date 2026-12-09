declare const editor: EditorAPI;

type CallHierarchyItem = {
    name: string;
    uri: string;
    [key: string]: unknown;
};

type IncomingCall = { from: CallHierarchyItem };

type Panel = { bufferId: number; splitId: number };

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
editor.defineMode(mode, [["Escape", "call_hierarchy_close"]], true);

registerHandler("call_hierarchy_click", (event: MouseClickHookArgs) => {
    if (event.button === "left" && event.buffer_id !== null &&
        event.buffer_row === 0 && event.buffer_col !== null && event.buffer_col < 7) {
        closePanel(event.buffer_id);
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

        const calls = await editor.sendLspRequest(buffer.language, "callHierarchy/incomingCalls", {
            item: root,
        }) as IncomingCall[] | null;
        if (!isSourceCurrent()) return;
        const lines = ["[Close]", `Incoming calls for ${root.name}`];
        for (const { from } of calls ?? []) {
            const path = editor.fileUriToPath(from.uri);
            const name = editor.pathBasename(path);
            lines.push(name ? `${from.name} (${name})` : from.name);
        }
        if (!calls?.length) lines.push("No incoming calls.");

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
            panel = { bufferId: created.bufferId, splitId: created.splitId };
            panels.set(windowId, panel);
        }
        editor.setSplitBuffer(panel.splitId, panel.bufferId);
        editor.setVirtualBufferContent(panel.bufferId, [{ text: lines.join("\n") + "\n" }]);
        editor.focusSplit(panel.splitId);
    } catch (error) {
        if (isSourceCurrent()) editor.setStatus(`Call Hierarchy: ${String(error)}`);
    }
});
editor.registerCommand("Show Call Hierarchy", "Show callers of the function at the cursor", "call_hierarchy_show", null);
