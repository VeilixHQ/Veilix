#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
chmod 755 "$tmp"
trap 'rm -rf "$tmp"' EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	[ ! -s "$tmp/sortie" ] || sed 's/^/    /' "$tmp/sortie" >&2
	exit 1
}

[ "$(id -u)" = 0 ] || fail "ce test change d'utilisateur : lancez-le en root (sudo)"
user=nobody
group="$(id -gn "$user")"

mkdir "$tmp/bin" "$tmp/maison"
export HOME="$tmp/maison"
export PATH="$tmp/bin:$PATH"
export APPELS="$tmp/appels"
export LIBRE="$((20 * 1024 * 1024 * 1024))"
cat > "$tmp/bin/docker" <<'EOS'
#!/bin/sh
echo "$PWD docker $*" >> "$APPELS"
case "$*" in
	*"up -d") [ -z "${CASSE:-}" ] || exit 1 ;;
	*" build "*" -q")
		if [ -n "${REMPLIT:-}" ]; then
			echo 1000 > "$REMPLIT"
			sleep 61
			echo "construction terminée" >> "$APPELS"
		fi
		[ -z "${BLOQUE:-}" ] || sleep 30
		;;
esac
exit 0
EOS
cat > "$tmp/bin/curl" <<'EOS'
#!/bin/sh
echo "$PWD curl $*" >> "$APPELS"
EOS
cat > "$tmp/bin/df" <<'EOS'
#!/bin/sh
printf 'Avail\n%s\n' "$(cat "${REMPLIT:-/dev/null}" 2> /dev/null | grep . || echo "$LIBRE")"
EOS
cat > "$tmp/bin/systemd-run" <<'EOS'
#!/bin/sh
echo "$PWD systemd-run $*" >> "$APPELS"
EOS
printf '#!/bin/sh\n' > "$tmp/bin/journalctl"
chmod +x "$tmp/bin/"*

for nom in approuvee agents autre; do
	ssh-keygen -q -t ed25519 -N '' -C "$nom" -f "$tmp/$nom"
done
printf 'veilix namespaces="git" %s\n' "$(cat "$tmp/approuvee.pub")" > "$tmp/signataires"
printf 'veilix-agents namespaces="git" %s\n' "$(cat "$tmp/agents.pub")" > "$tmp/signataires-agents"

git config --global safe.directory '*'
git config --global init.defaultBranch main
git config --global user.name essai
git config --global user.email essai@essai.test
git config --global gpg.format ssh
git init -q --bare "$tmp/origine.git"
git clone -q "$tmp/origine.git" "$tmp/travail" 2> /dev/null
travail() {
	git -C "$tmp/travail" "$@"
}
commit() {
	local cle="$1" message="$2"
	travail add -A
	if [ "$cle" = - ]; then
		travail commit -q --allow-empty -m "$message"
	else
		travail -c user.signingkey="$tmp/$cle" commit -q --allow-empty -S -m "$message"
	fi
	travail rev-parse HEAD
}
mkdir -p "$tmp/travail/deploy/edge" "$tmp/travail/Backend" "$tmp/travail/veilix-frontend"
cp -r "$here/host" "$here/app" "$tmp/travail/deploy/"
find "$tmp/travail/deploy" -name '*.env' -delete
printf '*.env\n' > "$tmp/travail/.gitignore"
echo 1 > "$tmp/travail/Backend/version"
echo 1 > "$tmp/travail/veilix-frontend/version"
touch "$tmp/travail/deploy/edge/compose.yml"
approuve="$(commit approuvee départ)"
travail push -q origin main main:veilix/staging

prod="$tmp/production"
staging="$tmp/staging"
etat="$tmp/etat"
git clone -q "$tmp/origine.git" "$prod"
git clone -q "$tmp/origine.git" "$staging"
mkdir "$prod/deploy/backup"
echo 'COMPOSE_PROJECT_NAME=veilix-prod' > "$prod/deploy/app/prod.env"
echo 'COMPOSE_PROJECT_NAME=veilix-staging' > "$prod/deploy/app/staging.env"
echo 'AGE_RECIPIENT=' > "$prod/deploy/backup/backup.env"
chown -R "$user:$group" "$prod" "$staging" "$tmp/origine.git"

export VEILIX_PRODUCTION="$prod" VEILIX_STAGING="$staging" VEILIX_ETAT="$etat" VEILIX_SIGNATAIRES="$tmp/signataires" VEILIX_SIGNATAIRES_AGENTS="$tmp/signataires-agents" VEILIX_COMMITS_RELUS="$tmp/relus"
export VEILIX_DEPLOY="$prod/deploy" VEILIX_DEPLOY_STAGING="$staging/deploy" UPDATE_WORKDIR="$etat" HEARTBEAT_URL=http://battement.test/

lancer() {
	: > "$APPELS"
	"$@" > "$tmp/sortie" 2>&1
}
chez_prod() {
	setpriv --reuid="$user" --regid="$group" --clear-groups git -c safe.directory='*' -C "$prod" "$@"
}
production() {
	lancer env -u VEILIX_DEPLOY "$here/host/production.sh" "$@"
}
publier() {
	lancer env -u VEILIX_DEPLOY "$here/host/staging.sh" "$@"
}
dimanche() {
	lancer "$here/host/update-images.sh"
}
tete() {
	git -C "$1" rev-parse HEAD
}

dimanche && fail "production reconstruite sans aucun commit approuvé"
grep -q "prod.env" "$APPELS" && fail "production touchée sans commit approuvé"

production deployer "$approuve" || fail "lancement de la production refusé"
grep -q "systemd-run .*--wait.* executer $approuve$" "$APPELS" || fail "production lancée hors de systemd : une coupure SSH l'interromprait"
grep -q "docker" "$APPELS" && fail "production déployée hors de systemd"
production executer "$approuve" || fail "commit approuvé refusé en production"
[ "$(cat "$etat/production-approuvee")" = "$approuve" ] || fail "commit approuvé non enregistré"
grep -q "^$prod/deploy/app docker .*prod.env.* up -d$" "$APPELS" || fail "production non déployée"
grep -q "staging" "$APPELS" && fail "staging touché par la production"

publier deployer "$approuve" || fail "déploiement de staging refusé"
dimanche || fail "passage du dimanche refusé alors que tout est approuvé"
grep -q "^$staging/deploy/app docker .*staging.env.* up -d$" "$APPELS" || fail "staging absent du passage du dimanche"
grep -q "^$prod/deploy/app docker .*prod.env.* up -d$" "$APPELS" || fail "production absente du passage du dimanche"
grep -q "battement.test" "$APPELS" || fail "battement de cœur absent"
touch -d '1 hour ago' "$prod/Backend/version"
dimanche || fail "second passage du dimanche refusé"
[ "$(stat -c %U "$prod/.git/index")" = "$user" ] || fail "index de la production réécrit en root le dimanche"

travail checkout -q -b travaux
echo 2 > "$tmp/travail/Backend/version"
nouveau="$(commit approuvee amélioration)"
travail push -q origin travaux:veilix/staging
publier deployer-entree <<< "$nouveau" || fail "commit signé refusé sur staging"
[ "$(tete "$staging")" = "$nouveau" ] || fail "staging n'a pas avancé"
[ "$(stat -c %U "$staging/Backend/version")" = "$user" ] || fail "git lancé en root au lieu du propriétaire du dossier"
[ "$(stat -c %a "$staging/Backend/version")" = 644 ] || fail "fichiers de staging illisibles dans les images"
[ "$(tete "$prod")" = "$approuve" ] || fail "production déplacée par staging"
grep -q "^$prod/" "$APPELS" && fail "commande lancée dans le dossier de production"
grep -q "prod.env" "$APPELS" && fail "production touchée par staging"
[ "$(cat "$etat/production-approuvee")" = "$approuve" ] || fail "commit approuvé modifié par staging"

inchange() {
	[ "$(tete "$staging")" = "$nouveau" ] || fail "$1 : staging a bougé"
	grep -q "staging.env" "$APPELS" && fail "$1 : staging reconstruit"
	return 0
}
refuse() {
	publier deployer "$2" && fail "$1 : accepté"
	grep -q "$3" "$tmp/sortie" || fail "$1 : refus sans la bonne explication"
	inchange "$1"
}

echo agents > "$tmp/travail/Backend/version"
sha_agents="$(commit agents "commit des agents")"
travail push -q origin travaux:veilix/staging
publier deployer-entree <<< "$sha_agents" || fail "commit des agents refusé sur staging"
VEILIX_SIGNATAIRES_AGENTS="$tmp/absent" publier deployer "$sha_agents" && fail "commit des agents accepté sans leur clé"
travail checkout -q -B travaux "$nouveau"
travail push -q -f origin travaux:veilix/staging
publier deployer "$nouveau" || fail "retour après le commit des agents refusé"

echo 3 > "$tmp/travail/Backend/version"
sha_non_signe="$(commit - "non signé")"
travail push -q origin travaux:veilix/staging
refuse "commit non signé" "$sha_non_signe" "pas signé"
sha_autre_cle="$(commit autre "autre clé")"
travail push -q origin travaux:veilix/staging
refuse "commit signé par une autre clé" "$sha_autre_cle" "pas signé"

sha_couvert="$(commit approuvee "signé par-dessus")"
travail push -q origin travaux:veilix/staging
refuse "commits non signés sous une tête signée" "$sha_couvert" "sans signature approuvée"
grep -q "^$sha_non_signe " "$tmp/sortie" && grep -q "^$sha_autre_cle " "$tmp/sortie" || fail "commits refusés non nommés sur staging"
printf '%s relu\n%s\n' "$sha_non_signe" "$sha_autre_cle" > "$tmp/relus"
chmod 666 "$tmp/relus"
refuse "liste des commits relus modifiable par tous" "$sha_couvert" "appartenir à root"
chmod 644 "$tmp/relus"
publier deployer "$sha_couvert" || fail "commits relus refusés sur staging"
rm "$tmp/relus"
publier deployer "$sha_couvert" && fail "commits acceptés sans la liste des commits relus"
travail push -q -f origin "$nouveau:veilix/staging"
publier deployer "$nouveau" || fail "retour au commit précédent refusé"

travail checkout -q -b ailleurs "$nouveau"
sha_autre_branche="$(commit approuvee ailleurs)"
travail push -q origin ailleurs
refuse "commit absent de veilix/staging" "$sha_autre_branche" "absent de veilix/staging"

travail checkout -q -B travaux "$nouveau"
echo 'services: {}' > "$tmp/travail/deploy/app/compose.yml"
sha_compose_modifie="$(commit approuvee "pile modifiée")"
travail push -q -f origin travaux:veilix/staging
refuse "deploy/ modifié" "$sha_compose_modifie" "deploy/"
publier deployer "$sha_compose_modifie" --deploy-modifie || fail "modification de deploy/ refusée malgré l'accord explicite"
[ "$(tete "$staging")" = "$sha_compose_modifie" ] || fail "modification de deploy/ non appliquée"
publier deployer "$nouveau" || fail "retour au commit précédent refusé"

travail checkout -q -B travaux "$nouveau"
rm -r "$tmp/travail/Backend"
ln -s /etc "$tmp/travail/Backend"
sha_lien="$(commit approuvee lien)"
travail push -q -f origin travaux:veilix/staging
refuse "Backend remplacé par un lien" "$sha_lien" "dossier"
travail checkout -q -B travaux "$nouveau"
ln -s /etc "$tmp/travail/veilix-frontend/public"
sha_lien_interne="$(commit approuvee "lien interne")"
travail push -q -f origin travaux:veilix/staging
refuse "lien dans veilix-frontend" "$sha_lien_interne" "lien"

travail checkout -q -B travaux "$nouveau"
echo 4 > "$tmp/travail/Backend/version"
sha_valide="$(commit approuvee suite)"
travail push -q -f origin travaux:veilix/staging

for valeur in "" main "${sha_valide:0:12}" "$sha_valide;id" "--deploy-modifie"; do
	refuse "commit « $valeur »" "$valeur" "40 caractères"
done

for entree in "" "$sha_valide --deploy-modifie" "$sha_valide"$'\n--deploy-modifie' "main"; do
	publier deployer-entree <<< "$entree" && fail "entrée « $entree » acceptée"
	inchange "entrée « $entree »"
done

publier reserver 2 || fail "réservation refusée"
refuse "staging réservé" "$sha_valide" "réservé"
publier etat || fail "état illisible"
grep -q "réservé jusqu" "$tmp/sortie" || fail "réservation absente de l'état"
for heures in 0 73 deux -1 08x; do
	publier reserver "$heures" && fail "réservation de « $heures » heures acceptée"
done
publier liberer || fail "libération refusée"
echo "$(($(date +%s) - 10))" > "$etat/staging-reserve"

exec 8> "$etat/verrou"
flock -n 8
refuse "déploiement déjà en cours" "$sha_valide" "en cours"
exec 8>&-

LIBRE="$((8 * 1024 * 1024 * 1024 - 1))" refuse "moins de 8 Go libres" "$sha_valide" "8 Go"

CASSE=1 publier deployer "$sha_valide" && fail "déploiement cassé signalé comme réussi"
[ "$(tete "$staging")" = "$nouveau" ] || fail "staging reste sur un commit cassé"

BLOQUE=1 VEILIX_DELAI=1 publier deployer "$sha_valide" && fail "construction bloquée signalée comme réussie"
[ "$(tete "$staging")" = "$nouveau" ] || fail "staging reste sur un commit bloqué"
flock -n "$etat/verrou" true || fail "verrou gardé après une construction bloquée"

debut="$(date +%s)"
REMPLIT="$tmp/rempli" publier deployer "$sha_valide" && fail "construction qui remplit le disque signalée comme réussie"
[ $(($(date +%s) - debut)) -lt 20 ] || fail "construction qui remplit le disque arrêtée trop tard"
grep -q "le disque se remplissait" "$tmp/sortie" || fail "arrêt de la construction sans explication"
grep -q "up -d" "$APPELS" && ! grep -q "up -d --wait" "$APPELS" && fail "pile relancée après une construction arrêtée"
grep -qE "buildx prune --builder [^ ]+ -af" "$APPELS" || fail "cache de construction gardé alors que le disque est plein"
grep "docker compose .* build" "$APPELS" | grep -qv -- "--builder veilix-construction" && fail "construction hors du constructeur au plafond de mémoire"
grep -q "buildx stop veilix-construction" "$APPELS" || fail "constructeur laissé en marche après la construction"
pgrep -f "^sleep 61$" > /dev/null && fail "construction encore en cours après son arrêt"
[ "$(tete "$staging")" = "$nouveau" ] || fail "staging reste sur un commit qui remplit le disque"
rm -f "$tmp/rempli"

publier deployer "$sha_valide" || fail "réservation expirée encore bloquante"
[ "$(tete "$staging")" = "$sha_valide" ] || fail "commit valide non déployé"
[ "$(tete "$prod")" = "$approuve" ] || fail "production déplacée"

refuse_production() {
	local avant
	avant="$(tete "$prod")"
	production executer "$2" && fail "$1 : accepté en production"
	grep -q "$3" "$tmp/sortie" || fail "$1 : refus sans la bonne explication"
	[ "$(tete "$prod")" = "$avant" ] || fail "$1 : production déplacée"
	[ "$(cat "$etat/production-approuvee")" = "$approuve" ] || fail "$1 : commit approuvé modifié"
	grep -q "prod.env" "$APPELS" && fail "$1 : production reconstruite"
	return 0
}
chez_prod fetch -q origin veilix/staging
refuse_production "commit de staging absent de main" "$sha_valide" "absent de main"
refuse_production "nom de branche" main "40 caractères"
travail checkout -q main
echo agents > "$tmp/travail/veilix-frontend/version"
sha_main_agents="$(commit agents "main des agents")"
travail push -q origin main
refuse_production "tête signée par les agents" "$sha_main_agents" "signé par les agents"
sha_main_non_signe="$(commit - "main non signé")"
travail push -q origin main
refuse_production "main non signé" "$sha_main_non_signe" "pas signé"
echo 9 > "$tmp/travail/veilix-frontend/version"
sha_main="$(commit approuvee "main signé")"
travail push -q origin main
refuse_production "commit non signé sous une tête signée" "$sha_main" "sans signature approuvée"
grep -q "^$sha_main_non_signe " "$tmp/sortie" || fail "commit refusé non nommé en production"
echo "$sha_main_non_signe" > "$tmp/relus"
chmod 644 "$tmp/relus"

cat > "$tmp/faux-gpg" <<EOS
#!/bin/sh
echo appel >> "$tmp/faux-gpg-appels"
case "\$*" in
	*--verify*) printf '[GNUPG:] NEWSIG\n[GNUPG:] GOODSIG 0123456789ABCDEF essai\n[GNUPG:] VALIDSIG 0123456789ABCDEF0123456789ABCDEF01234567\n[GNUPG:] TRUST_ULTIMATE 0 pgp\n' ;;
	*) cat > /dev/null; printf '[GNUPG:] SIG_CREATED D\n' >&2; printf -- '-----BEGIN PGP SIGNATURE-----\n\nZXNzYWk=\n-----END PGP SIGNATURE-----\n' ;;
esac
EOS
chmod 755 "$tmp/faux-gpg"
travail checkout -q -b openpgp
travail -c gpg.format=openpgp -c gpg.program="$tmp/faux-gpg" -c user.signingkey=essai commit -q --allow-empty -S -m "faux openpgp"
sha_faux_openpgp="$(travail rev-parse HEAD)"
travail push -q origin openpgp:main
chez_prod config gpg.program "$tmp/faux-gpg"
rm "$tmp/faux-gpg-appels"
refuse_production "vérification remplacée par la configuration du dépôt" "$sha_faux_openpgp" "pas signé"
[ ! -e "$tmp/faux-gpg-appels" ] || fail "programme du dépôt lancé en root pour vérifier une signature"
chez_prod config --unset gpg.program
travail checkout -q main
travail push -q -f origin main
echo intrus > "$prod/Backend/ajoute.py"
refuse_production "fichier ajouté" "$sha_main" "modifié localement"
dimanche && fail "fichier ajouté au dossier de production accepté le dimanche"
rm "$prod/Backend/ajoute.py"
echo local >> "$prod/Backend/version"
refuse_production "dossier modifié" "$sha_main" "modifié localement"
dimanche && fail "dossier de production modifié accepté le dimanche"
grep -q "prod.env" "$APPELS" && fail "dossier modifié publié le dimanche"
cp -p "$prod/.git/index" "$tmp/index"
echo illisible > "$prod/.git/index"
refuse_production "dépôt illisible" "$sha_main" "illisible"
dimanche && fail "dépôt de production illisible accepté le dimanche"
grep -q "prod.env" "$APPELS" && fail "dépôt illisible publié le dimanche"
cp -p "$tmp/index" "$prod/.git/index"
chez_prod checkout -q -- Backend/version
CASSE=1 production executer "$sha_main" && fail "production cassée signalée comme réussie"
[ "$(tete "$prod")" = "$approuve" ] || fail "code de production avancé malgré l'échec"
dimanche || fail "passage du dimanche bloqué par un déploiement raté"
[ "$(cat "$etat/production-approuvee")" = "$approuve" ] || fail "commit cassé enregistré comme approuvé"

chez_prod fetch -q origin
chez_prod merge -q --ff-only "$sha_main"
dimanche && fail "production non approuvée acceptée le dimanche"
grep -q "staging.env" "$APPELS" || fail "staging non mis à jour le dimanche"
grep -q "prod.env" "$APPELS" && fail "production reconstruite sans accord"
grep -q "battement.test" "$APPELS" && fail "battement de cœur envoyé malgré le refus"

chez_prod reset -q --hard "$approuve"
production executer "$sha_main" || fail "commit signé de main refusé en production"
[ "$(cat "$etat/production-approuvee")" = "$sha_main" ] || fail "nouveau commit approuvé non enregistré"
production executer "$approuve" && fail "retour en arrière accepté en production"
[ "$(stat -c %a "$prod/veilix-frontend/version")" = 644 ] || fail "fichiers de production illisibles dans les images"
dimanche || fail "passage du dimanche refusé après l'accord"
UPDATE_PULL=true UPDATE_ALLOWED_SIGNERS="$tmp/signataires" VEILIX_REPO="$prod" lancer "$here/host/pull-code.sh" && fail "code tiré automatiquement malgré le commit approuvé"
grep -q "approuvé" "$tmp/sortie" || fail "tirage automatique refusé sans explication"

[ -z "$(find "$prod" "$staging" ! -user "$user" ! -name '*.env' -print -quit)" ] || fail "fichiers root laissés dans les dépôts : $(find "$prod" "$staging" ! -user "$user" ! -name '*.env' | head -3)"

echo "OK : staging et production séparés, production limitée au commit approuvé, staging limité aux commits signés de sa branche, réservation, verrou et espace libre respectés"
