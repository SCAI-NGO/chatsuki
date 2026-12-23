#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-or-later
# Runs before nginx starts: tells the app, and the policy the browser keeps to, which Hestia this Chatsuki is
# connected to (CHATSUKI_HESTIA). Without one the app stays on its device and may reach nothing but itself.
set -eu

server="${CHATSUKI_HESTIA:-}"
server="${server%/}"
# Only an origin: what stands here goes into a header and into JSON. http is for trying things on one computer.
if [ -n "$server" ] && ! printf '%s\n' "$server" | grep -Eqx 'https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?|http://(localhost|127\.0\.0\.1)(:[0-9]{1,5})?' || [ "$(printf '%s' "$server" | wc -l)" -ne 0 ]; then
    echo "CHATSUKI_HESTIA must be an address like https://hestia.example.org, in small letters and without a path. It is: $server" >&2
    exit 1
fi
printf 'map "" $chatsuki_server {\n    default "%s";\n}\n' "$server" > /tmp/chatsuki-server.conf
