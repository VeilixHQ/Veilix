#!/bin/sh
set -eu
racine=$(git rev-parse --show-toplevel)
git config gpg.format ssh
programme="${VEILIX_SIGNATURE_DIR:-$HOME/.config/veilix/signature}/signer-commit.sh"
install -d -m 700 "$(dirname "$programme")"
install -m 700 "$racine/deploy/signature/signer-commit.sh" "$programme"
git config gpg.ssh.program "$programme"
git config user.signingkey "key::$(cat "$racine/deploy/signature/cle-publique.pub")"
git config commit.gpgsign true
git config user.name VeilixHQ
git config user.email unknown.13kr@gmail.com
echo "Signature des commits activée pour $racine, programme copié dans $programme"
