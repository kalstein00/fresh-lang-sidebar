#!/usr/bin/env bash
set -euo pipefail

session=${AGENT_BROWSER_SESSION:-fresh-tickets}
browser() { agent-browser --session "$session" "$@"; }
key() { browser press "$1" >/dev/null; }
wait_for() { browser wait --fn "$1" --timeout 5000 >/dev/null; }
terminal_rows='Array.from(document.querySelectorAll(".xterm-accessibility-tree > div"))'
row() {
    wait_for "$terminal_rows.some(r => r.textContent.trim().includes('$1'))"
}
click_row() {
    local position x y
    position=$(browser eval "(() => {
        const rows = $terminal_rows;
        const row = rows.findIndex(r => r.textContent.includes('$1'));
        const screen = document.querySelector('.xterm-screen');
        const rect = screen.getBoundingClientRect();
        const cellHeight = rows[0].getBoundingClientRect().height;
        return [rect.x + ($2 + .5) * 7, rect.y + (row + .5) * cellHeight].join(' ');
    })()")
    read -r x y <<< "${position//\"/}"
    browser mouse move "$x" "$y" >/dev/null
    browser mouse down >/dev/null
    browser mouse up >/dev/null
}
show() {
    key Control+p
    for letter in s h o w Space c a l l Space h i e r a r c h y; do key "$letter"; done
    row '>show call hierarchy'
    key Enter
    row 'Incoming calls for target'
}
destination() {
    row "Ln $1, Col 5"
    row "$1 │     target();"
}
capture() {
    if [[ -n ${HIERARCHY_ARTIFACT_DIR:-} ]]; then browser screenshot "$HIERARCHY_ARTIFACT_DIR/4-$1.png"; fi
}

# Serve native Fresh through ttyd with screenReaderMode=true.
# Launch with caller.c and target.c open and the cursor on target.
browser open "${1:?Fresh web URL required}"
browser set viewport 1280 840 >/dev/null
row '1 │ void target(void) {}'
row 'Ln 1, Col 7'
show
row 'single (caller.c)'
key ArrowDown
row '* > single (caller.c)'
key Enter
destination 3
row 'single (caller.c)'
capture keyboard-single

wait_for "$terminal_rows.filter(r => r.textContent.includes('triple (caller.c)')).length === 1"
row 'triple (caller.c) (3 sites)'
click_row 'triple (caller.c)' 2
row '* v triple (caller.c) (3 sites)'
row 'outer (caller.c)'
click_row 'triple (caller.c)' 5
row 'caller.c:6'
row 'caller.c:7'
row 'caller.c:8'
capture mouse-list
click_row 'caller.c:7' 5
destination 7
row '* v triple (caller.c) (3 sites)'
row 'outer (caller.c)'
capture mouse-jump

# Reopen the same row using Enter and choose a different non-first line.
click_row 'triple (caller.c)' 0
row "* v triple (caller.c)"
key Enter
row '* caller.c:6'
key ArrowDown
row '* caller.c:7'
key ArrowDown
row '* caller.c:8'
key Enter
destination 8
row '* v triple (caller.c)'
row 'outer (caller.c)'
capture keyboard-jump

click_row 'single (caller.c)' 5
destination 3
row '* > single (caller.c)'
