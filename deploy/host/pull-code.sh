#!/usr/bin/env bash
set -euo pipefail

repo="${VEILIX_REPO:-/opt/veilix}"
branch="${UPDATE_BRANCH:-main}"

if [ "${UPDATE_PULL:-false}" != true ]; then
	echo "UPDATE_PULL n'est pas à true : code laissé tel quel."
	exit 0
fi

fail() {
	echo "Code non tiré : $1" >&2
	exit 1
}

if [ -e "${VEILIX_ETAT:-/var/lib/veilix-update}/production-approuvee" ]; then
	fail "la production suit le commit approuvé (production.sh) : retirez UPDATE_PULL de update.env."
fi

if [ -z "${UPDATE_GNUPGHOME:-}" ] && [ -z "${UPDATE_ALLOWED_SIGNERS:-}" ] && [ -z "${UPDATE_ALLOWED_AUTHORS:-}" ]; then
	fail "UPDATE_PULL=true demande UPDATE_GNUPGHOME (clés OpenPGP approuvées), UPDATE_ALLOWED_SIGNERS (clés SSH approuvées) ou, à défaut, UPDATE_ALLOWED_AUTHORS."
fi

owner="$(stat -c %U "$repo")"
owner_home="$(getent passwd "$owner" | cut -d: -f6)"

as_owner() {
	setpriv --reuid="$owner" --regid="$(id -g "$owner")" --init-groups --reset-env \
		env HOME="$owner_home" ${UPDATE_GNUPGHOME:+GNUPGHOME="$UPDATE_GNUPGHOME"} "$@"
}

repo_git() {
	as_owner git -C "$repo" -c core.hooksPath=/dev/null -c core.fsmonitor=false -c gpg.program=gpg -c gpg.x509.program=false -c gpg.ssh.program=ssh-keygen \
		-c gpg.minTrustLevel=fully ${UPDATE_ALLOWED_SIGNERS:+-c gpg.ssh.allowedSignersFile="$UPDATE_ALLOWED_SIGNERS"} "$@"
}

[ -z "$(repo_git status --porcelain --untracked-files=no)" ] || fail "arbre de $repo modifié localement."
repo_git fetch --quiet origin "$branch" || fail "dépôt distant injoignable."
current="$(repo_git rev-parse HEAD)"
target="$(repo_git rev-parse FETCH_HEAD)"
if [ "$current" = "$target" ]; then
	echo "Code déjà à jour : $current."
	exit 0
fi
repo_git merge-base --is-ancestor HEAD FETCH_HEAD || fail "$target ne prolonge pas $current (historique réécrit)."

declare -A excepted=()
list="${UPDATE_EXCEPTIONS:-}"
[ -n "$list" ] || [ ! -e /etc/veilix/commits-relus ] || list=/etc/veilix/commits-relus
if [ -n "$list" ]; then
	exceptions="$(realpath -e -- "$list")" || fail "liste des commits relus introuvable : $list."
	[[ "$exceptions" != "$(realpath -- "$repo")"/* ]] || fail "$exceptions est dans le dépôt : tenez cette liste ailleurs."
	[ "$(stat -c %u "$exceptions")" = 0 ] && [ -z "$(find "$exceptions" -perm /022)" ] || fail "$exceptions doit appartenir à root et n'être modifiable que par lui."
	while read -r commit _ || [ -n "$commit" ]; do
		[ -n "$commit" ] || continue
		[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || fail "$exceptions contient « $commit », qui n'est pas une empreinte de commit complète."
		excepted[$commit]=1
	done < "$exceptions"
fi

verified() {
	local who
	if [ -n "${UPDATE_GNUPGHOME:-}" ] || [ -n "${UPDATE_ALLOWED_SIGNERS:-}" ]; then
		repo_git verify-commit "$1" > /dev/null 2>&1
		return
	fi
	for who in "$(repo_git log -1 --format=%ae "$1")" "$(repo_git log -1 --format=%ce "$1")"; do
		[[ " $UPDATE_ALLOWED_AUTHORS " == *" $who "* ]] || return 1
	done
}

verified "$target" || fail "$target, la tête, n'est ni signé par une clé approuvée ni d'un auteur attendu."
incoming="$(repo_git rev-list "$current..$target")"
refused=()
for commit in $incoming; do
	[ -n "${excepted[$commit]:-}" ] || verified "$commit" || refused+=("$commit")
done
if [ "${#refused[@]}" -gt 0 ]; then
	printf '%s\n' "${refused[@]}" >&2
	fail "${#refused[@]} commit(s) ci-dessus ni signés par une clé approuvée ni d'un auteur attendu ; relisez-les, puis ajoutez leur empreinte à ${list:-/etc/veilix/commits-relus}."
fi
if [ -z "${UPDATE_GNUPGHOME:-}" ] && [ -z "${UPDATE_ALLOWED_SIGNERS:-}" ]; then
	echo "Avertissement : $target vérifié par ses auteurs seulement, pas par une signature." >&2
fi

repo_git merge --quiet --ff-only "$target"
echo "Code tiré : $current vers $target."
