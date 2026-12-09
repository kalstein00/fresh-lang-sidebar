# Shared Agent Browser actions for native Fresh through ttyd.
session=${AGENT_BROWSER_SESSION:-fresh-tickets}
browser() { agent-browser --session "$session" "$@"; }
key() { browser press "$1" >/dev/null; }
wait_for() { browser wait --fn "$1" --timeout "${FRESH_UI_TIMEOUT:-10000}" >/dev/null; }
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
        const cellWidth = rect.width / rows[0].textContent.length;
        return [rect.x + ($2 + .5) * cellWidth, rect.y + (row + .5) * cellHeight].join(' ');
    })()")
    read -r x y <<< "${position//\"/}"
    browser mouse move "$x" "$y" >/dev/null
    browser mouse down >/dev/null
    browser mouse up >/dev/null
}
palette_query() {
    key Control+p
    for letter in s h o w Space c a l l Space h i e r a r c h y; do key "$letter"; done
    row '>show call hierarchy'
}

# Find an ASCII control or label in the native terminal screen.
click_label() {
    local label=$1 match=${2:-$1} column
    column=$(browser eval "$terminal_rows.find(r => r.textContent.includes('$match')).textContent.indexOf('$label')")
    test "$column" -ge 0
    if (( ${#label} > 4 )); then column=$((column + 2)); fi
    click_row "$match" "$column"
}

open_hierarchy_menu() {
    click_label 'Go' 'File   Edit   View'
    row 'Show Call Hierarchy'
    click_label 'Show Call Hierarchy'
}

wait_for_gate() {
    local attempt
    for ((attempt=0; attempt<100; attempt++)); do
        [[ ! -e "$1" ]] || return 0
        sleep .1
    done
    return 1
}
