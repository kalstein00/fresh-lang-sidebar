#!/bin/sh

if ! command -v fresh >/dev/null 2>&1; then
    printf '%s\n' 'Fresh is not on PATH on this host.' >&2
    exit 127
fi

if [ "$#" -eq 0 ]; then
    set -- .
fi

clear_fresh_status() {
    printf '\033]7501;state=clear\033\\'
}

if [ -t 1 ]; then
    printf '\033]7501;state=idle:app=fresh\033\\'
    trap clear_fresh_status 0
fi

command fresh "$@"
