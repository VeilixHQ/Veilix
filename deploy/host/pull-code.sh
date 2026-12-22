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
	as_owner git -C "$repo" -c core.hooksPath=/dev/null -c core.fsmonitor=false -c gpg.program=gpg -c gpg.ssh.program=ssh-keygen \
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

if [ -n "${UPDATE_GNUPGHOME:-}" ] || [ -n "${UPDATE_ALLOWED_SIGNERS:-}" ]; then
	repo_git verify-commit "$target" > /dev/null 2>&1 || fail "$target n'est pas signé par une clé approuvée."
else
	for who in "$(repo_git log -1 --format=%ae "$target")" "$(repo_git log -1 --format=%ce "$target")"; do
		[[ " $UPDATE_ALLOWED_AUTHORS " == *" $who "* ]] || fail "$target vient de $who, absent de UPDATE_ALLOWED_AUTHORS."
	done
	echo "Avertissement : $target vérifié par son auteur seulement, pas par une signature." >&2
fi

repo_git merge --quiet --ff-only "$target"
echo "Code tiré : $current vers $target."
