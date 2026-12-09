#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/native-fresh.sh"

language=${2:-c}
gate=${3:-}
first="first.$language"
second="second.$language"
if [[ $language == c ]]; then
    type=Packet
    nested='(anonymous struct)'
    member=payload
    function=read_packet
    replacement=calculate_checksum
    destination='Ln 4, Col 9'
else
    type=Wire
    nested=Frame
    member=header
    function=read_frame
    replacement=calculate_digest
    destination='Ln 3, Col 5'
fi

capture() {
    if [[ -n ${HIERARCHY_ARTIFACT_DIR:-} ]]; then
        browser screenshot "$HIERARCHY_ARTIFACT_DIR/8-$language-$1.png"
    fi
}
gate_file() {
    for ((attempt=0; attempt<100; attempt++)); do
        [[ ! -e "$gate.$1" ]] || return 0
        sleep .1
    done
    return 1
}
outline_row() {
    wait_for "$terminal_rows.some(r => r.textContent.split('│')[1]?.trim().includes('$1'))"
}

browser open "${1:?Fresh ttyd URL required}"
browser set viewport 1280 840 >/dev/null
row "$first ×"
row "$second ×"
row "$function("
key Control+p
for letter in s h o w Space o u t l i n e; do key "$letter"; done
row '>show outline'
key Enter
row "Outline for $first"
row 'Language Sidebar'

if [[ -n $gate ]]; then
    row 'Loading document symbols…'
    gate_file held
    click_label "$second" "$second ×"
    row "Outline for $second"
    outline_row "$replacement"
    touch "$gate.release"
    gate_file sent
    # Allow the released response to cross the Fresh plugin bridge.
    browser wait 500 >/dev/null
    row "Outline for $second"
    outline_row "$replacement"
    wait_for "!$terminal_rows.some(r => r.textContent.includes('Outline for $first'))"
    capture stale-response
    exit 0
fi

outline_row "▌ $type"
outline_row "$function"
key ArrowRight
outline_row "$nested"
key ArrowDown
if [[ $language == c ]]; then key ArrowDown; fi
outline_row "▌ $nested"
key ArrowRight
outline_row "$member"
click_label '▼' "▌ $nested"
wait_for "!$terminal_rows.some(r => r.textContent.split('│')[1]?.trim().includes('$member'))"
click_label '▶' "▌ $nested"
outline_row "$member"
key ArrowDown
outline_row "▌ $member"
capture hierarchy
key Enter
row "$destination"
outline_row "$member"
capture declaration
click_label "$function" " $function "
row 'Ln 8, Col 1'
click_label "$second" "$second ×"
row "Outline for $second"
outline_row "$replacement"
click_label "$first" "$first ×"
row "Outline for $first"
outline_row "$function"
capture followed-file
