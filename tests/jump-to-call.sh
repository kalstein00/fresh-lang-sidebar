#!/usr/bin/env bash
set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/native-fresh.sh"

show() {
    palette_query
    key Enter
    row 'Incoming calls for target'
}
destination() {
    row "Ln $1, Col 5"
    row "$1 │     target();"
}
capture() {
    if [[ -n ${HIERARCHY_ARTIFACT_DIR:-} ]]; then browser screenshot "$HIERARCHY_ARTIFACT_DIR/7-$1.png"; fi
}

# Serve native Fresh through ttyd with screenReaderMode=true.
# Launch with caller.c and target.c open and the cursor on target.
browser open "${1:?Fresh web URL required}"
browser set viewport 1280 840 >/dev/null
row '1 │ void target(void) {}'
row 'Ln 1, Col 7'
show
row 'single (caller.c)'
key Enter
destination 3
row 'single (caller.c)'
capture keyboard-single

wait_for "$terminal_rows.filter(r => r.textContent.includes('triple (3 sites) (caller.c)')).length === 1"
row 'triple (3 sites) (caller.c)'
click_label '▶' 'triple (3 sites) (caller.c)'
row 'triple (3 sites) (caller.c)'
row 'outer (caller.c)'
click_label 'triple' 'triple (3 sites) (caller.c)'
row 'caller.c:6'
row 'caller.c:7'
row 'caller.c:8'
capture mouse-list
click_label 'caller.c:7'
destination 7
row 'triple (3 sites) (caller.c)'
row 'outer (caller.c)'
capture mouse-jump

# Reopen the chooser, then choose a different non-first line by keyboard.
click_label 'triple' 'triple (3 sites) (caller.c)'
row 'caller.c:6'
key ArrowDown
row 'caller.c:7'
key ArrowDown
row 'caller.c:8'
key Enter
destination 8
row 'triple (3 sites) (caller.c)'
row 'outer (caller.c)'
capture keyboard-jump

click_label 'single' 'single (caller.c)'
destination 3
row 'single (caller.c)'
