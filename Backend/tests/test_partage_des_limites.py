import pytest

from app.core import config, rate_limit
from app.services import inbound_service, stalwart_service
from tests.outils_stalwart import ADRESSE_REELLE, creer_alias, livraison, livrer, message_brut
from tests.test_stalwart import alias, client_stalwart, smtp, stalwart, transferer

__all__ = ["alias", "client_stalwart", "smtp", "stalwart"]

ACCEPTE = 250
DIFFERE = 451
SUJET_DE_VOLUME = "Votre alias Veilix reçoit un volume inhabituel de messages"


def _resultats(adresse: str) -> str:
    domaine = adresse.split("@")[1]
    return f"dkim=pass header.d={domaine} header.s=s1; spf=pass smtp.mailfrom={adresse}; dmarc=pass header.from={domaine}"


def _envoyer(smtp, alias, adresse, numero=0, **champs):
    brut = message_brut(alias["alias_email"], expediteur=adresse, sujet=f"Essai {numero}", message_id=f"<{numero}-{adresse}>", **champs)
    return livrer(smtp, livraison(alias["alias_email"], brut, resultats=_resultats(adresse))).code


def _avis(faux) -> list:
    return [remise for remise in faux.envoyes_a(ADRESSE_REELLE) if remise.message["Subject"] == SUJET_DE_VOLUME]


def test_plusieurs_expediteurs_bavards_ne_bloquent_pas_un_nouvel_expediteur(client_stalwart, stalwart, alias, smtp):
    bavards = [f"{nom}@{domaine}" for nom in ("un", "deux") for domaine in ("gmail.com", "promo.example", "rafale.example")]
    for adresse in bavards:
        for numero in range(20):
            _envoyer(smtp, alias, adresse, numero)
    assert len(stalwart.envoyes_a(ADRESSE_REELLE)) <= config.FORWARD_LIMIT_PER_ALIAS_HOUR + 1
    assert transferer(smtp, alias).code == ACCEPTE
    assert _envoyer(smtp, alias, "marie.martin@gmail.com") == ACCEPTE
    assert stalwart.envoyes_a(ADRESSE_REELLE)[-1].message["Subject"] == "Essai 0"


def test_plafond_du_jour_laisse_passer_un_nouvel_expediteur(client_stalwart, stalwart, alias, smtp, monkeypatch):
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_ALIAS_DAY", 12)
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_KEY_DAY", 30)
    for adresse in ("a@un.example", "a@deux.example"):
        for numero in range(12):
            _envoyer(smtp, alias, adresse, numero)
    autre = creer_alias(client_stalwart, stalwart, cle=alias["cle"])
    assert transferer(smtp, autre).code == ACCEPTE


@pytest.mark.parametrize("plafond", [1, 2, 5, 9])
def test_plafond_global_d_un_alias_jamais_depasse(client_stalwart, stalwart, alias, smtp, monkeypatch, plafond):
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_ALIAS_HOUR", plafond)
    avant = len(stalwart.remises)
    for numero in range(plafond + 4):
        _envoyer(smtp, alias, f"contact@site-{numero}.example", numero)
        _envoyer(smtp, alias, "contact@bavard.example", numero)
    transferes = [remise for remise in stalwart.remises[avant:] if remise.message["Subject"] != SUJET_DE_VOLUME]
    assert len(transferes) <= plafond


def test_expediteur_bavard_ne_garde_qu_un_nombre_limite_de_gros_messages_en_attente(client_stalwart, stalwart, alias, smtp, monkeypatch):
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_SENDER_HOUR", 1)
    gros = [("gros.txt", b"a" * (inbound_service.WAITING_LARGE_BYTES + 1), "text/plain")]
    assert _envoyer(smtp, alias, "contact@bavard.example", 0) == ACCEPTE
    codes = [_envoyer(smtp, alias, "contact@bavard.example", numero, pieces=gros) for numero in range(1, inbound_service.WAITING_LARGE_PER_DAY + 4)]
    assert codes == [DIFFERE] * inbound_service.WAITING_LARGE_PER_DAY + [ACCEPTE] * 3
    assert len(_avis(stalwart)) == 1
    assert len(stalwart.envoyes_a(ADRESSE_REELLE)) == 2
    assert _envoyer(smtp, alias, "contact@bavard.example", 99) == DIFFERE


def test_nouvel_essai_du_meme_message_ne_compte_qu_une_fois(client_stalwart, stalwart, alias, smtp, monkeypatch):
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_ALIAS_HOUR", 1)
    monkeypatch.setattr(inbound_service, "WAITING_SMALL_PER_DAY", 1)
    adresse = "contact@bavard.example"
    assert _envoyer(smtp, alias, adresse) == ACCEPTE
    requete = livraison(alias["alias_email"], message_brut(alias["alias_email"], expediteur=adresse, message_id="<attente@bavard.example>"), resultats=_resultats(adresse))
    assert [livrer(smtp, requete).code for _ in range(4)] == [DIFFERE] * 4
    assert _envoyer(smtp, alias, adresse, 7) == ACCEPTE


def test_petits_messages_en_attente_bornes(client_stalwart, stalwart, alias, smtp, monkeypatch):
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_ALIAS_HOUR", 1)
    monkeypatch.setattr(inbound_service, "WAITING_SMALL_PER_DAY", 2)
    codes = [_envoyer(smtp, alias, "contact@bavard.example", numero) for numero in range(5)]
    assert codes == [ACCEPTE, DIFFERE, DIFFERE, ACCEPTE, ACCEPTE]
    assert len(_avis(stalwart)) == 1


def test_attente_du_service_direct_bornee(client_stalwart, stalwart, alias, smtp, monkeypatch):
    def plein(*args, **kwargs):
        raise stalwart_service.DirectLimit()

    monkeypatch.setattr(inbound_service, "_relay", plein)
    monkeypatch.setattr(inbound_service, "WAITING_SMALL_PER_DAY", 2)
    codes = [_envoyer(smtp, alias, "contact@bavard.example", numero) for numero in range(4)]
    assert codes == [DIFFERE, DIFFERE, ACCEPTE, ACCEPTE]
    assert len(_avis(stalwart)) == 1


def test_reponses_au_dela_de_l_attente_signalees_au_titulaire(client_stalwart, stalwart, alias, smtp, monkeypatch):
    transferer(smtp, alias)
    retour = stalwart.remises[-1].message["Reply-To"]
    monkeypatch.setattr(config, "REPLY_LIMIT_PER_KEY_HOUR", 1)
    monkeypatch.setattr(inbound_service, "WAITING_SMALL_PER_DAY", 1)
    codes = []
    for numero in range(4):
        brut = message_brut(retour, expediteur=ADRESSE_REELLE, sujet="Re", message_id=f"<reponse-{numero}@example.com>")
        codes.append(livrer(smtp, livraison(retour, brut, resultats=_resultats(ADRESSE_REELLE))).code)
    assert codes == [ACCEPTE, DIFFERE, ACCEPTE, ACCEPTE]
    assert len(stalwart.envoyes_a("jean.dupont@exemple.org")) == 1
    assert len(_avis(stalwart)) == 1


def test_meme_identifiant_ne_donne_pas_une_attente_sans_limite(client_stalwart, stalwart, alias, smtp, monkeypatch):
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_ALIAS_HOUR", 1)
    monkeypatch.setattr(inbound_service, "WAITING_SMALL_PER_DAY", 2)
    adresse = "contact@bavard.example"
    assert _envoyer(smtp, alias, adresse) == ACCEPTE
    codes = []
    for numero in range(5):
        brut = message_brut(alias["alias_email"], expediteur=adresse, texte=f"Contenu {numero}", message_id="<toujours-le-meme@bavard.example>")
        codes.append(livrer(smtp, livraison(alias["alias_email"], brut, resultats=_resultats(adresse))).code)
    assert codes == [DIFFERE, DIFFERE, ACCEPTE, ACCEPTE, ACCEPTE]


def test_attente_totale_d_un_compte_bornee(client_stalwart, stalwart, alias, smtp, monkeypatch):
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_ALIAS_HOUR", 1)
    monkeypatch.setattr(inbound_service, "WAITING_SMALL_PER_DAY", 1)
    monkeypatch.setattr(inbound_service, "WAITING_SENDERS_PER_OWNER", 3)
    codes = [_envoyer(smtp, alias, f"contact@site-{numero}.example", numero) for numero in range(6)]
    assert codes == [ACCEPTE, DIFFERE, DIFFERE, DIFFERE, ACCEPTE, ACCEPTE]


def test_saturation_generale_du_service_ne_perd_aucun_message(client_stalwart, stalwart, alias, smtp, monkeypatch):
    def sature(*args, **kwargs):
        raise stalwart_service.DirectLimit(own=False)

    monkeypatch.setattr(inbound_service, "_relay", sature)
    monkeypatch.setattr(inbound_service, "WAITING_SMALL_PER_DAY", 1)
    assert [_envoyer(smtp, alias, "contact@bavard.example", numero) for numero in range(4)] == [DIFFERE] * 4
    assert _avis(stalwart) == []


def test_part_directe_epuisee_distinguee_de_la_saturation_generale(client_stalwart, monkeypatch):
    monkeypatch.setattr(config, "DIRECT_SEND_LIMIT_PER_HOUR", 100)
    origine, boite = "a@alias.veilix-tests.fr", "x@outlook.com"
    assert not stalwart_service._own_share_spent(None, origine, boite)
    while stalwart_service._direct_reservations(origine, boite):
        pass
    assert stalwart_service._own_share_spent(None, origine, boite)
    assert not stalwart_service._own_share_spent(None, "b@alias.veilix-tests.fr", "y@outlook.com")


def test_noms_des_compteurs_tiennent_dans_la_table():
    for portee in (*rate_limit.ACCOUNT_SCOPES, *rate_limit.ADDRESS_SCOPES):
        assert len(rate_limit._bucket(portee, "1")) <= 64
