#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() {
	echo "ÉCHEC : $1" >&2
	exit 1
}

mkdir -p "$tmp/bin" "$tmp/conf"
cat > "$tmp/bin/docker" <<'FAUX'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$FAUX_JOURNAL"
[ "$1" = exec ] || exit 0
[ "$2" != "${FAUX_EXEC_ECHEC:-}" ] || exit 1
echo "CONTENU-DE-LA-BASE-$2"
FAUX
cat > "$tmp/bin/sftp" <<'FAUX'
#!/usr/bin/env bash
host="${*: -1}"
[ "$host" = "compte@boite" ] || { echo "hôte inattendu : $host" >&2; exit 1; }
while IFS= read -r line; do
	echo "sftp> $line"
	read -r cmd a b <<<"$line"
	case "$cmd" in
		put) cp "$a" "$FAUX_DISTANT/${b#dossier/}" || exit 1 ;;
		ls) for f in "$FAUX_DISTANT"/*; do [ -e "$f" ] && echo "$a/${f##*/}"; done ;;
		rm) [ -z "${FAUX_RM_ECHEC:-}" ] || exit 1; rm "$FAUX_DISTANT/${a#dossier/}" || exit 1 ;;
		*) exit 1 ;;
	esac
done
FAUX
chmod +x "$tmp/bin/docker" "$tmp/bin/sftp"

age-keygen -o "$tmp/base.key" 2>/dev/null
age-keygen -o "$tmp/secrets.key" 2>/dev/null
base_recipient="$(age-keygen -y "$tmp/base.key")"
secrets_recipient="$(age-keygen -y "$tmp/secrets.key")"
printf 'HMAC_SECRET=canari\n' > "$tmp/conf/prod.env"

stamp() {
	date -u -d "$1" +%Y%m%d-%H
}

run_backup() {
	local target="$1"
	shift
	: > "$tmp/journal"
	env PATH="$tmp/bin:$PATH" FAUX_JOURNAL="$tmp/journal" FAUX_DISTANT="$tmp/distant" \
		AGE_RECIPIENT="$base_recipient" AGE_RECIPIENT_SECRETS="$secrets_recipient" \
		STORAGEBOX_TARGET="$target" BACKUP_SOURCES="veilix-t:db:veilix:veilix" \
		BACKUP_SECRETS="$tmp/conf/prod.env" BACKUP_WORKDIR="$tmp/travail" HEARTBEAT_URL=aucune \
		"$@" "$here/backup/backup.sh" > "$tmp/sortie" 2>&1
}

reset_remote() {
	rm -rf "$tmp/distant"
	mkdir -p "$tmp/distant"
	for name in "$@"; do
		echo ancien > "$tmp/distant/$name"
	done
}

now="$(stamp now)"
old="$(stamp '8 days ago')"
recent="$(stamp '6 days ago')"

reset_remote "veilix-t-db-$old.age" "secrets-$old.age" "veilix-t-db-$recent.age" "veilix-t-db-3-14.age" "secrets-3-14.age" "veilix-t-db-3.age" notes.txt
run_backup compte@boite:dossier || fail "sauvegarde en échec : $(cat "$tmp/sortie")"
[ -s "$tmp/distant/veilix-t-db-$now.age" ] || fail "sauvegarde sans la date et l'heure UTC dans son nom : $(ls "$tmp/distant" | tr '\n' ' ')"
[ -s "$tmp/distant/secrets-$now.age" ] || fail "secrets non envoyés"
[ ! -e "$tmp/distant/veilix-t-db-$old.age" ] || fail "sauvegarde de plus de 7 jours conservée"
[ ! -e "$tmp/distant/secrets-$old.age" ] || fail "secrets de plus de 7 jours conservés"
[ -e "$tmp/distant/veilix-t-db-$recent.age" ] || fail "sauvegarde de moins de 7 jours supprimée"
for name in veilix-t-db-3-14.age secrets-3-14.age veilix-t-db-3.age; do
	[ ! -e "$tmp/distant/$name" ] || fail "fichier de l'ancien nommage conservé alors que 7 jours de sauvegardes sont en place : $name"
done
[ -e "$tmp/distant/notes.txt" ] || fail "fichier étranger aux sauvegardes supprimé"
grep -q -- "pg_dump .*--exclude-table-data=public.relay_copies" "$tmp/journal" || fail "copies de secours des messages incluses dans la sauvegarde : $(cat "$tmp/journal")"
age -d -i "$tmp/base.key" "$tmp/distant/veilix-t-db-$now.age" | grep -q CONTENU-DE-LA-BASE || fail "base illisible avec sa clé"
age -d -i "$tmp/secrets.key" "$tmp/distant/secrets-$now.age" | tar -tf - > /dev/null || fail "secrets illisibles avec leur clé"
if age -d -i "$tmp/base.key" "$tmp/distant/secrets-$now.age" > /dev/null 2>&1; then
	fail "secrets lisibles avec la clé de la base"
fi
if age -d -i "$tmp/secrets.key" "$tmp/distant/veilix-t-db-$now.age" > /dev/null 2>&1; then
	fail "base lisible avec la clé des secrets"
fi
[ -z "$(ls -A "$tmp/travail")" ] || fail "copie locale non supprimée"

reset_remote "veilix-t-db-$recent.age" "veilix-t-db-3-14.age"
run_backup compte@boite:dossier || fail "sauvegarde en échec avec l'ancien nommage : $(cat "$tmp/sortie")"
[ -e "$tmp/distant/veilix-t-db-3-14.age" ] || fail "ancien nommage supprimé avant 7 jours de nouvelles sauvegardes"

reset_remote "divers.age"
if run_backup compte@boite:dossier; then
	fail "fichier .age inconnu laissé sans erreur sur la Storage Box"
fi
grep -q "divers.age" "$tmp/sortie" || fail "fichier inconnu non nommé : $(cat "$tmp/sortie")"

reset_remote "veilix-t-db-$old.age"
if run_backup compte@boite:dossier FAUX_RM_ECHEC=1; then
	fail "purge impossible sans erreur"
fi
grep -q "veilix-t-db-$old.age" "$tmp/sortie" || fail "fichier non purgé non nommé : $(cat "$tmp/sortie")"

garde="$(stamp '180 hours ago')"
reset_remote "veilix-t-db-$garde.age" "veilix-t-db-$(stamp '9 days ago').age" "secrets-$old.age"
if run_backup compte@boite:dossier BACKUP_SOURCES="veilix-t:db:veilix:veilix veilix-absente:db:veilix:veilix" FAUX_EXEC_ECHEC=veilix-t-db-1; then
	fail "échec de la sauvegarde de la base non signalé"
fi
[ -e "$tmp/distant/veilix-t-db-$garde.age" ] || fail "dernière sauvegarde de la base purgée alors que la nouvelle a échoué"
[ ! -e "$tmp/distant/veilix-t-db-$(stamp '9 days ago').age" ] || fail "sauvegarde plus ancienne que la dernière conservée"
[ ! -e "$tmp/distant/secrets-$old.age" ] || fail "secrets de plus de 7 jours conservés alors que leur sauvegarde a réussi"
grep -q "Conservé au-delà de 7 jours : veilix-t-db-$garde.age" "$tmp/sortie" || fail "conservation au-delà de 7 jours non signalée : $(cat "$tmp/sortie")"

reste="$(stamp '9 days ago')"
reset_remote "veilix-t-db-$reste.age" "veilix-t-db-$(stamp '10 days ago').age"
if run_backup compte@boite:dossier BACKUP_SOURCES="veilix-t:db:veilix:veilix veilix-absente:db:veilix:veilix" FAUX_EXEC_ECHEC=veilix-t-db-1; then
	fail "échec durable de la sauvegarde non signalé"
fi
[ ! -e "$tmp/distant/veilix-t-db-$reste.age" ] || fail "sauvegarde conservée au-delà du plafond de 8 jours"
grep -q "Supprimé au-delà de 8 jours : veilix-t-db-$reste.age" "$tmp/sortie" || fail "suppression au plafond non signalée : $(cat "$tmp/sortie")"
reset_remote "veilix-t-db-$reste.age"
if run_backup compte@boite:dossier BACKUP_RETENTION_MAX_DAYS=30 FAUX_EXEC_ECHEC=veilix-t-db-1; then
	fail "échec de la sauvegarde non signalé avec un plafond relevé"
fi
[ -e "$tmp/distant/veilix-t-db-$reste.age" ] || fail "plafond relevé non pris en compte"

reset_remote
run_backup compte@boite:dossier AGE_RECIPIENT_SECRETS= && fail "secrets chiffrés sans AGE_RECIPIENT_SECRETS sans erreur"
grep -q AGE_RECIPIENT_SECRETS "$tmp/sortie" || fail "message sans AGE_RECIPIENT_SECRETS : $(cat "$tmp/sortie")"
[ -s "$tmp/distant/secrets-$now.age" ] || fail "secrets non sauvegardés faute de clé distincte"
age -d -i "$tmp/base.key" "$tmp/distant/secrets-$now.age" | tar -tf - > /dev/null || fail "secrets de repli illisibles avec la clé de la base"
reset_remote
run_backup compte@boite:dossier AGE_RECIPIENT_SECRETS="$base_recipient" && fail "même clé pour la base et les secrets acceptée sans erreur"
grep -q AGE_RECIPIENT_SECRETS "$tmp/sortie" || fail "message sans AGE_RECIPIENT_SECRETS pour une clé identique"

mkdir -p "$tmp/local"
echo ancien > "$tmp/local/veilix-t-db-$old.age"
echo ancien > "$tmp/local/veilix-t-db-$recent.age"
run_backup "$tmp/local" || fail "sauvegarde locale en échec : $(cat "$tmp/sortie")"
[ ! -e "$tmp/local/veilix-t-db-$old.age" ] || fail "sauvegarde locale de plus de 7 jours conservée"
[ -e "$tmp/local/veilix-t-db-$recent.age" ] && [ -s "$tmp/local/veilix-t-db-$now.age" ] || fail "sauvegarde locale récente absente"

echo "OK : sauvegardes nommées par date et heure UTC, purgées au-delà de 7 jours (Storage Box et dossier local), dernière sauvegarde d'une source en échec gardée 8 jours au plus, ancien nommage retiré une fois 7 jours couverts, fichier inconnu ou purge impossible signalés"
echo "OK : copies de secours des messages exclues, secrets chiffrés pour une clé distincte de celle de la base"
