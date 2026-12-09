#!/usr/bin/env bash
set -euo pipefail

session=${AGENT_BROWSER_SESSION:-fresh-tickets}
language=${2:-c}
browser() { agent-browser --session "$session" "$@"; }
expect_text() { browser wait --text "$1" --timeout 5000 >/dev/null; }
click() {
    browser mouse move "$1" "$2" >/dev/null
    browser mouse down >/dev/null
    browser mouse up >/dev/null
}
wait_source() {
    browser wait --fn "document.querySelector('#statusbar .sname')?.textContent === 'parse.$language' && document.querySelector('#statusbar [title=\"Go to line\"]')?.textContent.startsWith('Ln $1,')" --timeout 5000 >/dev/null
}
wait_panel() {
    browser wait --fn 'document.querySelector("#statusbar .sname")?.textContent === "*Call Hierarchy*"' --timeout 5000 >/dev/null
}
show_hierarchy() {
    browser press Control+p >/dev/null
    browser wait --fn '!!document.querySelector(".ask-input")' --timeout 5000 >/dev/null
    browser keyboard type 'Show Call Hierarchy' >/dev/null
    browser wait --fn 'document.querySelector(".ask-row.selected .ask-text")?.textContent === "Show Call Hierarchy"' --timeout 5000 >/dev/null
    browser press Enter >/dev/null
}
expect_panel_row() {
    local row=$1 expected=$2 position
    # Fresh draws buffer contents on a canvas and exposes the focused line
    # as text. At this viewport the three-row split has a 20.77px cell.
    position=$(browser eval "(() => { const r = document.querySelectorAll('canvas.lines')[1].getBoundingClientRect(); return [r.x + 16, r.y + ($row + 0.5) * 20.77].join(' '); })()")
    read -r x y <<< "${position//\"/}"
    click "$x" "$y"
    expect_text "$expected"
}
expect_closed() {
    browser wait --fn '!document.body.innerText.includes("*Call Hierarchy*")' --timeout 5000 >/dev/null
}

# Launch Fresh with main and parse open, clangd running, and the cursor
# inside the definition of parse. Use the default Fresh web skin and font.
browser open "${1:?Fresh web URL required}"
browser set viewport 1280 576 >/dev/null
expect_text "parse.$language"
click 455 186
wait_source 2
show_hierarchy
expect_text '*Call Hierarchy*'
expect_panel_row 1 'Incoming calls for parse'
expect_panel_row 2 "main (main.$language)"
if [[ -n ${HIERARCHY_ARTIFACT_DIR:-} ]]; then
    browser screenshot "$HIERARCHY_ARTIFACT_DIR/2-$language-callers.png"
fi

click 455 165 # tokenize on line 1
wait_source 1
show_hierarchy
wait_panel
expect_panel_row 2 "parse (parse.$language)"
browser wait --fn 'Array.from(document.querySelectorAll("[role=tab]")).filter(t => t.textContent.includes("*Call Hierarchy*")).length === 1' --timeout 5000 >/dev/null

click 405 227 # blank line
wait_source 4
show_hierarchy
expect_text 'Call Hierarchy: no function at the cursor.'
if [[ -n ${HIERARCHY_ARTIFACT_DIR:-} ]]; then
    browser screenshot "$HIERARCHY_ARTIFACT_DIR/2-$language-no-symbol.png"
fi
expect_panel_row 1 "Incoming calls for tokenize"
expect_panel_row 2 "parse (parse.$language)"

click 455 207 # orphan on line 3
wait_source 3
show_hierarchy
wait_panel
expect_panel_row 1 'Incoming calls for orphan'
expect_panel_row 2 'No incoming calls.'
browser press Escape >/dev/null
expect_closed

click 455 186 # parse on line 2
wait_source 2
show_hierarchy
wait_panel
expect_text '*Call Hierarchy*'
position=$(browser eval "(() => { const r = document.querySelectorAll('canvas.lines')[1].getBoundingClientRect(); return [r.x + 16, r.y + 10].join(' '); })()")
read -r x y <<< "${position//\"/}"
click "$x" "$y"
expect_closed
echo "$language: direct caller, reuse, invalid cursor, empty callers, Escape and click passed"
