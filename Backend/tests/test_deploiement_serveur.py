import json
import re
from pathlib import Path

from app.services import smtp_inbound

DEPLOY = Path(__file__).resolve().parents[2] / "deploy"


def _operations_du_plan():
    lignes = (DEPLOY / "mail" / "plan.ndjson").read_text().splitlines()
    return [json.loads(re.sub(r"\$\{[A-Z_]+\}", "1", ligne)) for ligne in lignes if ligne.strip()]


def _reglage(objet):
    trouves = [operation["value"] for operation in _operations_du_plan() if operation["object"] == objet and operation["@type"] == "update"]
    assert len(trouves) == 1, objet
    return trouves[0]


def test_stalwart_n_envoie_aucun_rapport_d_echec_ni_rapport_agrege():
    dmarc = _reglage("DmarcReportSettings")
    assert dmarc["failureSendFrequency"] == {"else": "false"}
    assert dmarc["aggregateSendFrequency"] == {"else": "disable"}
    assert _reglage("SpfReportSettings")["sendFrequency"] == {"else": "false"}
    assert _reglage("DkimReportSettings")["sendFrequency"] == {"else": "false"}
    assert _reglage("TlsReportSettings")["sendFrequency"] == {"else": "disable"}


def test_aucun_avis_ni_rapport_ne_part_vers_un_domaine_qui_n_est_pas_le_notre():
    routes = _reglage("MtaOutboundStrategy")["route"]["match"]
    assert sorted(routes, key=int) == [str(i) for i in range(len(routes))]
    ordre = [routes[str(i)] for i in range(len(routes))]
    avis = {"if": "(source == 'dsn' || source == 'report') && !is_local_domain(rcpt_domain)", "then": "'local'"}
    assert avis in ordre
    assert {route["then"] for route in ordre[: ordre.index(avis)]} <= {"'local'"}


def test_le_script_de_reception_compte_chaque_fin_de_ligne_au_moins_comme_l_api():
    [script] = [
        valeur["contents"]
        for operation in _operations_du_plan()
        if operation["object"] == "SieveSystemScript"
        for valeur in operation["value"].values()
    ]
    [cout_par_octet] = re.findall(r"(\d+) \* \(len\(part\.raw\)", script)
    [cout_par_espace] = re.findall(r"(\d+) \* \(count_spaces\(part\.raw\)", script)
    assert int(cout_par_octet) >= smtp_inbound.COST_PER_BYTE
    assert int(cout_par_espace) >= smtp_inbound.COST_PER_LINE


def test_la_memoire_des_messages_en_cours_de_reception_est_bornee():
    assert _reglage("SystemSettings")["maxBufferedMemory"] == 1
    assert "${STALWART_BUFFER_BYTES}" in (DEPLOY / "mail" / "plan.ndjson").read_text()


def test_le_filtre_anti_spam_ne_garde_rien_et_n_interroge_pas_le_contenu():
    classifieur = _reglage("SpamClassifier")
    assert classifieur["holdSamplesFor"] <= 86400000
    assert classifieur["learnSpamFromRblHits"] == 0
    assert not any(classifieur[nom] for nom in ("learnSpamFromTraps", "learnHamFromCard", "learnHamFromReply"))
    filtre = _reglage("SpamSettings")
    assert filtre["maxRedirectUrls"] == 0 and filtre["qrCodeScan"] is False and filtre["qrCodeFetchRemote"] is False
    listes = _reglage("SpamDnsblSettings")
    assert listes["emailLimit"] <= 1 and listes["urlLimit"] <= 1
    conservation = _reglage("DataRetention")
    assert conservation["holdMtaReportsFor"] is None
    assert conservation["holdTracesFor"] <= 86400000


def _reprises(nom):
    planning = next(operation for operation in _operations_du_plan() if operation["object"] == "MtaDeliverySchedule")
    valeur = next(valeur for valeur in planning["value"].values() if valeur["name"] == nom)
    assert valeur["retry"]["@type"] == "Custom"
    intervalles = valeur["retry"]["intervals"]
    assert list(intervalles) == [str(rang) for rang in range(len(intervalles))]
    return [intervalle["duration"] for intervalle in intervalles.values()]


def test_la_remise_vers_l_api_est_reprise_en_quelques_secondes():
    reprises = _reprises("local")
    assert reprises[0] <= 5000 and sum(reprises[:3]) <= 60000
    assert reprises == sorted(reprises)
    assert 24 * 3600 * 1000 <= sum(reprises) <= 30 * 3600 * 1000


def test_l_envoi_vers_tem_est_repris_vite_sans_le_marteler():
    reprises = _reprises("remote")
    assert 30000 <= reprises[0] <= 60000
    assert reprises == sorted(reprises)
    assert 24 * 3600 * 1000 <= sum(reprises) <= 30 * 3600 * 1000


def test_tout_message_recu_de_l_exterieur_passe_par_la_file_rapide():
    files = _reglage("MtaOutboundStrategy")["schedule"]
    premiere = files["match"]["0"]
    assert premiere["then"] == "'local'"
    for condition in ("is_local_domain(rcpt_domain)", "source == 'unauthenticated'", "source == 'dmarc_pass'"):
        assert condition in premiere["if"]
    assert "authenticated'" not in premiere["if"].replace("unauthenticated'", "")
    assert [files["match"][rang]["then"] for rang in ("1", "2")] == ["'dsn'", "'report'"]
    assert files["else"] == "'remote'"


def test_le_planning_des_files_reste_la_derniere_ligne_du_plan():
    assert _operations_du_plan()[-1]["object"] == "MtaDeliverySchedule"


def _bloc_caddy(texte, entete):
    debut = texte.index(entete + " {")
    profondeur = 0
    for position in range(debut + len(entete) + 1, len(texte)):
        if texte[position] == "{":
            profondeur += 1
        elif texte[position] == "}":
            profondeur -= 1
            if profondeur == 0:
                return texte[debut : position + 1]
    raise AssertionError(entete)


def test_caddy_recoit_les_corps_en_entier_avant_de_joindre_l_api():
    caddyfile = (DEPLOY / "edge" / "Caddyfile").read_text()
    staging = (DEPLOY / "edge" / "sites" / "staging.caddy").read_text()
    for bloc in (_bloc_caddy(caddyfile, "(api_routes)"), _bloc_caddy(staging, "handle_path /api/*")):
        proxy = _bloc_caddy(bloc, "reverse_proxy 127.0.0.1:" + ("{args[0]}" if "{args[0]}" in bloc else "8001"))
        assert re.search(r"^\s*request_buffers 512KiB$", proxy, re.M)
    assert re.search(r"^\s*protocols \{\$EDGE_PROTOCOLS:h1 h2\}$", caddyfile, re.M)
    assert re.search(r"^\s*max_header_size 16KB$", caddyfile, re.M)
    tailles = re.findall(r"max_size (\w+)", _bloc_caddy(caddyfile, "(body_limit)"))
    assert tailles == ["256KiB", "512KiB"]


def test_l_api_ne_partage_pas_une_connexion_entre_de_nombreuses_requetes():
    caddyfile = (DEPLOY / "edge" / "Caddyfile").read_text()
    assert re.search(r"^\s*alpn http/1\.1$", _bloc_caddy(_bloc_caddy(caddyfile, "(api)"), "tls"), re.M)
    assert re.search(r"^\s*strict_sni_host on$", _bloc_caddy(caddyfile, "servers"), re.M)
    assert "import api 8000" in (DEPLOY / "edge" / "sites" / "prod.caddy").read_text()
    assert not re.search(r"^\s*encode\b", caddyfile, re.M)
    assert "GOMEMLIMIT=${GOMEMLIMIT_CADDY:-400MiB}" in (DEPLOY / "edge" / "compose.yml").read_text()


def test_le_site_borne_les_corps_et_l_api_filtre_l_administration():
    caddyfile = (DEPLOY / "edge" / "Caddyfile").read_text()
    assert re.search(r"max_size 1MiB", _bloc_caddy(caddyfile, "(site)"))
    api = _bloc_caddy(caddyfile, "(api_routes)")
    filtre = _bloc_caddy(api, "@admin_outside")
    assert "path /admin /admin/* /stats /stats/*" in filtre
    assert "not remote_ip {$ADMIN_ALLOWED_IPS:127.0.0.1/8 ::1}" in filtre
    assert api.index("respond @admin_outside 404") < api.index("reverse_proxy")
    assert "ADMIN_ALLOWED_IPS" in (DEPLOY / "edge" / "compose.yml").read_text()


def test_le_site_pose_des_en_tetes_de_repli_sans_ecraser_ceux_de_l_application():
    caddyfile = (DEPLOY / "edge" / "Caddyfile").read_text()
    site = _bloc_caddy(caddyfile, "(site)")
    inclusion = re.search(r"^\s*import entetes (\S+)$", site, re.M)
    site = site.replace(inclusion.group(), _bloc_caddy(caddyfile, "(entetes)").replace("{args[0]}", inclusion.group(1)))
    poses = dict(re.findall(r'^\s*header \?([A-Za-z-]+) "?([^"\n]*)"?$', site, re.M))
    attendus = {
        "Content-Security-Policy",
        "Cross-Origin-Resource-Policy",
        "Cross-Origin-Opener-Policy",
        "Permissions-Policy",
        "Referrer-Policy",
        "X-Content-Type-Options",
        "X-Frame-Options",
    }
    assert attendus <= set(poses)
    csp = [directive.strip() for directive in poses["Content-Security-Policy"].split(";")]
    assert {"default-src 'none'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'"} <= set(csp)
    assert poses["Cross-Origin-Resource-Policy"] == "same-origin"
    for nom in attendus:
        assert not re.search(r"^\s*header [>+]?" + nom + r"\b", site, re.M | re.I), nom


def test_les_copies_de_la_base_n_emportent_pas_les_copies_de_secours_des_messages():
    for script in ("backup/backup.sh", "host/update-images.sh"):
        appels = [ligne for ligne in (DEPLOY / script).read_text().splitlines() if "pg_dump" in ligne]
        assert appels, script
        for ligne in appels:
            assert "--exclude-table-data=public.relay_copies" in ligne, script


def _unite(nom):
    reglages = {}
    for ligne in (DEPLOY / "host" / nom).read_text().splitlines():
        if "=" in ligne and not ligne.startswith(("#", "[")):
            cle, valeur = ligne.split("=", 1)
            reglages.setdefault(cle, []).append(valeur)
    return reglages


def _duree_en_jours(valeur):
    nombre = re.fullmatch(r"(\d+)day", valeur)
    assert nombre, valeur
    return int(nombre.group(1))


def test_le_journal_systeme_ne_garde_rien_plus_de_sept_jours():
    journal = {cle: valeurs[-1] for cle, valeurs in _unite("journald.conf").items()}
    assert 2 * _duree_en_jours(journal["MaxFileSec"]) + _duree_en_jours(journal["MaxRetentionSec"]) <= 7


def test_docker_ne_produit_pas_de_vidage_memoire():
    limites = json.loads((DEPLOY / "host" / "daemon.json").read_text())["default-ulimits"]["core"]
    assert limites == {"Name": "core", "Hard": 0, "Soft": 0}


def test_le_pare_feu_borne_les_connexions_et_ferme_les_metadonnees_aux_conteneurs():
    regles = (DEPLOY / "host" / "firewall.nft").read_text()
    assert "udp dport 443" not in regles
    transfert = re.search(r"chain forward \{(.*?)\n\t\}", regles, re.S)
    assert transfert
    assert re.search(r"type filter hook forward priority -\d+; policy accept;", transfert.group(1))
    assert "ip daddr 169.254.0.0/16 drop" in transfert.group(1)
    for famille in ("ip saddr", "ip6 saddr and ffff:ffff:ffff:ffff::"):
        assert re.search(r"tcp dport \{ 80, 443 \} ct state new add @\w+ \{ " + famille + r" ct count over \d+ \} reject with tcp reset", regles)


def test_le_pare_feu_echoue_ferme_et_alerte():
    unite = _unite("veilix-firewall.service")
    assert unite["ExecStart"] == ["/usr/sbin/nft -f /etc/veilix/firewall.nft"]
    assert unite["ExecStartPre"] == ["/usr/sbin/nft -c -f /etc/veilix/firewall.nft"]
    assert "ExecStop" not in unite
    assert unite["OnFailure"] == ["veilix-alerte@%n.service"]
    assert unite["CapabilityBoundingSet"] == ["CAP_NET_ADMIN"]
    assert unite["ProtectSystem"] == ["strict"]
    assert unite["NoNewPrivileges"] == ["yes"]
    alerte = _unite("veilix-alerte@.service")
    assert "network-online.target" in alerte["After"][0].split()
    assert alerte["EnvironmentFile"] == ["/etc/veilix/alerte.env"]


def test_les_services_de_l_hote_sont_confines():
    for nom, systeme in (("veilix-backup.service", "strict"), ("veilix-update.service", "full")):
        unite = _unite(nom)
        assert unite["ProtectSystem"] == [systeme], nom
        for cle in ("NoNewPrivileges", "PrivateTmp", "ProtectKernelTunables", "ProtectKernelModules", "ProtectControlGroups", "RestrictSUIDSGID", "LockPersonality"):
            assert unite.get(cle) == ["yes"], (nom, cle)
    assert _unite("veilix-backup.service")["ProtectHome"] == ["read-only"]
    for nom in ("veilix-backup.service", "veilix-update.service"):
        assert {"BASH_ENV", "ENV"} <= set(" ".join(_unite(nom).get("UnsetEnvironment", [])).split()), nom


def test_la_mise_a_jour_ne_tire_que_du_code_verifie():
    unite = _unite("veilix-update.service")
    assert unite["ExecStartPre"] == ["/opt/veilix/deploy/host/pull-code.sh"]
    script = (DEPLOY / "host" / "pull-code.sh").read_text()
    assert "gpg.minTrustLevel=fully" in script
    assert "--ff-only" in script
    assert "setpriv" in script
    assert 'rev-list "$current..$target"' in script


def test_la_memoire_de_caddy_couvre_les_connexions_http1_admises_par_adresse():
    pare_feu = (DEPLOY / "host" / "firewall.nft").read_text()
    compose = (DEPLOY / "edge" / "compose.yml").read_text()
    limites = {int(valeur) for valeur in re.findall(r"ct count over (\d+)", pare_feu)}
    memoire = int(re.search(r"mem_limit: \$\{MEM_CADDY:-(\d+)m\}", compose).group(1))
    assert len(limites) == 1
    assert limites.pop() * (0.15 + 0.5) < memoire
    assert int(re.search(r"GOMEMLIMIT_CADDY:-(\d+)MiB", compose).group(1)) < memoire


def test_http2_est_coupe_au_demarrage_quand_le_temoin_existe():
    compose = (DEPLOY / "edge" / "compose.yml").read_text()
    demarrage = (DEPLOY / "edge" / "demarrer.sh").read_text()
    bordure = (DEPLOY / "host" / "bordure.sh").read_text()
    service = (DEPLOY / "host" / "veilix-bordure.service").read_text()
    assert 'command: ["sh", "/etc/caddy/demarrer.sh"]' in compose
    assert "- /var/lib/veilix-bordure:/etc/caddy/bordure:ro\n" in compose
    assert "- ./demarrer.sh:/etc/caddy/demarrer.sh:ro\n" in compose
    assert "[ -e /etc/caddy/bordure/http1 ]" in demarrage and "export EDGE_PROTOCOLS=h1\n" in demarrage
    assert 'etat="${VEILIX_BORDURE_ETAT:-/var/lib/veilix-bordure}"' in bordure and 'temoin="$etat/http1"' in bordure
    assert "ExecStart=/usr/local/sbin/veilix-bordure surveiller\n" in service and "Restart=always\n" in service


def test_une_variable_vide_de_caddy_reprend_sa_valeur_fermee():
    compose = (DEPLOY / "edge" / "compose.yml").read_text()
    caddyfile = (DEPLOY / "edge" / "Caddyfile").read_text()
    exemple = (DEPLOY / "edge" / "env.example").read_text()
    for nom in ("STAGING_ALLOWED_IPS", "ADMIN_ALLOWED_IPS", "MTA_STS_SITES"):
        assert f"{nom}=\n" in exemple
        defaut = re.search(r"\{\$" + nom + r":([^}]+)\}", caddyfile).group(1)
        assert f"- {nom}=${{{nom}:-{defaut}}}\n" in compose
