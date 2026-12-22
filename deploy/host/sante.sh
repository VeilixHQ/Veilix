#!/bin/bash
set -uo pipefail

echo "== Conteneurs"
docker ps -a --format '{{.Names}} : {{.Status}}' | sort
echo "== Minuteurs"
systemctl list-timers --no-pager --no-legend 'veilix-*'
echo "== Services en échec"
systemctl list-units --failed --no-pager --no-legend --plain
echo "== Disque"
df -h --output=size,used,avail,pcent /
echo "== Mémoire en Mio"
free -m
echo "== Charge"
cut -d ' ' -f 1-3 /proc/loadavg
