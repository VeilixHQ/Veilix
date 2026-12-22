import quopri
import secrets
import smtplib
from dataclasses import dataclass, field
from email import message_from_bytes, policy
from email.message import EmailMessage
from email.utils import formatdate, make_msgid, parseaddr

from tests.conftest import entetes, inscrire, jeton_de

SECRET_RECEPTION = "secret-de-reception-" + "s" * 40
SMTP_REEL = smtplib.SMTP
AUTHSERV_ID = "mx.veilix-tests.fr"
DOMAINE_ALIAS = "alias.veilix-tests.fr"
ADRESSE_DE_REBOND = f"bounces@{DOMAINE_ALIAS}"
CORRESPONDANT = "Jean Dupont <jean.dupont@exemple.org>"
ADRESSE_REELLE = "alice@example.com"
RESULTATS_OK = "dkim=pass header.d=exemple.org header.s=s1; spf=pass smtp.mailfrom=jean.dupont@exemple.org; dmarc=pass header.from=exemple.org"
RESULTATS_ECHEC = "dkim=none; spf=fail smtp.mailfrom=jean.dupont@exemple.org; dmarc=fail header.from=exemple.org"
RESULTATS_NEUTRES = "dkim=none; spf=none smtp.mailfrom=jean.dupont@exemple.org; dmarc=none header.from=exemple.org"


@dataclass
class Remise:
    expediteur: str
    destinataires: list[str]
    brut: bytes
    options_mail: tuple = ()
    options_destinataire: tuple = ()

    @property
    def message(self):
        return message_from_bytes(self.brut, policy=policy.default)

    def texte(self) -> str:
        corps = self.message.get_body(("plain",))
        return corps.get_content() if corps is not None else ""

    def html(self) -> str:
        corps = self.message.get_body(("html",))
        return corps.get_content() if corps is not None else ""

    def pieces(self) -> dict[str, bytes]:
        return {partie.get_filename(): partie.get_payload(decode=True) for partie in self.message.iter_attachments()}


@dataclass
class FauxStalwart:
    remises: list[Remise] = field(default_factory=list)
    pannes: list = field(default_factory=list)
    connexions: list[tuple[str, int]] = field(default_factory=list)
    identifiants: list[tuple[str, str]] = field(default_factory=list)
    extensions: set = field(default_factory=lambda: {"dsn"})

    def connexion(self, hote, port, timeout=None, local_hostname=None):
        self.connexions.append((hote, port))
        return _Session(self)

    def envoyes_a(self, adresse: str) -> list[Remise]:
        return [remise for remise in self.remises if adresse.lower() in [d.lower() for d in remise.destinataires]]

    def vider(self) -> None:
        self.remises.clear()


class _Session:
    def __init__(self, faux: FauxStalwart):
        self.faux = faux

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def ehlo(self, name=""):
        return 250, b"ok"

    def login(self, utilisateur, mot_de_passe):
        self.faux.identifiants.append((utilisateur, mot_de_passe))
        return 235, b"ok"

    def has_extn(self, nom):
        return nom.lower() in self.faux.extensions

    def sendmail(self, expediteur, destinataires, message, mail_options=(), rcpt_options=()):
        if self.faux.pannes:
            panne = self.faux.pannes.pop(0)
            raise panne
        if isinstance(message, str):
            message = message.encode()
        self.faux.remises.append(Remise(expediteur, list(destinataires), bytes(message), tuple(mail_options), tuple(rcpt_options)))
        return {}

    def quit(self):
        return 221, b"bye"


def refus_destinataire(code=550, adresse=ADRESSE_REELLE):
    return smtplib.SMTPRecipientsRefused({adresse: (code, b"refus")})


def message_brut(
    destinataire: str,
    expediteur: str = CORRESPONDANT,
    sujet: str = "Facture de novembre",
    texte: str = "Bonjour, voici la facture.",
    html: str | None = "<p>Bonjour, voici la facture.</p>",
    pieces: list[tuple[str, bytes, str]] | None = None,
    entetes_supplementaires: list[tuple[str, str]] | None = None,
    message_id: str | None = None,
) -> bytes:
    message = EmailMessage(policy=policy.SMTP)
    for nom, valeur in entetes_supplementaires or []:
        message[nom] = valeur
    message["From"] = expediteur
    message["To"] = destinataire
    message["Subject"] = sujet
    message["Date"] = formatdate()
    message["Message-ID"] = message_id or make_msgid(domain="exemple.org")
    message.set_content(texte)
    if html:
        message.add_alternative(html, subtype="html")
    for nom, contenu, type_mime in pieces or []:
        principal, _, secondaire = type_mime.partition("/")
        message.add_attachment(contenu, maintype=principal, subtype=secondaire, filename=nom)
    return message.as_bytes()


@dataclass
class Livraison:
    enveloppe: str
    destinataires: list[str]
    brut: bytes


@dataclass
class Reponse:
    code: int
    texte: str = ""


def livraison(
    destinataires: list[str] | str,
    brut: bytes | None = None,
    enveloppe: str | None = None,
    resultats: str | None = RESULTATS_OK,
    authserv_id: str = AUTHSERV_ID,
    score_spam: str | None = None,
    exterieur: bool | None = None,
) -> Livraison:
    if isinstance(destinataires, str):
        destinataires = [destinataires]
    brut = brut if brut is not None else message_brut(destinataires[0])
    ajoutes = [f"Received: from mail.exemple.org (mail.exemple.org [192.0.2.10])\r\n\tby {authserv_id} (Stalwart) with ESMTPS id {secrets.token_hex(6)};\r\n\t{formatdate()}\r\n"]
    if resultats is not None:
        ajoutes.append(f"Authentication-Results: {authserv_id};\r\n\t{resultats}\r\n")
    if score_spam is not None:
        ajoutes.append(f"X-Spam-Score: {score_spam}\r\n")
    if exterieur is None:
        exterieur = f"reporting-mta: dns; {authserv_id}".encode() not in brut.lower()
    if not exterieur:
        ajoutes = []
    if enveloppe is None:
        enveloppe = parseaddr(message_from_bytes(brut, policy=policy.default).get("From", "") or "")[1]
    return Livraison(enveloppe.lower(), [adresse.lower() for adresse in destinataires], "".join(ajoutes).encode() + brut)


def livrer(port: int, livraison: Livraison, secret: str | None = SECRET_RECEPTION, options: tuple[str, ...] = ()) -> Reponse:
    with SMTP_REEL("127.0.0.1", port, local_hostname="stalwart", timeout=60) as smtp:
        smtp.ehlo("stalwart")
        if secret is not None:
            try:
                smtp.login("stalwart", secret)
            except smtplib.SMTPAuthenticationError as exc:
                return Reponse(exc.smtp_code, exc.smtp_error.decode())
        adresses = [livraison.enveloppe, *livraison.destinataires]
        if not all(adresse.isascii() for adresse in adresses):
            options = (*options, "SMTPUTF8")
        code, texte = smtp.mail(livraison.enveloppe, list(options))
        if code != 250:
            return Reponse(code, texte.decode())
        for destinataire in livraison.destinataires:
            code, texte = smtp.rcpt(destinataire)
            if code != 250:
                return Reponse(code, texte.decode())
        code, texte = smtp.data(livraison.brut)
        return Reponse(code, texte.decode())


def lien_de_confirmation_stalwart(remise: Remise) -> str:
    texte = remise.texte()
    debut = texte.index("https://app.veilix.test/confirm")
    return texte[debut:].split()[0]


def creer_alias(client, faux: FauxStalwart, destination: str = ADRESSE_REELLE, cle: str | None = None) -> dict:
    cle = cle or inscrire(client)
    reponse = client.post("/alias", headers=entetes(cle), json={"destination_email": destination})
    assert reponse.status_code == 200, reponse.text
    alias = reponse.json()
    if alias["status"] == "pending":
        lien = lien_de_confirmation_stalwart(faux.envoyes_a(destination)[-1])
        assert client.post("/destination/confirm", json={"token": jeton_de(lien)}).status_code == 200
    faux.vider()
    return {"cle": cle, **alias, "status": "active"}


def avis_de_non_remise(
    enveloppe_de_rebond: str,
    destinataire_en_echec: str,
    origine: str,
    statut: str = "5.1.1",
    action: str = "failed",
    mta_rapporteur: str = "mx.exemple.net",
    avec_entetes: bool = True,
    message_complet: bool = False,
    message_id: str | None = None,
) -> bytes:
    limite = "limite-" + secrets.token_hex(6)
    lignes = [
        "From: Mail Delivery Subsystem <MAILER-DAEMON@mx.exemple.net>",
        f"To: <{enveloppe_de_rebond}>",
        "Subject: Undelivered Mail Returned to Sender",
        f"Message-ID: <{secrets.token_hex(10)}@mx.exemple.net>",
        f"Date: {formatdate()}",
        "MIME-Version: 1.0",
        f'Content-Type: multipart/report; report-type=delivery-status; boundary="{limite}"',
        "",
        f"--{limite}",
        "Content-Type: text/plain; charset=utf-8",
        "",
        "Votre message n'a pas pu être remis.",
        "",
        f"--{limite}",
        "Content-Type: message/delivery-status",
        "",
        f"Reporting-MTA: dns; {mta_rapporteur}",
        "",
        f"Final-Recipient: rfc822; {destinataire_en_echec}",
        f"Action: {action}",
        f"Status: {statut}",
        f"Diagnostic-Code: smtp; {statut.replace('.', '')[0]}50 {statut} utilisateur inconnu",
        "",
    ]
    if message_complet:
        renvoye = f"From: {origine}\r\nTo: {destinataire_en_echec}\r\nSubject: Facture de novembre\r\n\r\nBonjour\r\n".encode()
        lignes += [
            f"--{limite}",
            'Content-Type: message/rfc822; charset="utf-8"',
            "Content-Transfer-Encoding: quoted-printable",
            "",
            quopri.encodestring(renvoye).decode(),
        ]
    elif avec_entetes:
        lignes += [
            f"--{limite}",
            "Content-Type: text/rfc822-headers",
            "",
            f"From: {origine}",
            f"To: {destinataire_en_echec}",
            "Subject: Facture de novembre",
            *([f"Message-ID: {message_id}"] if message_id else []),
            "",
        ]
    lignes += [f"--{limite}--", ""]
    return "\r\n".join(lignes).encode()
