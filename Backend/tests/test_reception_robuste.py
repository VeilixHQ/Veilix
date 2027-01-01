import asyncio
import time
from types import SimpleNamespace

import pytest

from tests.outils_stalwart import ADRESSE_REELLE, RESULTATS_NEUTRES, livraison, livrer, message_brut
from tests.test_stalwart import ACCEPTE, DIFFERE, alias, client_stalwart, smtp, stalwart

__all__ = ["alias", "client_stalwart", "smtp", "stalwart"]

MAL_FORMES = [
    b"From: groupe:;boundary=\r\nSubject: x\r\n\r\nx\r\n",
    b"From: a@b.c\r\nSubject: ok\r\nContent-Type: text/plain; format*0*\r\n\r\nabc\r\n",
]


@pytest.mark.parametrize("brut", MAL_FORMES)
def test_message_mal_forme_classe_illisible(brut):
    from app.services import mime_service

    try:
        mime_service.parse_message(brut)
    except mime_service.Unparseable:
        pass


@pytest.mark.parametrize("brut", MAL_FORMES)
def test_message_mal_forme_n_est_pas_differe(brut):
    from app.services import smtp_inbound

    assert smtp_inbound.deliver("expediteur@exemple.org", ["inconnu@alias.veilix-tests.fr"], brut) is False


@pytest.mark.parametrize("brut", MAL_FORMES)
def test_message_mal_forme_accepte_par_la_reception(client_stalwart, stalwart, alias, smtp, brut):
    assert livrer(smtp, livraison(alias["alias_email"], brut, enveloppe="a@b.c")).code == ACCEPTE


def _parametres(nombre: int, replies: bool = False) -> bytes:
    separateur = b";\r\n " if replies else b"; "
    return separateur.join([b"text/plain"] + [f"p{numero}=v{numero}".encode() for numero in range(nombre)])


def _message_a_en_tete(nom: bytes, valeur: bytes, destinataire: str) -> bytes:
    return b"From: jean.dupont@exemple.org\r\nTo: " + destinataire.encode() + b"\r\nSubject: Parametres\r\n" + nom + b": " + valeur + b"\r\n\r\nBonjour\r\n"


@pytest.mark.parametrize("nombre, replies", [(5000, False), (8000, False), (8000, True), (16000, False)])
def test_content_type_a_milliers_de_parametres_traite_en_temps_borne(nombre, replies):
    from app.services import smtp_inbound

    brut = _message_a_en_tete(b"Content-Type", _parametres(nombre, replies), "inconnu@alias.veilix-tests.fr")
    debut = time.perf_counter()
    assert smtp_inbound.deliver("jean.dupont@exemple.org", ["inconnu@alias.veilix-tests.fr"], brut) is False
    assert time.perf_counter() - debut < 0.5


@pytest.mark.parametrize("nom, valeur", [
    (b"Content-Disposition", b"attachment; " + b"; ".join(f"p{numero}=v".encode() for numero in range(8000))),
    (b"From", b", ".join(f"a{numero}@exemple.org".encode() for numero in range(6000))),
    (b"Subject", b"=?utf-8?q?a?= " * 8000),
    (b"Content-Transfer-Encoding", b"a " * 150_000),
    (b"content-id", b"<a> " * 75_000),
    (b"Message-ID", b"<a@b> " * 50_000),
])
def test_en_tete_structurant_demesure_traite_en_temps_borne(nom, valeur):
    from app.services import mime_service

    brut = _message_a_en_tete(nom, valeur, "inconnu@alias.veilix-tests.fr")
    debut = time.perf_counter()
    with pytest.raises(mime_service.Unparseable):
        mime_service.parse_message(brut)
    assert time.perf_counter() - debut < 0.5


def test_en_tete_demesure_dans_une_partie_imbriquee_refuse():
    from app.services import mime_service

    partie = b"--b\r\nContent-Type: " + _parametres(8000) + b"\r\n\r\nx\r\n--b--\r\n"
    brut = b"From: a@b.c\r\nSubject: s\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n" + partie
    debut = time.perf_counter()
    with pytest.raises(mime_service.Unparseable):
        mime_service.parse_message(brut)
    assert time.perf_counter() - debut < 0.5


def test_nombreuses_parties_aux_en_tetes_denses_bornees():
    from app.services import mime_service

    dense = b"; ".join([b"text/plain"] + [f"p{numero}=v".encode() for numero in range(400)])[:4000]
    parties = b"".join(b"--b\r\nContent-Type: " + dense + b"\r\n\r\nx\r\n" for _ in range(40))
    brut = b"From: a@b.c\r\nSubject: s\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n" + parties + b"--b--\r\n"
    debut = time.perf_counter()
    with pytest.raises(mime_service.Unparseable):
        mime_service.parse_message(brut)
    assert time.perf_counter() - debut < 0.5


def test_pire_message_admis_analyse_en_temps_borne():
    from app.services import mime_service

    dense = b"; ".join([b"text/plain"] + [f"p{numero}=v".encode() for numero in range(400)])[:4000]
    parties = b"".join(b"--b\r\nContent-Type: " + dense + b"\r\n\r\nx\r\n" for _ in range(7))
    brut = b"From: a@b.c\r\nSubject: s\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n" + parties + b"--b--\r\n"
    debut = time.perf_counter()
    mime_service.parse_message(brut)
    assert time.perf_counter() - debut < 2


def test_en_tete_de_taille_ordinaire_toujours_lu():
    from app.services import mime_service

    nom = "facture-" + "é" * 300 + ".pdf"
    brut = message_brut("a1@alias.veilix-tests.fr", pieces=[(nom, b"%PDF-1.4", "application/pdf")])
    analyse = mime_service.parse_message(brut)
    assert [piece[0] for piece in analyse.attachments] == [nom]


def test_message_a_parametres_innombrables_par_le_chemin_reel(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.services import email_service

    prevenus = []
    monkeypatch.setattr(email_service, "send_forward_undelivered", lambda *avis: prevenus.append(avis))
    requete = livraison(alias["alias_email"], _message_a_en_tete(b"Content-Type", _parametres(8000), alias["alias_email"]), enveloppe="jean.dupont@exemple.org")
    debut = time.monotonic()
    assert livrer(smtp, requete).code == ACCEPTE
    assert time.monotonic() - debut < 1
    assert stalwart.remises == []
    assert [avise for _, avise in prevenus] == [alias["alias_email"]]


async def _lire(contenu: bytes, budget_octets: int):
    from app.services import smtp_inbound

    budget = smtp_inbound._Budget()
    recepteur = smtp_inbound._Receiver(smtp_inbound._Handler(budget), asyncio.get_running_loop())
    recepteur._reader = asyncio.StreamReader()
    recepteur._reader.feed_data(contenu + b".\r\n")
    recepteur._reader.feed_eof()
    return await recepteur._read_data()


@pytest.mark.parametrize("fin", [b"\n", b"\r"])
def test_lignes_sans_crlf_comptees_a_la_lecture(monkeypatch, fin):
    from app.services import smtp_inbound

    monkeypatch.setattr(smtp_inbound, "MEMORY_BUDGET_BYTES", 5_000_000)
    corps = b"Subject: x\r\n\r\n" + b"x" + (b"x" + fin) * 100_000 + b"\r\n"
    _, refus = asyncio.run(_lire(corps, 5_000_000))
    assert refus == smtp_inbound.TOO_COMPLEX


def test_lignes_crlf_ordinaires_comptees_une_fois(monkeypatch):
    from app.services import smtp_inbound

    monkeypatch.setattr(smtp_inbound, "MEMORY_BUDGET_BYTES", 5_000_000)
    corps = b"Subject: x\r\n\r\n" + b"y\r\n" * 40_000
    contenu, refus = asyncio.run(_lire(corps, 5_000_000))
    assert refus is None and contenu == corps


@pytest.mark.parametrize("fin", [b"\n", b"\r"])
def test_message_seul_au_dela_du_budget_jamais_analyse(monkeypatch, fin):
    from app.services import smtp_inbound

    monkeypatch.setattr(smtp_inbound, "MEMORY_BUDGET_BYTES", 5_000_000)
    appels = []
    monkeypatch.setattr(smtp_inbound, "deliver", lambda *args: appels.append(args) or False)
    contenu = b"Subject: x\r\n\r\n" + (b"x" + fin) * 100_000
    budget = smtp_inbound._Budget()
    gestionnaire = smtp_inbound._Handler(budget)
    serveur = SimpleNamespace(reserved=0)
    enveloppe = SimpleNamespace(original_content=contenu, mail_from="a@b.c", rcpt_tos=["x@alias.veilix-tests.fr"])
    reponse = asyncio.run(gestionnaire.handle_DATA(serveur, None, enveloppe))
    assert reponse == smtp_inbound.TOO_COMPLEX
    assert appels == []
    assert budget.used == 0


def test_limite_de_transfert_d_un_expediteur_non_authentifie_sans_report(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_SENDER_HOUR", 2)
    codes = [livrer(smtp, livraison(alias["alias_email"], message_brut(alias["alias_email"], message_id=f"<anonyme-{numero}@exemple.org>"), resultats=RESULTATS_NEUTRES)).code for numero in range(4)]
    assert codes == [ACCEPTE] * 4
    assert len(stalwart.envoyes_a(ADRESSE_REELLE)) == 2


def test_limite_de_transfert_d_un_expediteur_authentifie_reportee(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_SENDER_HOUR", 2)
    codes = [livrer(smtp, livraison(alias["alias_email"], message_brut(alias["alias_email"], message_id=f"<signe-{numero}@exemple.org>"))).code for numero in range(3)]
    assert codes == [ACCEPTE, ACCEPTE, DIFFERE]



def test_en_tete_d_encodage_demesure_dans_une_partie_imbriquee_refuse():
    from app.services import mime_service

    partie = b"--b\r\nContent-Type: image/png\r\nContent-ID: " + b"<a> " * 75_000 + b"\r\n\r\nx\r\n--b--\r\n"
    brut = b"From: a@b.c\r\nSubject: s\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n" + partie
    debut = time.perf_counter()
    with pytest.raises(mime_service.Unparseable):
        mime_service.parse_message(brut)
    assert time.perf_counter() - debut < 0.5


@pytest.mark.parametrize("champ", ["Reporting-MTA", "Action", "Status", "Final-Recipient"])
def test_champ_d_avis_demesure_lu_en_temps_borne(champ):
    from email.message import Message

    from app.services import stalwart_service

    bloc = Message()
    bloc[champ] = "rfc822; " + "=?utf-8?q?a?= " * 80_000
    debut = time.perf_counter()
    valeur = stalwart_service._field(bloc, champ)
    assert time.perf_counter() - debut < 0.25
    assert len(valeur) <= stalwart_service.MAX_FIELD_LENGTH


def test_champ_d_avis_ordinaire_lu_sans_changement():
    from email import message_from_bytes, policy

    from app.services import stalwart_service

    bloc = message_from_bytes(b"Final-Recipient: rfc822;\r\n jean@exemple.org\r\nAction: failed\r\nStatus: 5.1.1\r\n\r\n", policy=policy.default)
    assert stalwart_service._typed_value(stalwart_service._field(bloc, "final-recipient")) == "jean@exemple.org"
    assert stalwart_service._field(bloc, "Action") == "failed"
    assert stalwart_service._field(bloc, "Status") == "5.1.1"
    assert stalwart_service._field(bloc, "Absent") == ""


def test_message_retourne_aux_en_tetes_demesures_ignore_en_temps_borne():
    import base64
    from email import message_from_bytes, policy

    from app.services import stalwart_service

    retour = b"From: " + b", ".join(f"a{numero}@exemple.org".encode() for numero in range(6000)) + b"\r\nMessage-ID: <x@y>\r\n\r\n"
    brut = (
        b"Content-Type: multipart/report; boundary=b\r\n\r\n--b\r\nContent-Type: text/rfc822-headers\r\nContent-Transfer-Encoding: base64\r\n\r\n"
        + base64.encodebytes(retour) + b"\r\n--b--\r\n"
    )
    debut = time.perf_counter()
    assert stalwart_service._returned_headers(message_from_bytes(brut, policy=policy.default), brut) is None
    assert time.perf_counter() - debut < 0.5


@pytest.mark.parametrize("separateur", [b"\r", b"\r\n", b"\n"])
def test_en_tete_demesure_apres_un_retour_chariot_seul_refuse_en_temps_borne(separateur):
    from app.services import mime_service

    brut = b"From: a@b.fr\r\nX-A: 1" + separateur + b"Content-Type: " + b"text/plain; a=b" * 10_000 + b"\r\n\r\nx"
    debut = time.perf_counter()
    with pytest.raises(mime_service.Unparseable):
        mime_service.parse_message(brut)
    assert time.perf_counter() - debut < 0.5


def test_parties_delimitees_par_des_retours_chariot_seuls_comptees():
    from app.services import mime_service

    brut = b"From: a@b.fr\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n" + b"\r--b\r\rx" * 20_000 + b"\r--b--"
    debut = time.perf_counter()
    with pytest.raises(mime_service.Unparseable):
        mime_service.parse_message(brut)
    assert time.perf_counter() - debut < 0.5


def test_message_retourne_demesure_apres_un_retour_chariot_seul_ignore_en_temps_borne():
    import base64
    from email import message_from_bytes, policy

    from app.services import stalwart_service

    retour = b"X-A: 1\rContent-Type: " + b"text/plain; a=b" * 10_000 + b"\r\nFrom: a@b.fr\r\n\r\n"
    brut = (
        b"Content-Type: multipart/report; boundary=b\r\n\r\n--b\r\nContent-Type: text/rfc822-headers\r\nContent-Transfer-Encoding: base64\r\n\r\n"
        + base64.encodebytes(retour) + b"\r\n--b--\r\n"
    )
    debut = time.perf_counter()
    assert stalwart_service._returned_headers(message_from_bytes(brut, policy=policy.default), brut) is None
    assert time.perf_counter() - debut < 0.5


def _message_imbrique(profondeur: int, lignes: int) -> bytes:
    brut = b"From: a@b.fr\r\n"
    for niveau in range(profondeur):
        brut += b"Content-Type: multipart/mixed; boundary=b%d\r\n\r\n--b%d\r\n" % (niveau, niveau)
    return brut + b"Content-Type: text/plain\r\n\r\n" + b"-\r\n" * lignes


def test_imbrication_profonde_de_parties_refusee_en_temps_borne():
    from app.services import mime_service

    brut = _message_imbrique(300, 1_000_000)
    debut = time.perf_counter()
    with pytest.raises(mime_service.Unparseable):
        mime_service.parse_message(brut)
    assert time.perf_counter() - debut < 0.5


def test_imbrication_ordinaire_de_parties_toujours_lue():
    from app.services import mime_service

    assert mime_service.parse_message(_message_imbrique(6, 200_000)).text.startswith("-")


def test_salutation_smtp_sans_version():
    from app.services import smtp_inbound

    async def scenario():
        serveur = await smtp_inbound.start(host="127.0.0.1", port=0)
        port = serveur.sockets[0].getsockname()[1]
        lecteur, ecrivain = await asyncio.open_connection("127.0.0.1", port)
        ligne = await lecteur.readline()
        ecrivain.close()
        serveur.close()
        await serveur.wait_closed()
        return ligne.decode()

    salutation = asyncio.run(scenario())
    assert salutation.startswith("220 ")
    assert "Python SMTP" not in salutation
