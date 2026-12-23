#!/bin/sh
set -eu
if [ -e /etc/caddy/bordure/http1 ]; then
	export EDGE_PROTOCOLS=h1
fi
exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
