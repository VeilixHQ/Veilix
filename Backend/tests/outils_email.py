import base64
import json
import smtplib
from dataclasses import dataclass
from email import message_from_bytes, policy
from email.message import EmailMessage
from email.utils import formatdate, make_msgid, parseaddr

from tests.conftest import entetes, inscrire, jeton_de, lien_de_confirmation
from tests.outils_stalwart import FauxStalwart, Remise, livraison

CORRESPONDANT = "Jean Dupont <jean.dupont@exemple.org>"
ADRESSE_REELLE = "alice@example.com"
SPF_OK = [["Verdict-Spf", "Pass"]]
VERDICTS = {"verdict-spf", "verdict-dkim", "verdict-spam", "verdict-score"}
ENTETES_RECONSTRUITS = {"from", "to", "subject", "date", "mime-version", "content-type", "content-transfer-encoding"}
REFUS = (400, 413)


def _donnees(remise: Remise) -> tuple[dict, list]:
    message = remise.message
    donnees = {
        "to": remise.destinataires[0] if remise.destinataires else str(message.get("To", "")),
        "from": str(message.get("From", "")),
        "subject": str(message.get("Subject", "")),
    }
    texte = message.get_body(("plain",))
    html = message.get_body(("html",))
    donnees["text"] = texte.get_content() if texte is not None else ""
    if html is not None:
        donnees["html"] = html.get_content()
    for nom, valeur in message.items():
        if nom.lower() not in ("from", "to", "subject"):
            donnees.setdefault(f"h:{nom}", str(valeur))
    fichiers = [
        ("attachment", (partie.get_filename(), partie.get_payload(decode=True), partie.get_content_type()))
        for partie in message.iter_attachments()
    ]
    return donnees, fichiers


@dataclass
class Envoi:
    data: dict
    files: list
    brut: bytes
    enveloppe: str = ""

    @property
    def message(self):
        return message_from_bytes(self.brut, policy=policy.default)

    def parties_decodees(self) -> list[bytes]:
        return [partie.get_payload(decode=True) or b"" for partie in self.message.walk() if not partie.is_multipart()]

    def contient(self, fragment: str) -> bool:
        cible = fragment.lower().encode()
        return cible in self.brut.lower() or any(cible in partie.lower() for partie in self.parties_decodees())

    def piece(self, nom: str) -> bytes:
        for partie in self.message.iter_attachments():
            if partie.get_filename() == nom:
                return partie.get_payload(decode=True)
        raise AssertionError(f"pièce jointe absente : {nom}")


def panne_smtp(panne):
    if isinstance(panne, BaseException):
        return panne
    if panne in REFUS:
        return smtplib.SMTPDataError(550, b"refus simule")
    return smtplib.SMTPDataError(451, b"erreur simulee")


@dataclass
class FauxEnvois(FauxStalwart):
    appels: int = 0

    def connexion(self, hote, port, timeout=None, local_hostname=None):
        self.appels += 1
        self.pannes[:] = [panne_smtp(panne) for panne in self.pannes]
        return super().connexion(hote, port, timeout, local_hostname)

    @property
    def messages(self) -> list[Envoi]:
        return [Envoi(*_donnees(remise), remise.brut, remise.expediteur) for remise in self.remises]

    def vider(self) -> None:
        super().vider()
        self.appels = 0

    def envoyes_a(self, adresse: str) -> list[Envoi]:
        return [envoi for envoi in self.messages if parseaddr(envoi.data["to"])[1].lower() == adresse.lower()]


def creer_alias(client, envois: FauxEnvois, destination: str = ADRESSE_REELLE, cle: str | None = None) -> dict:
    cle = cle or inscrire(client)
    reponse = client.post("/alias", headers=entetes(cle), json={"destination_email": destination})
    assert reponse.status_code == 200, reponse.text
    alias = reponse.json()
    if alias["status"] == "pending":
        lien = lien_de_confirmation(envois.envoyes_a(destination)[-1].data)
        assert client.post("/destination/confirm", json={"token": jeton_de(lien)}).status_code == 200
    envois.vider()
    return {"cle": cle, **alias, "status": "active"}


@dataclass
class Reponse:
    status_code: int
    contenu: dict

    def json(self) -> dict:
        return self.contenu

    @property
    def text(self) -> str:
        return json.dumps(self.contenu, ensure_ascii=False)


INTERNES = {"verdict-spf": "x-veilix-spf", "verdict-dkim": "x-veilix-dkim", "verdict-spam": "x-veilix-spam-flag", "verdict-score": "x-veilix-spam-score"}


def internes(en_tetes) -> list[tuple[str, str]]:
    return [(INTERNES.get(nom.lower(), nom), valeur) for nom, valeur in en_tetes]


def _domaine_signe(valeur: str) -> str:
    for etiquette in valeur.split(";"):
        nom, _, contenu = etiquette.strip().partition("=")
        if nom.strip().lower() == "d":
            return "".join(contenu.split()).lower()
    return ""


def _resultats(verdicts: dict, signatures: list[str], enveloppe: str) -> str | None:
    if not verdicts:
        return None
    parties = []
    dkim = verdicts.get("verdict-dkim")
    if dkim:
        signees = [(_domaine_signe(valeur), "b=faux" in valeur) for valeur in signatures]
        signees = [(domaine, fausse) for domaine, fausse in signees if domaine]
        if dkim.lower() == "pass" and signees:
            parties += [f"dkim={'fail' if fausse else 'pass'} header.d={domaine}" for domaine, fausse in signees]
        else:
            parties.append(f"dkim={dkim.lower()}")
    spf = verdicts.get("verdict-spf")
    if spf:
        parties.append(f"spf={spf.lower()} smtp.mailfrom={enveloppe or 'inconnu@invalid'}")
    return "; ".join(parties) if parties else "dkim=none"


def _score(verdicts: dict) -> str | None:
    drapeau, score = verdicts.get("verdict-spam"), verdicts.get("verdict-score")
    if drapeau is None and score is None:
        return None
    etiquette = "Spam" if (drapeau or "").lower() == "yes" else "Ham"
    return f"{etiquette}, score={score}" if score is not None else etiquette


def _ajouter_piece(message: EmailMessage, nom: str, contenu: bytes, type_mime: str) -> None:
    principal, _, secondaire = (type_mime or "application/octet-stream").partition("/")
    if (principal, secondaire) == ("message", "rfc822"):
        message.add_attachment(message_from_bytes(contenu, policy=policy.SMTP), filename=nom)
        return
    if principal == "text":
        try:
            message.add_attachment(contenu.decode("utf-8"), subtype=secondaire or "plain", filename=nom)
            return
        except UnicodeDecodeError:
            principal, secondaire = "application", "octet-stream"
    message.add_attachment(contenu, maintype=principal or "application", subtype=secondaire or "octet-stream", filename=nom)


def source_recue(destinataire: str, expediteur: str, sujet: str, texte: str, html: str, en_tetes: list, fichiers: list) -> bytes:
    message = EmailMessage(policy=policy.SMTP.clone(raise_on_defect=False))
    identifiant = None
    for nom, valeur in en_tetes:
        if nom.lower() in VERDICTS or nom.lower() in ENTETES_RECONSTRUITS:
            continue
        if nom.lower() == "message-id":
            identifiant = valeur
            continue
        message[nom] = valeur
    remplacements = {}
    if expediteur:
        nom, _, adresse = expediteur.rpartition("<") if ("\r" in expediteur or "\n" in expediteur or not expediteur.isascii()) else ("", "", "")
        nom, adresse = nom.strip(), adresse.rstrip(">").strip()
        if adresse and nom:
            remplacements[b"x-nom-encode@exemple.invalid"] = f"{_mot_encode(nom)} <{adresse}>".encode()
            message["From"] = "x-nom-encode@exemple.invalid"
        else:
            message["From"] = expediteur
    message["To"] = destinataire
    if "\r" in sujet or "\n" in sujet:
        remplacements[b"x-sujet-encode"] = _mot_encode(sujet).encode()
        message["Subject"] = "x-sujet-encode"
    else:
        message["Subject"] = sujet
    message["Date"] = formatdate()
    message["Message-ID"] = identifiant or make_msgid(domain="exemple.org")
    if html and not texte:
        message.set_content(html, subtype="html")
    else:
        message.set_content(texte)
        if html:
            message.add_alternative(html, subtype="html")
    for _, (nom, contenu, type_mime) in fichiers or []:
        _ajouter_piece(message, nom, contenu if isinstance(contenu, bytes) else contenu.encode(), type_mime)
    brut = message.as_bytes()
    for repere, valeur in remplacements.items():
        brut = brut.replace(repere, valeur, 1)
    return brut


def _mot_encode(valeur: str) -> str:
    return "=?utf-8?b?" + base64.b64encode(valeur.encode()).decode() + "?="


def recevoir(client, destinataire, expediteur=CORRESPONDANT, en_tetes=None, fichiers=None, **champs):
    from app.db.session import SessionLocal
    from app.services import inbound_service, mime_service, smtp_inbound, stalwart_service

    en_tetes = SPF_OK if en_tetes is None else en_tetes
    enveloppe = champs.get("sender", parseaddr(expediteur)[1])
    verdicts = {nom.lower(): valeur for nom, valeur in en_tetes if nom.lower() in VERDICTS}
    signatures = [valeur for nom, valeur in en_tetes if nom.lower() == "dkim-signature"]
    brut = source_recue(
        destinataire,
        expediteur,
        champs.get("subject", "Facture de novembre"),
        champs.get("body-plain", "Bonjour, voici la facture."),
        champs.get("body-html", "<p>Bonjour, voici la facture.</p>"),
        en_tetes,
        fichiers,
    )
    requete = livraison(destinataire, brut, enveloppe=enveloppe, resultats=_resultats(verdicts, signatures, enveloppe), score_spam=_score(verdicts))
    try:
        delivery = stalwart_service.parse_delivery(requete.enveloppe, requete.destinataires, requete.brut)
    except mime_service.Unparseable:
        return Reponse(400, {"status": "unparseable"})
    with SessionLocal() as db:
        try:
            return Reponse(200, smtp_inbound._process_recipient(db, delivery, requete.destinataires[0]))
        except inbound_service.Deferred:
            return Reponse(503, {"status": "deferred"})
        except inbound_service.Rejected:
            return Reponse(406, {"status": "rejected"})
        except Exception:
            db.rollback()
            return Reponse(502, {"status": "error"})


def evenement(client, nom, destinataire, expediteur, gravite=None, raison=None):
    from app.db.session import SessionLocal
    from app.services import delivery_service

    donnees = {
        "event": nom,
        "recipient": destinataire,
        "message": {"headers": {"from": expediteur, "to": destinataire, "subject": "Facture de novembre"}},
    }
    if gravite:
        donnees["severity"] = gravite
    if raison:
        donnees["reason"] = raison
    with SessionLocal() as db:
        return Reponse(200, delivery_service.handle_event(db, donnees))


def entetes_transmis(envoi: Envoi) -> list[list[str]]:
    return [[nom, valeur] for nom, valeur in envoi.message.items()]
