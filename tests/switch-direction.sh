#!/usr/bin/env bash
set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/native-fresh.sh"

language=${2:-c}
input=${3:-keyboard}
capture() {
    if [[ -n ${HIERARCHY_ARTIFACT_DIR:-} ]]; then
        browser screenshot "$HIERARCHY_ARTIFACT_DIR/5-$language-$input-$1.png"
    fi
}
direction() {
    if [[ $input == mouse ]]; then
        case "$1" in
            Outgoing) click_row '[Close]' 22 ;;
            Incoming) click_row '[Close]' 12 ;;
        esac
    else
        key Tab
    fi
    row "$1 calls for $symbol"
}

# Native Fresh through ttyd, with all three source files opened in the
# same pane and the cursor on parse. The empty fixture starts on leaf.
browser open "${1:?Fresh ttyd URL required}"
browser set viewport 1280 840 >/dev/null
symbol=parse
if [[ $input == empty ]]; then symbol=leaf; fi
row "LSP ($language) ready"
if [[ $input == mouse ]]; then
    click_row 'File   Edit   View' 34 # Go
    row 'Show Call Hierarchy'
    click_row 'Show Call Hierarchy' 38
else
    palette_query
    key Enter
fi
row "Incoming calls for $symbol"

if [[ $input == empty || $input == unsupported ]]; then
    if [[ $input == empty ]]; then
        row 'No incoming calls.'
        direction Outgoing
        row 'No outgoing calls.'
    else
        row "main (main.$language)"
        direction Outgoing
        row 'Outgoing calls are not supported by the language server.'
        capture unsupported
        direction Incoming
        row "main (main.$language)"
        key ArrowDown
        row "* > main (main.$language)"
        capture supported-after
        key 'Alt+]'
        row 'Switched to next split'
        key ArrowDown
        row 'Ln 3, Col 6'
        palette_query
        key Enter
        row 'Incoming calls for leaf'
        row 'No incoming calls.'
        wait_for "$terminal_rows.filter(r => r.textContent.includes('*Call Hierarchy*')).length === 1"
        capture empty-after-unsupported
    fi
    if [[ $input == empty ]]; then capture empty; fi
    exit 0
fi

row "main (main.$language)"
row "tokenize (tokenize.$language)"
if [[ $input == mouse ]]; then
    click_row "tokenize (tokenize.$language)" 2
    row "* v tokenize (tokenize.$language)"
    click_row "main (main.$language)" 0
else
    key ArrowDown
    row "* > main (main.$language)"
    key ArrowDown
    row "* > tokenize (tokenize.$language)"
    key ArrowRight
    row "* v tokenize (tokenize.$language)"
    key ArrowUp
fi
row "* > main (main.$language)"
row "parse (parse.$language) [recursive]"
direction Outgoing
row "tokenize (tokenize.$language)"
if [[ $input == mouse ]]; then
    click_row "tokenize (tokenize.$language)" 2
else
    key ArrowDown
    row "* > tokenize (tokenize.$language)"
    key ArrowRight
fi
row "* v tokenize (tokenize.$language)"
row "parse (parse.$language) [recursive]"
capture outgoing

direction Incoming
row "* > main (main.$language)"
row "v tokenize (tokenize.$language)"
capture restored
direction Outgoing
row "* v tokenize (tokenize.$language)"

if [[ $input == mouse ]]; then
    click_row "tokenize (tokenize.$language)" 5
else
    key Enter
fi
row 'Ln 2, Col 26'
row '2 │ int parse(void) { return tokenize(); }'
capture callee-site
if [[ $input == mouse ]]; then
    click_row "parse (parse.$language) [recursive]" 7
else
    key 'Alt+]'
    row "Switched to next split"
    key ArrowDown
    row "*     parse (parse.$language) [recursive]"
    key Enter
fi
row 'Ln 2, Col 29'
row '2 │ int tokenize(void) { return parse(); }'
capture recursive-site
