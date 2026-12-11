#!/usr/bin/env bash
set -euo pipefail

deploy=/opt/veilix/deploy
declare -A previous=()

remember() {
	local container image
	for container in $(docker ps --format '{{.Names}}' --filter "label=com.docker.compose.project=$1"); do
		image="$(docker inspect -f '{{.Config.Image}}' "$container")"
		[[ "$image" == *@sha256:* ]] && continue
		previous["$image"]="$(docker inspect -f '{{.Image}}' "$container")"
	done
}

restore() {
	local image
	for image in "${!previous[@]}"; do
		docker tag "${previous[$image]}" "$image"
	done
}

responds() {
	local port
	for port in "$@"; do
		for _ in $(seq 1 60); do
			curl -sf -o /dev/null "http://127.0.0.1:$port/" && continue 2
			sleep 2
		done
		return 1
	done
}

update_stack() {
	local stack="$1" api="$2" web="$3"
	cd "$deploy/app"
	previous=()
	remember "veilix-$stack"
	docker compose --env-file "$stack.env" pull -q --ignore-buildable
	docker compose --env-file "$stack.env" build -q
	docker compose --env-file "$stack.env" up -d --wait --wait-timeout 180 db
	docker compose --env-file "$stack.env" up -d
	if ! responds "$api" "$web"; then
		echo "Échec de la mise à jour de $stack : retour aux images précédentes." >&2
		restore
		docker compose --env-file "$stack.env" up -d --wait --wait-timeout 180 db
		docker compose --env-file "$stack.env" up -d
		responds "$api" "$web"
		exit 1
	fi
	echo "$stack à jour."
}

update_stack staging 8001 3001
update_stack prod 8000 3000
cd "$deploy/edge"
docker compose pull -q
docker compose up -d
docker image prune -f > /dev/null

if [ -n "${HEARTBEAT_URL:-}" ]; then
	curl -fsS -m 10 --retry 3 -o /dev/null "$HEARTBEAT_URL"
fi
