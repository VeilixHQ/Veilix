import base64
import io
import json
import secrets
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from email import message_from_bytes, policy
from email.message import EmailMessage
from email.utils import parseaddr

import httpx
import pytest
from botocore.exceptions import ClientError
from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.x509.oid import NameOID

from app.core import config
from app.services import email_service, ses_service, sns_service
from tests.outils_email import ADRESSE_REELLE, creer_alias

SUJET_ENTRANT = "arn:aws:sns:eu-west-1:123456789012:veilix-entrant"
SUJET_EVENEMENTS = "arn:aws:sns:eu-west-1:123456789012:veilix-evenements"
CERTIFICAT = "https://sns.eu-west-1.amazonaws.com/SimpleNotificationService-test.pem"
SEAU = "veilix-entrant"
VERDICTS_OK = {"spf": "PASS", "dkim": "PASS", "dmarc": "PASS", "spam": "PASS", "virus": "PASS"}


def _certificat():
    cle = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    nom = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "sns.amazonaws.com")])
    maintenant = datetime.now(timezone.utc)
    certificat = (
        x509.CertificateBuilder()
        .subject_name(nom)
        .issuer_name(nom)
        .public_key(cle.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(maintenant - timedelta(days=1))
        .not_valid_after(maintenant + timedelta(days=1))
        .sign(cle, hashes.SHA256())
    )
    return cle, certificat


CLE_SNS, CERTIFICAT_SNS = _certificat()


@dataclass
class FauxAws:
    objets: dict[str, bytes] = field(default_factory=dict)
    supprimes: list[str] = field(default_factory=list)
    envois: list[dict] = field(default_factory=list)
    retraits: list[str] = field(default_factory=list)
    erreur_envoi: str | None = None

    def get_object(self, Bucket, Key):
        assert Bucket == SEAU
        return {"Body": io.BytesIO(self.objets[Key])}

    def delete_object(self, Bucket, Key):
        self.supprimes.append(Key)

    def send_email(self, **parametres):
        if self.erreur_envoi:
            raise ClientError({"Error": {"Code": self.erreur_envoi, "Message": "refus"}}, "SendEmail")
        self.envois.append(parametres)

    def delete_suppressed_destination(self, EmailAddress):
        self.retraits.append(EmailAddress)

    def message(self, index=-1):
        return message_from_bytes(self.envois[index]["Content"]["Raw"]["Data"], policy=policy.default)


@pytest.fixture
def aws(monkeypatch):
    faux = FauxAws()
    certificats = []

    def certificat(url):
        certificats.append(url)
        return CERTIFICAT_SNS

    monkeypatch.setattr(ses_service, "_client", lambda nom: faux)
    monkeypatch.setattr(sns_service, "_fetch_certificate", certificat)
    sns_service.clear_cache()
    faux.certificats = certificats

    def activer():
        reglages = {
            "EMAIL_PROVIDER": "ses",
            "SES_INBOUND_BUCKET": SEAU,
            "SES_INBOUND_TOPIC_ARN": SUJET_ENTRANT,
            "SES_EVENTS_TOPIC_ARN": SUJET_EVENEMENTS,
        }
        for nom, valeur in reglages.items():
            monkeypatch.setattr(config, nom, valeur)

    faux.activer = activer
    yield faux
    sns_service.clear_cache()


@pytest.fixture
def alias(client_reel, mailgun):
    return creer_alias(client_reel, mailgun)


def signer_sns(message: dict, version: str = "2") -> dict:
    message = {"SignatureVersion": version, "SigningCertURL": CERTIFICAT, **message}
    algorithme = hashes.SHA256() if version == "2" else hashes.SHA1()
    signature = CLE_SNS.sign(sns_service._canonical(message), padding.PKCS1v15(), algorithme)
    return {**message, "Signature": base64.b64encode(signature).decode()}


def notification(sujet: str, contenu: dict, **surcharges) -> dict:
    message = {
        "Type": "Notification",
        "MessageId": secrets.token_hex(8),
        "TopicArn": sujet,
        "Message": json.dumps(contenu),
        "Timestamp": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z"),
        **surcharges,
    }
    return signer_sns(message)


def courriel_brut(expediteur: str, destinataire: str, sujet: str = "Relevé de compte", entetes: list[tuple[str, str]] | None = None, piece: bool = True) -> bytes:
    message = EmailMessage()
    message["From"] = expediteur
    message["To"] = destinataire
    message["Subject"] = sujet
    message["Message-Id"] = f"<{secrets.token_hex(8)}@banque.example>"
    for nom, valeur in entetes or []:
        message[nom] = valeur
    message.set_content("Bonjour, votre relevé est disponible.")
    message.add_alternative("<p>Bonjour, votre relevé est disponible.</p>", subtype="html")
    if piece:
        message.add_attachment(b"%PDF-1.7 releve", maintype="application", subtype="pdf", filename="releve.pdf")
    return message.as_bytes()


def reception(aws: FauxAws, destinataire: str, brut: bytes, source: str, verdicts: dict | None = None) -> dict:
    cle = secrets.token_hex(8)
    aws.objets[cle] = brut
    v = {**VERDICTS_OK, **(verdicts or {})}
    return {
        "notificationType": "Received",
        "mail": {"source": source, "messageId": cle, "destination": [destinataire]},
        "receipt": {
            "recipients": [destinataire],
            "spfVerdict": {"status": v["spf"]},
            "dkimVerdict": {"status": v["dkim"]},
            "dmarcVerdict": {"status": v["dmarc"]},
            "spamVerdict": {"status": v["spam"]},
            "virusVerdict": {"status": v["virus"]},
            "action": {"type": "S3", "bucketName": SEAU, "objectKey": cle},
        },
    }, cle


def poster(client, chemin: str, message: dict):
    return client.post(chemin, content=json.dumps(message), headers={"Content-Type": "text/plain; charset=UTF-8"})


def test_transfert_puis_reponse_par_amazon_ses(client_reel, mailgun, alias, aws):
    aws.activer()
    brut = courriel_brut("Banque <securite@banque.example>", alias["alias_email"], entetes=[("X-Veilix-Hops", "0")])
    contenu, cle = reception(aws, alias["alias_email"], brut, "rebond@banque.example")
    reponse = poster(client_reel, "/email/inbound/ses", notification(SUJET_ENTRANT, contenu))
    assert reponse.json() == {"status": "forwarded"}
    assert aws.supprimes == [cle]
    assert aws.envois[0]["Destination"] == {"ToAddresses": [ADRESSE_REELLE]}
    transfere = aws.message()
    assert transfere["Subject"] == "Relevé de compte"
    assert parseaddr(str(transfere["From"])) == ("Banque (securite at banque.example) via Veilix", alias["alias_email"])
    assert [partie.get_filename() for partie in transfere.iter_attachments()] == ["releve.pdf"]
    retour = parseaddr(str(transfere["Reply-To"]))[1]
    assert retour.startswith("reply+")

    reponse_brute = courriel_brut(f"Alice <{ADRESSE_REELLE}>", retour, sujet="Re: Relevé", piece=False)
    contenu, _ = reception(aws, retour, reponse_brute, ADRESSE_REELLE)
    assert poster(client_reel, "/email/inbound/ses", notification(SUJET_ENTRANT, contenu)).json() == {"status": "replied"}
    sortant = aws.message()
    assert aws.envois[-1]["Destination"] == {"ToAddresses": ["securite@banque.example"]}
    assert parseaddr(str(sortant["From"]))[1] == alias["alias_email"]
    assert ADRESSE_REELLE not in aws.envois[-1]["Content"]["Raw"]["Data"].decode("utf-8", "replace")


def test_verdicts_ses_et_en_tetes_injectes(client_reel, mailgun, alias, aws):
    aws.activer()
    injecte = courriel_brut("Banque <securite@banque.example>", alias["alias_email"], entetes=[("X-Mailgun-Spf", "Pass"), ("X-Mailgun-Dkim-Check-Result", "Pass")])
    echec = {"spf": "FAIL", "dkim": "GRAY", "dmarc": "FAIL"}
    contenu, cle = reception(aws, alias["alias_email"], injecte, "pirate@attaquant.example", echec)
    assert poster(client_reel, "/email/inbound/ses", notification(SUJET_ENTRANT, contenu)).json() == {"status": "ignored"}
    assert aws.envois == [] and cle in aws.supprimes

    douteux, _ = reception(aws, alias["alias_email"], courriel_brut("Info <info@mairie.example>", alias["alias_email"]), "rebond@ailleurs.example", {"spf": "GRAY", "dkim": "GRAY", "dmarc": "GRAY"})
    assert poster(client_reel, "/email/inbound/ses", notification(SUJET_ENTRANT, douteux)).json() == {"status": "forwarded"}
    assert aws.message()["Subject"] == "[Expéditeur non vérifié] Relevé de compte"

    pourriel, _ = reception(aws, alias["alias_email"], courriel_brut("Promo <promo@boutique.example>", alias["alias_email"]), "promo@boutique.example", {"spam": "FAIL"})
    poster(client_reel, "/email/inbound/ses", notification(SUJET_ENTRANT, pourriel))
    assert aws.message()["Subject"] == "[Spam ?] Relevé de compte"

    virus, cle_virus = reception(aws, alias["alias_email"], courriel_brut("Promo <promo@boutique.example>", alias["alias_email"]), "promo@boutique.example", {"virus": "FAIL"})
    envois = len(aws.envois)
    assert poster(client_reel, "/email/inbound/ses", notification(SUJET_ENTRANT, virus)).json() == {"status": "ignored"}
    assert len(aws.envois) == envois and cle_virus in aws.supprimes


def test_notifications_sns_falsifiees_refusees(client_reel, mailgun, alias, aws):
    aws.activer()
    contenu, cle = reception(aws, alias["alias_email"], courriel_brut("Banque <securite@banque.example>", alias["alias_email"]), "rebond@banque.example")
    valide = notification(SUJET_ENTRANT, contenu)
    falsifie = {**valide, "Message": valide["Message"].replace("rebond@banque.example", "pirate@attaquant.example")}
    assert poster(client_reel, "/email/inbound/ses", falsifie).status_code == 403
    assert poster(client_reel, "/email/inbound/ses", notification(SUJET_EVENEMENTS, contenu)).status_code == 403
    assert poster(client_reel, "/email/inbound/ses", signer_sns({**{k: v for k, v in valide.items() if k not in ("Signature", "SigningCertURL")}, "SigningCertURL": "https://attaquant.example/cert.pem"})).status_code == 403
    ancien = notification(SUJET_ENTRANT, contenu, Timestamp=(datetime.now(timezone.utc) - timedelta(days=1)).strftime("%Y-%m-%dT%H:%M:%S.000Z"))
    assert poster(client_reel, "/email/inbound/ses", ancien).status_code == 403
    assert poster(client_reel, "/email/inbound/ses", {"Type": "Notification"}).status_code == 403
    assert aws.envois == [] and aws.supprimes == []

    assert poster(client_reel, "/email/inbound/ses", valide).json() == {"status": "forwarded"}
    assert poster(client_reel, "/email/inbound/ses", valide).json() == {"status": "duplicate"}
    assert len(aws.envois) == 1
    version1 = notification(SUJET_ENTRANT, reception(aws, alias["alias_email"], courriel_brut("Banque <securite@banque.example>", alias["alias_email"]), "rebond@banque.example")[0])
    version1 = signer_sns({k: v for k, v in version1.items() if k not in ("Signature", "SignatureVersion")}, version="1")
    assert poster(client_reel, "/email/inbound/ses", version1).json() == {"status": "forwarded"}
    assert all(url == CERTIFICAT for url in aws.certificats)


def test_confirmation_d_abonnement_sns(client_reel, aws, monkeypatch):
    aws.activer()
    ouverts = []
    monkeypatch.setattr(sns_service.httpx, "get", lambda url, timeout=None: ouverts.append(url) or httpx.Response(200, request=httpx.Request("GET", url)))
    base = {"Type": "SubscriptionConfirmation", "MessageId": "m1", "TopicArn": SUJET_ENTRANT, "Token": "jeton", "Message": "confirmez", "Timestamp": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")}
    bonne = "https://sns.eu-west-1.amazonaws.com/?Action=ConfirmSubscription&TopicArn=x&Token=jeton"
    assert poster(client_reel, "/email/inbound/ses", signer_sns({**base, "SubscribeURL": bonne})).json() == {"status": "confirmed"}
    assert poster(client_reel, "/email/inbound/ses", signer_sns({**base, "SubscribeURL": "https://attaquant.example/?Action=ConfirmSubscription"})).json() == {"status": "ignored"}
    assert ouverts == [bonne]


def test_rebonds_et_plaintes_par_amazon_ses(client_reel, mailgun, alias, aws, db):
    aws.activer()
    entetes = {"from": [f"Jean Dupont (jean.dupont@exemple.org) via Veilix <{alias['alias_email']}>"], "to": [ADRESSE_REELLE], "subject": "Facture"}
    rebond = {"eventType": "Bounce", "mail": {"commonHeaders": entetes}, "bounce": {"bounceType": "Permanent", "bouncedRecipients": [{"emailAddress": ADRESSE_REELLE}]}}
    assert poster(client_reel, "/email/events/ses", notification(SUJET_EVENEMENTS, rebond)).json() == {"status": "suspended"}
    plainte = {"eventType": "Complaint", "mail": {"commonHeaders": entetes}, "complaint": {"complainedRecipients": [{"emailAddress": ADRESSE_REELLE}]}}
    assert poster(client_reel, "/email/events/ses", notification(SUJET_EVENEMENTS, plainte)).json() == {"status": "alias_disabled"}
    assert aws.retraits == [ADRESSE_REELLE]
    assert poster(client_reel, "/email/events/ses", notification(SUJET_ENTRANT, plainte)).status_code == 403


def test_points_d_entree_ses_fermes_avec_mailgun(client_reel, aws):
    assert config.EMAIL_PROVIDER == "mailgun"
    assert poster(client_reel, "/email/inbound/ses", {"Type": "Notification"}).status_code == 404
    assert poster(client_reel, "/email/events/ses", {"Type": "Notification"}).status_code == 404


def test_erreurs_d_envoi_ses(aws):
    aws.activer()
    donnees = {"from": "Veilix <noreply@alias.veilix-tests.fr>", "to": "a@example.com", "subject": "Test", "text": "Bonjour", "h:Reply-To": "b@example.com"}
    email_service.send_message(donnees, [("attachment", ("note.txt", b"texte", "text/plain"))])
    envoye = aws.message()
    assert envoye["Reply-To"] == "b@example.com" and envoye["Message-Id"]
    assert [partie.get_filename() for partie in envoye.iter_attachments()] == ["note.txt"]
    aws.erreur_envoi = "MessageRejected"
    with pytest.raises(email_service.MailgunRejected):
        email_service.send_message(donnees)
    aws.erreur_envoi = "TooManyRequestsException"
    with pytest.raises(email_service.MailgunError) as erreur:
        email_service.send_message(donnees)
    assert not isinstance(erreur.value, email_service.MailgunRejected)
