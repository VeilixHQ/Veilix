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
    premiere = routes["0"]
    assert premiere == {"if": "(source == 'dsn' || source == 'report') && !is_local_domain(rcpt_domain)", "then": "'local'"}
    assert sorted(routes, key=int) == [str(i) for i in range(len(routes))]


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


def test_le_planning_des_files_reste_la_derniere_ligne_du_plan():
    assert _operations_du_plan()[-1]["object"] == "MtaDeliverySchedule"
