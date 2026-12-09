#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/native-fresh.sh"

browser open "${1:?Fresh ttyd URL required}"
browser set viewport 1280 840 >/dev/null
row 'Ln 2, Col 6'
palette_query
key Enter
row 'Incoming calls for a'
row 'b (graph.c)'
key ArrowRight
row 'a [recursive] (graph.c)'
key ArrowDown
key ArrowRight
row 'a [recursive] (graph.c)'
if [[ -n ${HIERARCHY_ARTIFACT_DIR:-} ]]; then
    browser screenshot "$HIERARCHY_ARTIFACT_DIR/7-recursion.png"
fi
key ArrowUp
key ArrowLeft
row 'b (graph.c)'
key ArrowRight
row 'a [recursive] (graph.c)'
key ArrowLeft
wait_for "!$terminal_rows.some(r => r.textContent.includes('a [recursive] (graph.c)'))"
click_label '▶' 'c (graph.c)'
wait_for "$terminal_rows.filter(r => r.textContent.includes('b (graph.c)')).length === 2"
# Select and expand the nested b using the tree's keyboard controls.
key ArrowDown
key ArrowDown
key ArrowRight
row 'a [recursive] (graph.c)'
click_label '▼' 'c (graph.c)'
wait_for "$terminal_rows.filter(r => r.textContent.includes('b (graph.c)')).length === 1"
key Escape
row 'Ln 2, Col 6'
