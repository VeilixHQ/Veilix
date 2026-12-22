#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
chmod 755 "$tmp"
trap 'gpgconf --homedir "$tmp/signataire" --kill all >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

[ "$(id -u)" = 0 ] || fail "ce test change d'utilisateur : lancez-le en root (sudo)"
user=nobody
group="$(id -gn "$user")"

mkdir -m 700 "$tmp/signataire"
export GNUPGHOME="$tmp/signataire"
for nom in autorisee autre; do
	gpg --batch --quiet --pinentry-mode loopback --passphrase '' --quick-gen-key "Essai $nom <$nom@essai.test>" ed25519 sign never > /dev/null 2>&1
done
fpr() {
	gpg --batch --with-colons --list-keys "$1@essai.test" 2>/dev/null | awk -F: '$1 == "fpr" { print $10; exit }'
}
allowed_fpr="$(fpr autorisee)"
other_fpr="$(fpr autre)"

mkdir -m 700 "$tmp/confiance"
gpg --batch --export "$allowed_fpr" | GNUPGHOME="$tmp/confiance" gpg --batch --quiet --import 2>/dev/null
gpg --batch --export "$other_fpr" | GNUPGHOME="$tmp/confiance" gpg --batch --quiet --import 2>/dev/null
echo "$allowed_fpr:6:" | GNUPGHOME="$tmp/confiance" gpg --batch --quiet --import-ownertrust 2>/dev/null
chown -R "$user:$group" "$tmp/confiance"

git init -q --bare -b main "$tmp/origine.git"
git clone -q "$tmp/origine.git" "$tmp/travail" 2>/dev/null
mkdir "$tmp/maison"
export HOME="$tmp/maison"
git config --global safe.directory '*'
commit() {
	local who="$1" sign="$2" message="$3"
	echo "$message" >> "$tmp/travail/fichier"
	git -C "$tmp/travail" add fichier
	if [ "$sign" = - ]; then
		git -C "$tmp/travail" -c user.name="$who" -c user.email="$who@essai.test" commit -q -m "$message"
	else
		git -C "$tmp/travail" -c user.name="$who" -c user.email="$who@essai.test" -c user.signingkey="$sign" -c gpg.program=gpg commit -q -S -m "$message" 2>/dev/null
	fi
	git -C "$tmp/travail" push -q origin main
}
commit proprietaire "$allowed_fpr" "départ"
git clone -q "$tmp/origine.git" "$tmp/serveur" 2>/dev/null
chown -R "$user:$group" "$tmp/serveur" "$tmp/origine.git"

pull() {
	env -u GNUPGHOME VEILIX_REPO="$tmp/serveur" "$@" "$here/host/pull-code.sh" > "$tmp/sortie" 2>&1
}
head_of() {
	git -C "$tmp/$1" rev-parse HEAD
}
signed="UPDATE_GNUPGHOME=$tmp/confiance"

commit proprietaire "$allowed_fpr" "signé"
pull || fail "sans UPDATE_PULL, le script doit ne rien faire : $(cat "$tmp/sortie")"
[ "$(head_of serveur)" != "$(head_of travail)" ] || fail "code tiré sans UPDATE_PULL=true"

if pull UPDATE_PULL=true; then
	fail "code tiré sans aucune vérification configurée"
fi
grep -q "UPDATE_GNUPGHOME" "$tmp/sortie" || fail "refus sans explication : $(cat "$tmp/sortie")"
[ "$(head_of serveur)" != "$(head_of travail)" ] || fail "code tiré malgré le refus"

pull UPDATE_PULL=true "$signed" || fail "commit signé par une clé autorisée refusé : $(cat "$tmp/sortie")"
[ "$(head_of serveur)" = "$(head_of travail)" ] || fail "commit signé non tiré"
[ "$(stat -c %U "$tmp/serveur/fichier")" = "$user" ] || fail "git lancé en root au lieu du propriétaire du dépôt"

before="$(head_of serveur)"
commit proprietaire - "non signé"
if pull UPDATE_PULL=true "$signed"; then fail "commit non signé tiré"; fi
[ "$(head_of serveur)" = "$before" ] || fail "commit non signé appliqué"

commit proprietaire "$other_fpr" "autre clé"
if pull UPDATE_PULL=true "$signed"; then fail "commit signé par une clé connue mais non approuvée tiré"; fi
[ "$(head_of serveur)" = "$before" ] || fail "commit d'une clé non approuvée appliqué"

printf '[gpg]\n\tprogram = /bin/true\n[core]\n\thooksPath = /nonexistent\n' >> "$tmp/serveur/.git/config"
if pull UPDATE_PULL=true "$signed"; then fail "programme de vérification remplacé par la configuration du dépôt"; fi
[ "$(head_of serveur)" = "$before" ] || fail "commit appliqué avec un faux programme de vérification"

commit proprietaire "$allowed_fpr" "signé de nouveau"
echo local >> "$tmp/serveur/fichier"
if pull UPDATE_PULL=true "$signed"; then fail "code tiré sur un arbre modifié"; fi
git -C "$tmp/serveur" checkout -q -- fichier
if pull UPDATE_PULL=true "$signed"; then fail "commits intermédiaires non signés tirés sous une tête signée"; fi
[ "$(head_of serveur)" = "$before" ] || fail "commits intermédiaires non signés appliqués"
mapfile -t intermediaires < <(git -C "$tmp/travail" rev-list "$before..HEAD~1")
[ "${#intermediaires[@]}" = 2 ] || fail "deux commits intermédiaires attendus"
for commit in "${intermediaires[@]}"; do
	grep -q "^$commit$" "$tmp/sortie" || fail "commit refusé non nommé : $commit"
done
exceptions="$tmp/exceptions"
printf '%s relu le 1er\n' "${intermediaires[0]}" > "$exceptions"
chmod 644 "$exceptions"
if pull UPDATE_PULL=true "$signed" UPDATE_EXCEPTIONS="$exceptions"; then fail "second commit non signé tiré alors qu'il n'est pas dans la liste"; fi
grep -q "^${intermediaires[0]}$" "$tmp/sortie" && fail "commit de la liste encore refusé"
printf '%s' "${intermediaires[1]}" >> "$exceptions"
chmod 666 "$exceptions"
if pull UPDATE_PULL=true "$signed" UPDATE_EXCEPTIONS="$exceptions"; then fail "liste modifiable par tous acceptée"; fi
chmod 644 "$exceptions"
chown "$user" "$exceptions"
if pull UPDATE_PULL=true "$signed" UPDATE_EXCEPTIONS="$exceptions"; then fail "liste d'un autre utilisateur que root acceptée"; fi
chown root "$exceptions"
if pull UPDATE_PULL=true "$signed" UPDATE_EXCEPTIONS="$tmp/absente"; then fail "liste introuvable ignorée"; fi
cp "$exceptions" "$tmp/serveur/.git/exceptions"
if pull UPDATE_PULL=true "$signed" UPDATE_EXCEPTIONS="$tmp/serveur/.git/exceptions"; then fail "liste tenue dans le dépôt acceptée"; fi
echo "${intermediaires[1]:0:12}" > "$tmp/courte"
if pull UPDATE_PULL=true "$signed" UPDATE_EXCEPTIONS="$tmp/courte"; then fail "empreinte abrégée acceptée"; fi
[ "$(head_of serveur)" = "$before" ] || fail "code appliqué malgré un refus"
pull UPDATE_PULL=true "$signed" UPDATE_EXCEPTIONS="$exceptions" || fail "commits relus et listés refusés : $(cat "$tmp/sortie")"
[ "$(head_of serveur)" = "$(head_of travail)" ] || fail "tête signée non tirée"
commit proprietaire "$allowed_fpr" "suite"
pull UPDATE_PULL=true "$signed" || fail "mise à jour suivante refusée sans liste alors que tout est signé : $(cat "$tmp/sortie")"

commit proprietaire - "tête listée"
git -C "$tmp/travail" rev-parse HEAD > "$tmp/tete"
if pull UPDATE_PULL=true "$signed" UPDATE_EXCEPTIONS="$tmp/tete"; then fail "tête non signée tirée parce qu'elle est dans la liste"; fi
git -C "$tmp/travail" reset -q --hard HEAD~1
git -C "$tmp/travail" push -q -f origin main

git -C "$tmp/travail" reset -q --hard HEAD~1
echo réécrit >> "$tmp/travail/fichier"
git -C "$tmp/travail" -c user.name=proprietaire -c user.email=proprietaire@essai.test -c user.signingkey="$allowed_fpr" -c gpg.program=gpg commit -q -a -S -m "réécrit" 2>/dev/null
git -C "$tmp/travail" push -q -f origin main
if pull UPDATE_PULL=true "$signed"; then fail "historique réécrit tiré"; fi

git -C "$tmp/serveur" reset -q --hard "$(head_of travail)"
commit proprietaire - "auteur attendu"
pull UPDATE_PULL=true UPDATE_ALLOWED_AUTHORS="proprietaire@essai.test" || fail "auteur attendu refusé : $(cat "$tmp/sortie")"
[ "$(head_of serveur)" = "$(head_of travail)" ] || fail "commit de l'auteur attendu non tiré"
commit intrus - "auteur inattendu"
if pull UPDATE_PULL=true UPDATE_ALLOWED_AUTHORS="proprietaire@essai.test"; then fail "commit d'un auteur inattendu tiré"; fi
commit proprietaire - "auteur attendu par-dessus"
if pull UPDATE_PULL=true UPDATE_ALLOWED_AUTHORS="proprietaire@essai.test"; then fail "commit intermédiaire d'un auteur inattendu tiré"; fi

git -C "$tmp/serveur" fetch -q origin main
git -C "$tmp/serveur" reset -q --hard "$(head_of travail)"
for nom in ssh-autorisee ssh-autre; do
	ssh-keygen -q -t ed25519 -N '' -C "$nom" -f "$tmp/$nom"
done
printf 'proprietaire@essai.test namespaces="git" %s\n' "$(cat "$tmp/ssh-autorisee.pub")" > "$tmp/signataires"
chmod 644 "$tmp/signataires"
commit_ssh() {
	echo "$2" >> "$tmp/travail/fichier"
	git -C "$tmp/travail" -c user.name=proprietaire -c user.email=proprietaire@essai.test -c gpg.format=ssh -c gpg.ssh.program=ssh-keygen -c user.signingkey="$tmp/$1" commit -q -a -S -m "$2"
	git -C "$tmp/travail" push -q origin main
}
ssh_signed="UPDATE_ALLOWED_SIGNERS=$tmp/signataires"
commit_ssh ssh-autorisee "ssh signé"
pull UPDATE_PULL=true "$ssh_signed" || fail "commit signé par une clé SSH approuvée refusé : $(cat "$tmp/sortie")"
[ "$(head_of serveur)" = "$(head_of travail)" ] || fail "commit signé en SSH non tiré"
before="$(head_of serveur)"
commit_ssh ssh-autre "ssh autre clé"
if pull UPDATE_PULL=true "$ssh_signed"; then fail "commit signé par une clé SSH non approuvée tiré"; fi
commit proprietaire - "ssh non signé"
if pull UPDATE_PULL=true "$ssh_signed"; then fail "commit non signé tiré avec des clés SSH"; fi
printf '[gpg "ssh"]\n\tprogram = /bin/true\n\tallowedSignersFile = /dev/null\n' >> "$tmp/serveur/.git/config"
if pull UPDATE_PULL=true "$ssh_signed"; then fail "programme SSH de vérification remplacé par la configuration du dépôt"; fi
commit_ssh ssh-autorisee "ssh signé par-dessus"
if pull UPDATE_PULL=true "$ssh_signed"; then fail "commits intermédiaires non approuvés tirés sous une tête signée en SSH"; fi
[ "$(head_of serveur)" = "$before" ] || fail "commit appliqué malgré un refus en SSH"
git -C "$tmp/travail" rev-list "$before..HEAD~1" > "$exceptions"
pull UPDATE_PULL=true "$ssh_signed" UPDATE_EXCEPTIONS="$exceptions" || fail "commits listés refusés en SSH : $(cat "$tmp/sortie")"
[ "$(head_of serveur)" = "$(head_of travail)" ] || fail "tête signée en SSH non tirée"

echo "OK : code tiré seulement si UPDATE_PULL=true, tête et commits intermédiaires signés par une clé approuvée, OpenPGP ou SSH (ou auteur attendu), sauf commits relus d'une liste tenue par root hors du dépôt, arbre propre et avance rapide ; git lancé sous le propriétaire du dépôt, sans la configuration de vérification du dépôt"
