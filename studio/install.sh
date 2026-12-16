#!/bin/bash
# Keep the LAN listener alive across terminal exit and node restart. Reuse
# the running Sulion development image and the same home and control socket.
set -euo pipefail
cd "$(dirname "$0")/.."
source_container=${1:?supply the running Sulion devenv container name}
image=$(docker inspect --format '{{.Image}}' "$source_container")
socket_volume=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/run/sulion"}}{{.Name}}{{end}}{{end}}' "$source_container")
test -n "$socket_volume"
node --input-type=module -e "import net from 'node:net'; const s=net.createServer();s.listen(26007,'0.0.0.0',()=>s.close())"
docker run --detach --name testament-studio --network host --restart unless-stopped \
  --volume "$HOME:$HOME" --volume "$socket_volume:/run/sulion" \
  --workdir "$PWD" "$image" node studio/server.mjs
