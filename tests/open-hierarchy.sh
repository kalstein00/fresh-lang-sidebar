#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/native-fresh.sh"
language=${2:-c}
browser open "${1:?Fresh ttyd URL required}"
browser set viewport 1280 840 >/dev/null
row "Ln 2, Col 6"
palette_query
key Enter
row "main (main.$language)"
row 'File Explorer'
row 'Language Sidebar'
wait_for "!$terminal_rows.some(r => r.textContent.includes('*Call Hierarchy*'))"
key Escape
row 'Ln 2, Col 6'
row 'Language Sidebar'
click_label 'Callees'
row 'Outgoing calls for parse'
row "tokenize (parse.$language)"
click_label 'Callers'
row 'Incoming calls for parse'
row "main (main.$language)"
if [[ -n ${HIERARCHY_ARTIFACT_DIR:-} ]]; then
    browser screenshot "$HIERARCHY_ARTIFACT_DIR/7-$language-sidebar.png"
fi
# Reuse the section for another symbol, then reject a blank source line.
key Escape
click_label 'tokenize' '1 │ int tokenize'
open_hierarchy_menu
row 'Incoming calls for tokenize'
row "parse (parse.$language)"
wait_for "$terminal_rows.filter(r => r.textContent.includes('Language Sidebar')).length === 1"
key Escape
click_row '4 │' 65
open_hierarchy_menu
row 'Call Hierarchy: no function at the cursor.'
row 'Incoming calls for tokenize'
key Escape
click_label 'orphan' '3 │ int orphan'
open_hierarchy_menu
row 'Incoming calls for orphan'
row 'No incoming calls.'
click_label '×' 'Language Sidebar'
wait_for "!$terminal_rows.some(r => r.textContent.includes('Language Sidebar'))"
