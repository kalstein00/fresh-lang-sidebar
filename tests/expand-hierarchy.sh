#!/usr/bin/env bash
set -euo pipefail

session=${AGENT_BROWSER_SESSION:-fresh-tickets}
browser() { agent-browser --session "$session" "$@"; }
expect_text() { browser wait --text "$1" --timeout 5000 >/dev/null; }
expect_row() {
    # These are the rows Fresh's web client paints onto the editor canvas.
    browser wait --fn "Array.from(panes.values()).some(({view}) => view.data?.rows?.some(row => rowText(row, view.data.gutter || 0).trim() === '$1'))" --timeout 5000 >/dev/null
}
key() { browser press "$1" >/dev/null; }
click_row() {
    local position x y
    position=$(browser eval "(() => { const r = document.querySelectorAll('canvas.lines')[1].getBoundingClientRect(); return [r.x + $2, r.y + ($1 + 0.5) * 20.77].join(' '); })()")
    read -r x y <<< "${position//\"/}"
    browser mouse move "$x" "$y" >/dev/null
    browser mouse down >/dev/null
    browser mouse up >/dev/null
}

# Start Fresh on graph.c:2:6 with clangd and the plugin loaded.
browser open "${1:?Fresh web URL required}"
browser set viewport 1280 840 >/dev/null
expect_text 'graph.c'
key Control+p
browser wait --fn '!!document.querySelector(".ask-input")' --timeout 5000 >/dev/null
browser keyboard type 'Show Call Hierarchy' >/dev/null
browser wait --fn 'document.querySelector(".ask-row.selected .ask-text")?.textContent === "Show Call Hierarchy"' --timeout 5000 >/dev/null
key Enter
expect_text '*Call Hierarchy*'
key ArrowDown
expect_row '* > b (graph.c)'
key ArrowRight
expect_row '* v b (graph.c)'
key ArrowDown
expect_row '*     a (graph.c) [recursive]'
if [[ -n ${HIERARCHY_ARTIFACT_DIR:-} ]]; then
    browser screenshot "$HIERARCHY_ARTIFACT_DIR/3-recursive.png"
fi
key ArrowRight
key ArrowDown
expect_row '* > c (graph.c)'
key ArrowUp
expect_row '*     a (graph.c) [recursive]'
key ArrowUp
expect_row '* v b (graph.c)'
key ArrowLeft
expect_row '* > b (graph.c)'
key ArrowRight
expect_row '* v b (graph.c)'
key ArrowDown
expect_row '*     a (graph.c) [recursive]'
key ArrowUp
expect_row '* v b (graph.c)'
key ArrowLeft
expect_row '* > b (graph.c)'
key ArrowDown
expect_row '* > c (graph.c)'

# Expand c and its child b via the arrow cells; this b is independent.
click_row 3 25
expect_row "* v c (graph.c)"
click_row 4 44
expect_row "*   v b (graph.c)"
key ArrowDown
expect_row '*       a (graph.c) [recursive]'
if [[ -n ${HIERARCHY_ARTIFACT_DIR:-} ]]; then
    browser screenshot "$HIERARCHY_ARTIFACT_DIR/3-other-branch.png"
fi
click_row 4 44
expect_row "*   > b (graph.c)"
click_row 3 25
expect_row "* > c (graph.c)"
# Back to the source without changing its cursor.
key Escape
expect_text 'Ln 2, Col 6'
