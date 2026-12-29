#!/usr/bin/env bash
set -euo pipefail
umask 077

deploy="${VEILIX_DEPLOY:-/opt/veilix/deploy}"
workdir="${UPDATE_WORKDIR:-/var/lib/veilix-update}"
recipient="$(sed -n 's/^AGE_RECIPIENT=["'\'']\{0,1\}\([^"'\'']*\).*/\1/p' "$deploy/backup/backup.env" 2>/dev/null || true)"
libre_construction="${VEILIX_LIBRE_CONSTRUCTION:-$((4 * 1024 * 1024 * 1024))}"
constructeur="${VEILIX_CONSTRUCTEUR:-veilix-construction-1}"
image_construction="moby/buildkit:v0.35.2@sha256:806a47f64ca083ba5729962932a9a5221cce2caf09948e20e671161835091f0c"
reglages_construction="$(cd "$(dirname "$0")" && pwd)/buildkitd.toml"
construction=""
copie=""
declare -A previous=()

keep_dump() {
	if [ -n "$recipient" ] && age -r "$recipient" -o "$1.age" "$1"; then
		touch -r "$1" "$1.age"
		rm -f "$1"
		echo "Copie de la base chiffrée pour la clé des sauvegardes : $1.age, effacée après 7 jours." >&2
	else
		echo "Copie de la base gardée en clair (AGE_RECIPIENT absent de $deploy/backup/backup.env) : $1, effacée après 7 jours." >&2
	fi
}

chiffrer_copie() {
	[ -z "$copie" ] || [ ! -f "$copie" ] || keep_dump "$copie"
	[ -z "$copie" ] || rm -f "$copie.partiel"
	copie=""
}
trap chiffrer_copie EXIT

chiffrer_copies_oubliees() {
	local oubliee
	for oubliee in "$workdir"/*-avant-migration.dump "$workdir"/*-avant-migration.dump.partiel; do
		copie="${oubliee%.partiel}"
		chiffrer_copie
	done
}

remember() {
	local container image
	for container in $(docker ps -a --format '{{.Names}}' --filter "label=com.docker.compose.project=$1"); do
		image="$(docker inspect -f '{{.Config.Image}}' "$container")"
		[[ "$image" == *@sha256:* ]] && continue
		previous["$image"]="${image%%:*}:avant-maj"
		docker tag "$(docker inspect -f '{{.Image}}' "$container")" "${previous[$image]}"
	done
}

restore() {
	local image
	for image in "${!previous[@]}"; do
		docker tag "${previous[$image]}" "$image"
	done
}

forget() {
	local image
	for image in "${!previous[@]}"; do
		docker rmi "${previous[$image]}" > /dev/null 2>&1 || true
	done
}

responds() {
	local port
	for port in "$@"; do
		for _ in $(seq 1 60); do
			curl -sf -m 10 -o /dev/null "http://127.0.0.1:$port/" && continue 2
			sleep 2
		done
		return 1
	done
}

stack_compose() {
	docker compose --env-file "$stack.env" "$@"
}

espace_libre() {
	df --output=avail -B1 "$deploy" | tail -1 | tr -d ' '
}

arreter_construction() {
	[ -z "$construction" ] || kill -TERM -- "-$construction" 2> /dev/null || true
}

preparer_constructeur() {
	export BUILDX_CONFIG="$workdir/buildx"
	mkdir -p -m 700 "$workdir" "$BUILDX_CONFIG"
	docker buildx inspect "$constructeur" > /dev/null 2>&1 && return 0
	docker buildx create --name "$constructeur" --driver docker-container \
		--driver-opt "image=$image_construction" --driver-opt memory=1536m --driver-opt memory-swap=3g \
		--buildkitd-config "$reglages_construction" > /dev/null
}

build_images() {
	local plein="" code=0
	preparer_constructeur || { restore; forget; echo "Constructeur d'images indisponible : $stack non construite. La version en place continue de tourner." >&2; return 1; }
	setsid docker compose --env-file "$stack.env" build --builder "$constructeur" -q &
	construction=$!
	trap 'arreter_construction; exit 143' TERM INT
	while kill -0 "$construction" 2> /dev/null; do
		if [ -z "$plein" ] && [ "$(espace_libre)" -lt "$libre_construction" ]; then
			plein=oui
			arreter_construction
		fi
		sleep 1
	done
	wait "$construction" || code=$?
	construction=""
	trap - TERM INT
	[ -z "$plein" ] || docker buildx prune --builder "$constructeur" -af > /dev/null 2>&1 || true
	docker buildx stop "$constructeur" > /dev/null 2>&1 || true
	[ -z "$plein" ] && [ "$code" = 0 ] && return 0
	restore
	forget
	echo "Images de $stack non construites${plein:+ : le disque se remplissait, construction arrêtée}. La version en place continue de tourner." >&2
	return 1
}

schema_version() {
	stack_compose exec -T db psql -v ON_ERROR_STOP=1 -U veilix_app -d veilix -tAc "select version_num from public.alembic_version"
}

target_version() {
	stack_compose run --rm --no-deps -T --entrypoint alembic api heads 2>/dev/null | awk '/\(head\)/ {print $1}'
}

restore_database() {
	stack_compose stop api web
	stack_compose exec -T db psql -U veilix_app -d veilix -q -v ON_ERROR_STOP=1 \
		-c "SET client_min_messages = warning" \
		-c "DROP SCHEMA IF EXISTS public CASCADE" \
		-c "CREATE SCHEMA public"
	stack_compose exec -T db pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction -U veilix_app -d veilix < "$1"
	stack_compose exec -T db psql -U veilix_app -d veilix -q -v ON_ERROR_STOP=1 -c "REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.alembic_version FROM veilix_api"
}

update_stack() {
	local stack="$1" api="$2" web="$3" before after apres dump=""
	cd "$deploy/app"
	previous=()
	remember "$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' "$stack.env")"
	stack_compose pull -q --policy missing db
	build_images || exit 1
	stack_compose up -d --wait --wait-timeout 180 db
	if ! before="$(schema_version)"; then
		restore
		forget
		echo "Version de la base de $stack illisible : mise à jour abandonnée, la version en place continue de tourner. À la première installation, lancez d'abord db-roles.sh." >&2
		exit 1
	fi
	after="$(target_version)" || after=""
	if [ -n "$before" ] && [ "$before" != "$after" ]; then
		echo "Migration de $stack ($before vers ${after:-inconnue}) : sauvegarde de la base avant la mise à jour."
		mkdir -p -m 700 "$workdir"
		dump="$workdir/$stack-avant-migration.dump"
		copie="$dump"
		stack_compose exec -T db pg_dump -Fc --exclude-table-data=public.relay_copies -U veilix -d veilix > "$dump.partiel"
		mv "$dump.partiel" "$dump"
	fi
	if ! stack_compose up -d || ! responds "$api" "$web"; then
		echo "Échec de la mise à jour de $stack : retour aux images précédentes." >&2
		restore
		apres="$(schema_version)" || apres=illisible
		if [ -n "$dump" ] && [ "$apres" != "$before" ]; then
			echo "Schéma de $stack modifié par la migration : restauration de la base sauvegardée avant la mise à jour ($dump). Les écritures faites depuis sont perdues." >&2
			restore_database "$dump"
			chiffrer_copie
		elif [ -n "$dump" ]; then
			echo "Schéma de $stack inchangé : base conservée." >&2
			chiffrer_copie
		fi
		stack_compose up -d --wait --wait-timeout 180 db
		stack_compose up -d
		responds "$api" "$web"
		exit 1
	fi
	[ -z "$dump" ] || rm -f "$dump"
	copie=""
	forget
	echo "$stack à jour."
}

if [ -d "$workdir" ]; then
	find "$workdir" -maxdepth 1 -type f -name '*-avant-migration.dump*' -mtime +6 -delete
fi
echo "Commit déployé : $(git -c safe.directory='*' -C "$deploy/.." rev-parse HEAD 2>/dev/null || echo inconnu)"

if [ "$#" -gt 0 ]; then
	[ "$#" -eq 3 ] || { echo "Usage : update-images.sh [<pile> <port api> <port web>]" >&2; exit 2; }
	chiffrer_copies_oubliees
	update_stack "$@"
	exit 0
fi

deploy_staging="${VEILIX_DEPLOY_STAGING:-/srv/veilix-staging/deploy}"
etat="${VEILIX_ETAT:-/var/lib/veilix-update}"
mkdir -p -m 700 "$etat"
exec 9> "$etat/verrou"
flock -w 1800 9 || { echo "Un autre déploiement est en cours depuis 30 minutes : mise à jour abandonnée." >&2; exit 1; }
chiffrer_copies_oubliees

prod_git() {
	git --no-optional-locks -c safe.directory='*' -c core.fsmonitor=false -C "$deploy/.." "$@"
}

deploy_prod="$deploy"
deploy="$deploy_staging"
update_stack staging 8001 3001
deploy="$deploy_prod"

approuve="$(cat "$etat/production-approuvee" 2> /dev/null || true)"
if [ -z "$approuve" ] || [ "$(prod_git rev-parse HEAD)" != "$approuve" ]; then
	echo "Production laissée telle quelle : son code n'est pas le dernier commit approuvé (${approuve:-aucun})." >&2
	exit 1
fi
modifications="$(prod_git status --porcelain --untracked-files=no && prod_git status --porcelain --untracked-files=all -- Backend veilix-frontend deploy)" || { echo "Production laissée telle quelle : son dépôt est illisible." >&2; exit 1; }
if [ -n "$modifications" ]; then
	echo "Production laissée telle quelle : son dossier a été modifié localement." >&2
	exit 1
fi
update_stack prod 8000 3000
cd "$deploy/edge"
docker compose pull -q --policy missing
docker compose up -d
docker image prune -f > /dev/null

if [ -n "${HEARTBEAT_URL:-}" ]; then
	curl -fsS -m 10 --retry 3 -o /dev/null "$HEARTBEAT_URL"
else
	echo "Avertissement : HEARTBEAT_URL absent de $deploy/host/update.env, un arrêt des mises à jour ne serait signalé à personne." >&2
fi
