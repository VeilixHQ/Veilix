#!/usr/bin/env bash
set -euo pipefail

target="${1:?Usage : db-roles.sh CONTENEUR, mot de passe de veilix_app sur stdin}"
IFS= read -r password
if ! [[ "$password" =~ ^[A-Za-z0-9]{32,}$ ]]; then
	echo "Mot de passe refusé : au moins 32 caractères alphanumériques." >&2
	exit 1
fi

{
	printf '\\set pw %s\n' "$password"
	cat <<'SQL'
SET search_path = pg_catalog, pg_temp;
SELECT 'CREATE ROLE veilix_app' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'veilix_app') \gexec
ALTER ROLE veilix_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'pw';
ALTER DATABASE veilix OWNER TO veilix_app;
ALTER SCHEMA public OWNER TO veilix_app;
SELECT pg_catalog.format('ALTER TABLE public.%I OWNER TO veilix_app', tablename) FROM pg_tables WHERE schemaname = 'public' AND tableowner <> 'veilix_app' \gexec
SELECT pg_catalog.format('ALTER SEQUENCE public.%I OWNER TO veilix_app', sequencename) FROM pg_sequences WHERE schemaname = 'public' AND sequenceowner <> 'veilix_app' \gexec
SELECT pg_catalog.format('ALTER VIEW public.%I OWNER TO veilix_app', viewname) FROM pg_views WHERE schemaname = 'public' AND viewowner <> 'veilix_app' \gexec
SELECT pg_catalog.format('ALTER TYPE public.%I OWNER TO veilix_app', t.typname) FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' AND t.typtype IN ('e', 'd') AND pg_get_userbyid(t.typowner) <> 'veilix_app' \gexec
SELECT pg_catalog.format('ALTER ROUTINE public.%I(%s) OWNER TO veilix_app', p.proname, pg_get_function_identity_arguments(p.oid)) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND pg_get_userbyid(p.proowner) <> 'veilix_app' \gexec
REVOKE CONNECT ON DATABASE postgres FROM PUBLIC;
REVOKE CONNECT ON DATABASE template1 FROM PUBLIC;
ALTER ROLE veilix PASSWORD NULL;
SELECT 'veilix_app : superutilisateur=' || rolsuper || ', objets restant à veilix=' || (SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tableowner <> 'veilix_app') FROM pg_roles WHERE rolname = 'veilix_app';
SQL
} | docker exec -i "$target" psql -q -v ON_ERROR_STOP=1 -tA -U veilix -d veilix
