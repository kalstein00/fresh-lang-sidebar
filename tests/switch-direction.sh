#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/native-fresh.sh"

language=${2:-c}
input=${3:-keyboard}
symbol=parse
[[ $input != empty ]] || symbol=leaf
capture() {
    if [[ -n ${HIERARCHY_ARTIFACT_DIR:-} ]]; then
        browser screenshot "$HIERARCHY_ARTIFACT_DIR/7-$language-$input-$1.png"
    fi
}
browser open "${1:?Fresh ttyd URL required}"
browser set viewport 1280 840 >/dev/null
row "$symbol(void)"
if [[ $input == mouse ]]; then
    open_hierarchy_menu
else
    palette_query
    key Enter
fi
row "Incoming calls for $symbol"
if [[ $input == empty ]]; then
    row 'No incoming calls.'
    click_label 'Callees'
    row 'No outgoing calls.'
    capture empty
    exit 0
fi
row "main (main.$language)"
if [[ $input == unsupported ]]; then
    click_label 'Callees'
    row 'Outgoing calls are not supported.'
    capture unsupported
    click_label 'Callers'
    row "main (main.$language)"
    exit 0
fi

if [[ $input == mouse ]]; then
    click_label '▶' "tokenize (tokenize.$language)"
else
    key ArrowDown
    key ArrowRight
fi
row "parse [recursive] (parse.$language)"
if [[ $input == mouse ]]; then
    click_label 'Callees'
else
    key Tab
    key Tab
    key Enter
fi
row 'Outgoing calls for parse'
row "tokenize (tokenize.$language)"
key ArrowRight
row "parse [recursive] (parse.$language)"
capture outgoing
click_label 'Callers'
row 'Incoming calls for parse'
row "parse [recursive] (parse.$language)"
if [[ $input == keyboard ]]; then
    row "▌ tokenize (tokenize.$language)"
else
    row "▌ main (main.$language)"
fi
capture restored
click_label 'Callees'
row 'Outgoing calls for parse'
row "parse [recursive] (parse.$language)"
row "▌ tokenize (tokenize.$language)"
click_label 'tokenize' "tokenize (tokenize.$language)"
row 'Ln 2, Col 26'
row '2 │ int parse(void) { return tokenize(); }'
click_label 'parse' "parse [recursive] (parse.$language)"
row 'Ln 2, Col 29'
row '2 │ int tokenize(void) { return parse(); }'
capture recursive-site
