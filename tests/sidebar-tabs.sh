#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/native-fresh.sh"

language=${2:-c}
input=${3:-keyboard}
tabs='Call Hierarchy ]'
tokenize="tokenize (tokenize.$language)"
recursive="parse [recursive] (parse.$language)"
source_position='Ln 2, Col 29'

command_query() {
    local query=$1 char index
    key Control+p
    wait_for "$terminal_rows.some(r => r.textContent.trim() === '>')"
    for ((index=0; index<${#query}; index++)); do
        char=${query:index:1}
        if [[ $char == ' ' ]]; then char=Space; fi
        key "$char"
    done
    row ">$query"
    key Enter
}
direction() {
    if [[ $input == mouse ]]; then
        click_label "$1" '[ Callers ][ Callees ]'
    else
        key Tab
        if [[ $1 == Callees ]]; then key Tab; fi
        key Enter
    fi
}
outline_row() {
    wait_for "$terminal_rows.some(r => r.textContent.split('│')[1]?.trim() === '$1')"
}
tokenize_outline() {
    row "Outline for tokenize.$language"
    wait_for "$terminal_rows.some(r => /^(?:▌ )?tokenize$/.test(r.textContent.split('│')[1]?.trim()))"
}
leave_sidebar() {
    key Escape
    # Let the terminal distinguish a standalone Escape from the next key.
    browser wait 250 >/dev/null
}
capture() {
    if [[ -n ${HIERARCHY_ARTIFACT_DIR:-} ]]; then
        browser screenshot "$HIERARCHY_ARTIFACT_DIR/9-$language-$input-$1.png"
    fi
}

browser open "${1:?Fresh ttyd URL required}"
browser set viewport 1280 840 >/dev/null
row 'Ln 2, Col 6'
if [[ $input == mouse ]]; then open_hierarchy_menu; else command_query 'show call hierarchy'; fi
row 'Incoming calls for parse'
row 'File Explorer'
row "▌ Call Hierarchy"
row "$tabs"
row "Outline ]"
wait_for "$terminal_rows.filter(r => r.textContent.includes('Language Sidebar')).length === 1"
row 'Ln 2, Col 6'
if [[ $input == mouse ]]; then
    click_label '▶' "$tokenize"
else
    key ArrowDown
    row "▌ $tokenize"
    key ArrowRight
fi
row "$recursive"

direction Callees
row 'Outgoing calls for parse'
if [[ $input == mouse ]]; then
    click_label '▶' "▌ $tokenize"
    row "$recursive"
    click_label 'parse' "$recursive"
    row "$source_position"
else
    key ArrowRight
    row "$recursive"
    key ArrowDown
fi
row "▌ $recursive"

direction Callers
row 'Incoming calls for parse'
row "$recursive"
if [[ $input == mouse ]]; then
    click_label 'tokenize' "$tokenize"
else
    row "▌ $tokenize"
    key Enter
fi
row "▌ $tokenize"
row "$source_position"
row 'int tokenize(void) { return parse(); }'

if [[ $input == mouse ]]; then
    click_label 'Outline' "$tabs"
else
    command_query 'show outline'
fi
tokenize_outline
row "▌ Outline"
row "$source_position"
row 'int tokenize(void) { return parse(); }'
capture outline

if [[ $input == mouse ]]; then
    click_label 'Call Hierarchy' "$tabs"
else
    leave_sidebar
    command_query 'focus call hierarchy'
fi
row 'Incoming calls for parse'
row "▌ Call Hierarchy"
row "▌ $tokenize"
row "$recursive"
row "$source_position"
capture restored
direction Callees
row 'Outgoing calls for parse'
row "▌ $recursive"
row "$source_position"
capture outgoing

if [[ $input == mouse ]]; then
    click_label 'Outline' "$tabs"
    tokenize_outline
    click_label 'tokenize' ' tokenize '
else
    leave_sidebar
    command_query 'show outline'
    tokenize_outline
    if [[ $(browser eval "$terminal_rows.some(r => r.textContent.split('│')[1]?.trim() === 'tokenize')") == true ]]; then
        key ArrowDown
    fi
    outline_row '▌ tokenize'
    key Enter
fi
row 'Ln 2, Col 1'
row 'int tokenize(void) { return parse(); }'
capture declaration
