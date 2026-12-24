import io
import time
import zipfile
import zlib
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException

from app.core import config, rate_limit
from app.services import api_token_service, pdf_text, privacy, smtp_inbound, stalwart_service
from tests.conftest import entetes, inscrire

ADRESSE = "camille.titulaire@example.com"


def _png(nom, contenu):
    bloc = lambda type_, donnees: len(donnees).to_bytes(4) + type_ + donnees + zlib.crc32(type_ + donnees).to_bytes(4)
    entete = (1).to_bytes(4) + (1).to_bytes(4) + bytes((8, 2, 0, 0, 0))
    return b"\x89PNG\r\n\x1a\n" + bloc(b"IHDR", entete) + bloc(nom, contenu) + bloc(b"IDAT", zlib.compress(b"\x00" * 4)) + bloc(b"IEND", b"")


@pytest.mark.parametrize("nom, avant, encodage", [
    (b"zTXt", b"Author\x00\x00", "latin-1"),
    (b"iTXt", b"Author\x00\x01\x00fr\x00Auteur\x00", "utf-8"),
    (b"iCCP", b"profil\x00\x00", "utf-16-be"),
])
def test_adresse_dans_les_metadonnees_compressees_d_un_png(nom, avant, encodage):
    lecteur = privacy.Scrubber({ADRESSE: "alias@alias.veilix-tests.fr"})
    image = _png(nom, avant + zlib.compress(f"Photo de {ADRESSE}".encode(encodage)))
    assert lecteur.assess(image) == privacy.REVEALS
    assert lecteur.assess(_png(nom, avant + zlib.compress(b"Photo de vacances"))) is None


def test_metadonnees_d_un_png_bornees():
    lecteur = privacy.Scrubber({ADRESSE: "alias@alias.veilix-tests.fr"})
    assert lecteur.assess(_png(b"zTXt", b"a\x00\x00" + zlib.compress(b"\x00" * 200_000_000))) == privacy.UNVERIFIABLE


def _corrompu():
    flux = zlib.compressobj(9)
    return flux.compress(b"\x00" * 20_000_000) + flux.flush(zlib.Z_SYNC_FLUSH) + b"\xff" * 8


def _png_repete(bloc, taille=2_000_000, fin=b""):
    return b"\x89PNG\r\n\x1a\n" + bloc * (taille // len(bloc)) + fin


def _pdf_repete(contenu, taille=2_000_000):
    flux = b"<< >> stream\n" + contenu + b"\nendstream\n"
    return b"%PDF-1.7\n" + flux * (taille // len(flux))


@pytest.mark.parametrize("fabrique", [
    lambda: _png_repete(b"\xff\xff\xff\xffiTXt"),
    lambda: _png_repete(b"\xff\xff\xff\xffzTXt"),
    lambda: _png_repete(b"\xff\xff\xff\xffiCCP"),
    lambda: _png_repete(b"\xff\xff\xff\xffzTXta\x00\x00" + zlib.compress(b"")),
    lambda: _png_repete(b"\xff\xff\xff\xffzTXta\x00\x00", 1_000_000, b"\x78\x01" + b"\x00\x00\x00\xff\xff" * 200_000),
    lambda: _png_repete((len(_corrompu()) + 3).to_bytes(4) + b"zTXta\x00\x00" + _corrompu()),
    lambda: _pdf_repete(_corrompu()),
], ids=["itxt", "ztxt", "iccp", "flux-vide", "blocs-vides", "png-corrompu", "pdf-corrompu"])
def test_piece_repetitive_lue_en_temps_borne(fabrique):
    piece = fabrique()
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as contenu:
        contenu.writestr("a", piece)
    lecteur = privacy.Scrubber({ADRESSE: "alias@alias.veilix-tests.fr"})
    depart = time.process_time()
    assert lecteur.assess(piece) == privacy.UNVERIFIABLE
    assert lecteur.assess(archive.getvalue()) == privacy.UNVERIFIABLE
    assert time.process_time() - depart < 3


def test_metadonnees_non_compressees_et_tronquees_d_un_png():
    lecteur = privacy.Scrubber({ADRESSE: "alias@alias.veilix-tests.fr"})
    assert lecteur.assess(_png(b"iTXt", b"XML:com.adobe.xmp\x00\x00\x00\x00\x00<x:xmpmeta/>")) is None
    assert lecteur.assess(_png(b"iTXt", b"Author\x00\x01\x00fr")) is None
    image = _png(b"zTXt", b"Author\x00\x00" + zlib.compress(f"Photo de {ADRESSE}".encode()))
    assert lecteur.assess(image[:image.index(b"IDAT") - 8]) == privacy.REVEALS


def _pdf(table, codes):
    flux = lambda contenu: b"<< /Length %d >> stream\n" % len(contenu) + contenu + b"\nendstream\n"
    return b"%PDF-1.7\n" + flux(table) + flux(b"BT <" + codes.hex().encode() + b"> Tj ET") + b"%%EOF"


def test_table_pdf_melant_codes_d_un_et_deux_octets():
    table = [b"begincmap 2 begincodespacerange <00> <7F> <8000> <FFFF> endcodespacerange beginbfchar"]
    codes = b""
    for rang, lettre in enumerate(ADRESSE):
        code = bytes((rang + 1,)) if rang % 3 else (0x8000 + rang).to_bytes(2)
        table.append(b"<%s> <%s>" % (code.hex().encode(), lettre.encode("utf-16-be").hex().encode()))
        codes += code
    fichier = _pdf(b" ".join([*table, b"endbfchar endcmap"]), codes)
    lecteur = privacy.Scrubber({ADRESSE: "alias@alias.veilix-tests.fr"})
    assert lecteur.assess(fichier) == privacy.REVEALS
    [(un, _), (deux, _), (simples, _)] = pdf_text.parse_cmap(b" ".join(table), [10**9], [10**6])
    assert (un, deux, simples) == (1, 2, bytes(range(0x80)))


def test_codes_pdf_dans_la_plage_des_paires_utf16():
    table = [b"begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange beginbfchar"]
    codes = b""
    for rang, lettre in enumerate(ADRESSE):
        code = ((0xDC00 if rang % 2 else 0xD800) + rang).to_bytes(2)
        table.append(b"<%s> <%s>" % (code.hex().encode(), lettre.encode("utf-16-be").hex().encode()))
        codes += code
    fichier = _pdf(b" ".join([*table, b"endbfchar endcmap"]), codes)
    assert privacy.Scrubber({ADRESSE: "alias@alias.veilix-tests.fr"}).assess(fichier) == privacy.REVEALS


def test_cles_d_api_expirees_supprimees_apres_trente_jours(client, db):
    from app.models.api_token import ApiToken

    cle = inscrire(client, plan="pack")
    for nom in ("active", "expiree", "ancienne"):
        assert client.post("/api-tokens", headers=entetes(cle), json={"name": nom}).status_code == 200
    maintenant = datetime.now(timezone.utc).replace(tzinfo=None)
    for nom, jours in (("expiree", 5), ("ancienne", 31)):
        db.query(ApiToken).filter(ApiToken.name == nom).update({ApiToken.expires_at: maintenant - timedelta(days=jours)})
    db.commit()
    assert api_token_service.purge_expired() == 1
    assert {jeton["name"] for jeton in client.get("/api-tokens", headers=entetes(cle)).json()} == {"active", "expiree"}


def test_envois_signes_plafonnes_sans_toucher_aux_autres(client, monkeypatch):
    def envoyer(compte, fois):
        return sum(stalwart_service._signed_reservations(compte) is not None for _ in range(fois))

    monkeypatch.setattr(config, "DIRECT_SEND_LIMIT_PER_HOUR", 300)
    assert envoyer(1, 200) == 78
    assert envoyer(2, 200) == 28
    assert [envoyer(compte, 5) for compte in range(3, 17)] == [3] * 14
    assert 78 + 28 + 14 * 3 <= 150
    assert stalwart_service._direct_reservations("alias@alias.veilix-tests.fr", "boite@exemple.fr") is not None
    monkeypatch.setattr(config, "DIRECT_SEND_LIMIT_PER_HOUR", 0)
    assert stalwart_service._signed_reservations(1) is None


def test_message_qui_interrompt_l_api_ecarte_apres_trois_essais(client, monkeypatch):
    class Arret(BaseException):
        pass

    traites = []

    def interrompre(*_):
        traites.append(1)
        raise Arret()

    monkeypatch.setattr(smtp_inbound, "_deliver_once", interrompre)
    monkeypatch.setattr(smtp_inbound, "_settle", lambda *_: None)
    for _ in range(3):
        with pytest.raises(Arret):
            smtp_inbound.deliver("a@exemple.org", ["b@alias.fr"], b"piege")
    assert smtp_inbound.deliver("a@exemple.org", ["b@alias.fr"], b"piege") is False
    assert len(traites) == 3
    with pytest.raises(Arret):
        smtp_inbound.deliver("a@exemple.org", ["autre@alias.fr"], b"piege")


def test_message_differe_autant_de_fois_que_necessaire(client, monkeypatch):
    monkeypatch.setattr(smtp_inbound, "_deliver_once", lambda *_: True)
    assert all(smtp_inbound.deliver("a@exemple.org", ["b@alias.fr"], b"normal") for _ in range(8))
    assert rate_limit.count(smtp_inbound.ATTEMPT_SCOPE, "", 3600) == 0


def test_passerelle_lue_dans_les_routes(tmp_path, monkeypatch):
    routes = tmp_path / "route"
    routes.write_text("Iface\tDestination\tGateway\tFlags\neth1\t000013AC\t00000000\t0001\neth0\t00000000\t010012AC\t0003\n")
    monkeypatch.setattr(config, "ROUTES_FILE", str(routes))
    assert [str(reseau) for reseau in config.parse_networks("127.0.0.0/8, passerelle")] == ["127.0.0.0/8", "172.18.0.1/32"]
    routes.write_text("Iface\tDestination\tGateway\tFlags\n")
    with pytest.raises(RuntimeError):
        config.parse_networks("passerelle")


def _indisponible(*_):
    raise HTTPException(status_code=503, detail="indisponible")


def _abandonner(monkeypatch, destinataires, expediteur="a@exemple.org", differe=False, brut=b"piege"):
    reserver = rate_limit.reserve
    with monkeypatch.context() as epuise:
        epuise.setattr(rate_limit, "reserve", lambda scope, *reste: None if scope == smtp_inbound.ATTEMPT_SCOPE else reserver(scope, *reste))
        assert smtp_inbound.deliver(expediteur, destinataires, brut) is differe


def _reponse_authentifiee():
    domaine = ADRESSE.partition("@")[2]
    verdict = f"Authentication-Results: mx.veilix-tests.fr; spf=pass smtp.mailfrom={ADRESSE}; dmarc=pass header.from={domaine}"
    return f"{verdict}\r\nFrom: {ADRESSE}\r\nSubject: Re\r\n\r\npiege".encode()


def test_message_abandonne_le_titulaire_est_prevenu(client, emails, db, monkeypatch):
    from app.models.alias import Alias
    from app.models.destination import DestinationVerification
    from app.services import reply_service, sender_block_service

    cle = inscrire(client)
    adresse = client.post("/alias", headers=entetes(cle), json={"destination_email": ADRESSE}).json()["alias_email"]
    db.query(DestinationVerification).update({DestinationVerification.verified_at: datetime(2026, 1, 1)})
    db.query(Alias).update({Alias.status: "active"})
    db.commit()
    alias = db.query(Alias).one()
    reponse = reply_service.reply_address(db, alias, "banque@exemple.org")
    db.commit()
    emails.clear()
    _abandonner(monkeypatch, [adresse, adresse, "inconnu@alias.veilix-tests.fr", "contact@veilix-tests.fr"])
    assert [(e["to"], "pas pu être remis" in e["subject"]) for e in emails] == [(ADRESSE, True)]
    db.expire_all()
    assert db.query(Alias).one().undelivered_count == 1
    emails.clear()
    _abandonner(monkeypatch, [reponse])
    assert emails == []
    _abandonner(monkeypatch, [reponse], ADRESSE)
    assert emails == []
    monkeypatch.setattr(config, "STALWART_AUTHSERV_ID", "mx.veilix-tests.fr")
    _abandonner(monkeypatch, [reponse], ADRESSE, brut=_reponse_authentifiee())
    assert [e["to"] for e in emails] == [ADRESSE]
    assert "banque@exemple.org" in emails[0]["text"]
    sender_block_service.add_block(db, db.query(Alias).one(), "a@exemple.org")
    emails.clear()
    _abandonner(monkeypatch, [adresse])
    assert emails == []
    with monkeypatch.context() as panne:
        panne.setattr(smtp_inbound.inbound_service, "destination_of", _indisponible)
        _abandonner(panne, [adresse], "b@exemple.org", differe=True)
    db.query(Alias).update({Alias.status: "disabled"})
    db.commit()
    emails.clear()
    _abandonner(monkeypatch, [adresse])
    assert emails == []
    _abandonner(monkeypatch, [adresse, reponse], ADRESSE, brut=_reponse_authentifiee())
    assert emails == []
