#!/usr/bin/env bash
set -euo pipefail

target="${1:?Usage : db-roles.sh CONTENEUR, mots de passe de veilix_app puis de veilix_api sur stdin, un par ligne}"
IFS= read -r password || true
IFS= read -r api_password || true
for value in "$password" "$api_password"; do
	if ! [[ "$value" =~ ^[A-Za-z0-9]{32,}$ ]]; then
		echo "Mot de passe refusé : deux lignes attendues (veilix_app puis veilix_api), chacune d'au moins 32 caractères alphanumériques." >&2
		exit 1
	fi
done
if [ "$password" = "$api_password" ]; then
	echo "Mots de passe refusés : veilix_app et veilix_api doivent avoir des mots de passe différents." >&2
	exit 1
fi

{
	printf '\\set pw %s\n' "$password"
	printf '\\set api_pw %s\n' "$api_password"
	cat <<'SQL'
SET search_path = pg_catalog, pg_temp;
SET client_min_messages = warning;
SELECT 'CREATE ROLE veilix_app' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'veilix_app') \gexec
ALTER ROLE veilix_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'pw';
ALTER DATABASE veilix OWNER TO veilix_app;
ALTER SCHEMA public OWNER TO veilix_app;
CREATE TABLE IF NOT EXISTS public.alembic_version (version_num varchar(32) NOT NULL, CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num));
SELECT pg_catalog.format('ALTER TABLE public.%I OWNER TO veilix_app', tablename) FROM pg_tables WHERE schemaname = 'public' AND tableowner <> 'veilix_app' \gexec
SELECT pg_catalog.format('ALTER SEQUENCE public.%I OWNER TO veilix_app', sequencename) FROM pg_sequences WHERE schemaname = 'public' AND sequenceowner <> 'veilix_app' \gexec
SELECT pg_catalog.format('ALTER VIEW public.%I OWNER TO veilix_app', viewname) FROM pg_views WHERE schemaname = 'public' AND viewowner <> 'veilix_app' \gexec
SELECT pg_catalog.format('ALTER TYPE public.%I OWNER TO veilix_app', t.typname) FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' AND t.typtype IN ('e', 'd') AND pg_get_userbyid(t.typowner) <> 'veilix_app' \gexec
SELECT pg_catalog.format('ALTER ROUTINE public.%I(%s) OWNER TO veilix_app', p.proname, pg_get_function_identity_arguments(p.oid)) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND pg_get_userbyid(p.proowner) <> 'veilix_app' \gexec
SELECT 'CREATE ROLE veilix_api' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'veilix_api') \gexec
ALTER ROLE veilix_api WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'api_pw';
SELECT pg_catalog.format('REVOKE %I FROM veilix_api', r.rolname) FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = 'veilix_api') \gexec
GRANT CONNECT ON DATABASE veilix TO veilix_api;
GRANT USAGE ON SCHEMA public TO veilix_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO veilix_api;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO veilix_api;
ALTER DEFAULT PRIVILEGES FOR ROLE veilix_app GRANT USAGE ON SCHEMAS TO veilix_api;
ALTER DEFAULT PRIVILEGES FOR ROLE veilix_app GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO veilix_api;
ALTER DEFAULT PRIVILEGES FOR ROLE veilix_app GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO veilix_api;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.alembic_version FROM veilix_api;
REVOKE TEMPORARY ON DATABASE veilix FROM PUBLIC;
GRANT TEMPORARY ON DATABASE veilix TO veilix_app;
REVOKE CONNECT ON DATABASE postgres FROM PUBLIC;
REVOKE CONNECT ON DATABASE template1 FROM PUBLIC;
ALTER ROLE veilix PASSWORD NULL;
SELECT 'veilix_app : superutilisateur=' || rolsuper || ', objets restant à veilix=' || (SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tableowner <> 'veilix_app') FROM pg_roles WHERE rolname = 'veilix_app';
SQL
} | docker exec -i "$target" psql -q -v ON_ERROR_STOP=1 -tA -U veilix -d veilix
