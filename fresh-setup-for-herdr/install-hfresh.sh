#!/bin/sh
set -eu

launcher_path="$(dirname -- "$0")/hfresh.sh"
bin_directory="$HOME/.local/bin"
command_path="$bin_directory/hfresh"

if [ ! -f "$launcher_path" ]; then
    printf 'Place hfresh.sh next to the installer: %s\n' "$launcher_path" >&2
    exit 1
fi

mkdir -p -- "$bin_directory"
if [ -e "$command_path" ] || [ -L "$command_path" ]; then
    if [ ! -L "$command_path" ] && [ -f "$command_path" ] && [ -x "$command_path" ] &&
        cmp -s -- "$launcher_path" "$command_path"; then
        printf 'hfresh is already installed: %s\n' "$command_path"
        exit 0
    fi
    printf 'The hfresh install path is already in use: %s\n' "$command_path" >&2
    exit 1
fi

pending_path=$(mktemp "$bin_directory/.hfresh.XXXXXX")
trap 'rm -f -- "$pending_path"' 0
install -T -m 755 -- "$launcher_path" "$pending_path"
# Publish the finished file without overwriting a destination created during installation.
ln -T -- "$pending_path" "$command_path"
printf 'hfresh installed: %s\n' "$command_path"
