#!/bin/sh
set -eu
racine=$(git rev-parse --show-toplevel)
git config gpg.format ssh
git config gpg.ssh.program "$racine/deploy/signature/signer-commit.sh"
git config user.signingkey "key::$(cat "$racine/deploy/signature/cle-publique.pub")"
git config commit.gpgsign true
git config user.name VeilixHQ
git config user.email unknown.13kr@gmail.com
echo "Signature des commits activée pour $racine"
