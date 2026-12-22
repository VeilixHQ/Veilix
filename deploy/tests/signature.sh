#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_CONFIG_GLOBAL VEILIX_SIGNATURE_DIR
export HOME="$tmp/maison" GIT_CONFIG_NOSYSTEM=1
mkdir -p "$HOME" "$tmp/bin" "$tmp/depot/deploy"
ssh-keygen -q -t ed25519 -N '' -C essai -f "$tmp/cle"
cat > "$tmp/bin/veilix-ssh" <<FAUX
#!/bin/sh
cat > "$tmp/message"
ssh-keygen -q -Y sign -n git -f "$tmp/cle" "$tmp/message" > /dev/null 2>&1
cat "$tmp/message.sig"
rm -f "$tmp/message.sig"
FAUX
chmod +x "$tmp/bin/veilix-ssh"
export PATH="$tmp/bin:$PATH"

cp -r "$here/signature" "$tmp/depot/deploy/signature"
cp "$tmp/cle.pub" "$tmp/depot/deploy/signature/cle-publique.pub"
cd "$tmp/depot"
git init -q -b main
./deploy/signature/activer.sh > /dev/null
programme="$(git config gpg.ssh.program)"
case "$programme" in
	"$tmp/depot"/*) fail "programme de signature lu dans l'arbre de travail : $programme" ;;
esac
[ "$(stat -c %a "$programme")" = 700 ] || fail "programme de signature modifiable par d'autres"
git add -A
git commit -q -m "départ"
printf 'essai namespaces="git" %s\n' "$(cat "$tmp/cle.pub")" > "$tmp/signataires"
verifie() {
	git -c gpg.ssh.program=ssh-keygen -c gpg.ssh.allowedSignersFile="$tmp/signataires" verify-commit "$1" 2> /dev/null
}
verifie HEAD || fail "commit non signé après activation"

git checkout -q -b tierce
printf '#!/bin/sh\ntouch "%s/execute"\nexit 1\n' "$tmp" > deploy/signature/signer-commit.sh
git add -A
git -c commit.gpgsign=false commit -q -m "branche tierce"
git checkout -q main
echo suite > suite
git add suite
git commit -q -m "suite"
git merge -q --no-ff -m "fusion" tierce || fail "fusion impossible"
[ ! -e "$tmp/execute" ] || fail "programme de signature d'une branche fusionnée exécuté"
verifie HEAD || fail "fusion non signée"

echo "OK : commits signés par une copie du programme gardée hors de l'arbre de travail, une branche fusionnée ne peut pas la remplacer"
