# Shared Agent Browser actions for native Fresh through ttyd.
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
palette_query() {
    key Control+p
    for letter in s h o w Space c a l l Space h i e r a r c h y; do key "$letter"; done
    row '>show call hierarchy'
}
