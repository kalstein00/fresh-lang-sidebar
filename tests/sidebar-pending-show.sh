#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/native-fresh.sh"

gate=${2:?Response gate path required}
browser open "${1:?Fresh ttyd URL required}"
browser set viewport 1280 840 >/dev/null
row 'Ln 2, Col 6'
open_hierarchy_menu
row 'Incoming calls for parse'

click_label 'tokenize.c' 'tokenize.c ×'
row '2 │ int tokenize(void) { return parse(); }'
click_label 'tokenize' '2 │ int tokenize'
open_hierarchy_menu
wait_for_gate "$gate.held"

click_label 'Go' 'File   Edit   View'
row 'Focus Call Hierarchy'
click_label 'Focus Call Hierarchy'
row 'Incoming calls for parse'
touch "$gate.release"
wait_for_gate "$gate.sent"
browser wait 500 >/dev/null
row 'Incoming calls for parse'
wait_for "!$terminal_rows.some(r => r.textContent.includes('Incoming calls for tokenize'))"
