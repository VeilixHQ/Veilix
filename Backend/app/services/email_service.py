import logging
from urllib.parse import quote

import httpx
from app.core import config
from app.core.config import MAILGUN_API_KEY, MAILGUN_API_URL, MAILGUN_DOMAIN, TRUSTPILOT_REVIEW_URL
from app.services import dkim_service, stalwart_service

logger = logging.getLogger("veilix.mailgun")

REJECTED_STATUS = (400, 413)
SUPPRESSION_LISTS = ("bounces", "complaints", "unsubscribes")


class MailgunError(Exception):
    pass


class MailgunRejected(MailgunError):
    pass


def _stalwart(send, *args) -> None:
    try:
        send(*args)
    except stalwart_service.SendRejected as exc:
        raise MailgunRejected(str(exc)) from None
    except stalwart_service.SendError as exc:
        raise MailgunError(str(exc)) from None


def _uses_stalwart() -> bool:
    return config.EMAIL_PROVIDER == "stalwart"


def _noreply() -> str:
    return f"Veilix <noreply@{config.SENDING_DOMAIN}>"


def send_message(data: dict, files: list | None = None, domain: str | None = None, signer: dkim_service.Signer | None = None) -> None:
    if _uses_stalwart():
        _stalwart(stalwart_service.send_message, data, files, signer)
        return
    if domain:
        _post_mailgun(data, files, domain=domain)
    else:
        _post_mailgun(data, files)


def send_mime(to: str, mime: bytes, domain: str | None = None, signer: dkim_service.Signer | None = None) -> None:
    if _uses_stalwart():
        _stalwart(stalwart_service.send_mime, to, mime, signer)
        return
    _post_mailgun_mime(to, mime, domain)


def _post_mailgun_mime(to: str, mime: bytes, domain: str | None = None) -> None:
    response = httpx.post(
        f"{MAILGUN_API_URL}/v3/{domain or MAILGUN_DOMAIN}/messages.mime",
        auth=("api", MAILGUN_API_KEY),
        data={"to": to, "o:tracking": "no"},
        files={"message": ("message.mime", mime, "message/rfc822")},
        timeout=httpx.Timeout(60.0, connect=10.0),
    )
    if response.status_code in (200, 202):
        return
    if response.status_code in REJECTED_STATUS:
        raise MailgunRejected(f"HTTP {response.status_code}")
    raise MailgunError(f"HTTP {response.status_code}")


def send_destination_confirmation(to_email: str, confirm_url: str):
    send_message({
        "from":       _noreply(),
        "to":         to_email,
        "subject":    "Confirmez votre adresse de destination Veilix",
        "text":       _confirmation_text(confirm_url),
        "o:tracking": "no",
    })


def _confirmation_text(confirm_url: str) -> str:
    return (
        "Bonjour,\n\n"
        "Une demande a été faite pour transférer les e-mails d'un alias Veilix vers cette adresse.\n\n"
        "Si vous êtes à l'origine de cette demande, confirmez l'adresse en ouvrant ce lien (valable 48 heures) :\n"
        f"{confirm_url}\n\n"
        "Si ce n'est pas vous, ignorez ce message : aucun e-mail ne vous sera transféré.\n\n"
        "--\n\n"
        "Hello,\n\n"
        "A request was made to forward emails from a Veilix alias to this address.\n\n"
        "If you made this request, confirm the address by opening this link (valid for 48 hours):\n"
        f"{confirm_url}\n\n"
        "If this was not you, ignore this message: no email will be forwarded to you.\n\n"
        "Veilix"
    )


def _post_mailgun(data: dict, files: list | None = None, domain: str | None = None):
    response = httpx.post(
        f"{MAILGUN_API_URL}/v3/{domain or MAILGUN_DOMAIN}/messages",
        auth=("api", MAILGUN_API_KEY),
        data=data,
        files=files or None,
        timeout=httpx.Timeout(60.0, connect=10.0),
    )
    if response.status_code in (200, 202):
        return
    if response.status_code in REJECTED_STATUS:
        raise MailgunRejected(f"HTTP {response.status_code}")
    raise MailgunError(f"HTTP {response.status_code}")


def _delete_mailgun(path: str) -> None:
    response = httpx.delete(
        f"{MAILGUN_API_URL}/v3/{MAILGUN_DOMAIN}/{path}",
        auth=("api", MAILGUN_API_KEY),
        timeout=httpx.Timeout(10.0, connect=5.0),
    )
    if response.status_code not in (200, 404):
        raise MailgunError(f"HTTP {response.status_code}")


def clear_suppression(address: str, lists: tuple[str, ...] = SUPPRESSION_LISTS) -> None:
    if _uses_stalwart():
        return
    for name in lists:
        try:
            _delete_mailgun(f"{name}/{quote(address, safe='')}")
        except Exception as exc:
            logger.error("Retrait de la liste de suppression impossible : %s", type(exc).__name__)


PHASE_NAMES = {"private": "bêta privée", "public": "bêta publique"}
SIGNATURE = "\n\nL'équipe Veilix"


def _send_text(to_email: str, subject: str, text: str) -> None:
    send_message({
        "from":       _noreply(),
        "to":         to_email,
        "subject":    subject,
        "text":       text + SIGNATURE,
        "o:tracking": "no",
    })


def send_beta_code(to_email: str, phase: str, code: str, access_url: str, expires_on: str) -> None:
    payment = (
        "Après la création de votre clé, vous choisirez votre offre (Pro ou Pack de lancement) pour activer l'accès.\n\n"
        if phase == "public" else
        "Pendant la bêta privée, le Pack de lancement vous est offert, sans carte bancaire.\n\n"
    )
    _send_text(to_email, "Votre code d'accès à la bêta Veilix", (
        "Bonjour,\n\n"
        f"Bienvenue dans la {PHASE_NAMES[phase]} de Veilix. Voici votre code personnel :\n\n"
        f"    {code}\n\n"
        f"Il est valable jusqu'au {expires_on}. Saisissez-le ici pour créer votre clé :\n"
        f"{access_url}\n\n"
        f"{payment}"
        "Ce code est strictement personnel : le partager, le vendre ou le publier entraîne sa révocation immédiate.\n"
        "Pendant la bêta, un premier retour est attendu sous 7 jours après l'activation, puis à intervalles réguliers."
    ))


def send_beta_waitlist(to_email: str, phase: str, position: int) -> None:
    _send_text(to_email, "Vous êtes sur la liste d'attente de la bêta Veilix", (
        "Bonjour,\n\n"
        f"Merci pour votre inscription à la {PHASE_NAMES[phase]} de Veilix. Toutes les places sont prises pour le moment.\n\n"
        f"Vous êtes en position {position} sur la liste d'attente. Dès qu'une place se libère, "
        "votre code personnel vous est envoyé automatiquement à cette adresse."
    ))


def send_beta_code_expired(to_email: str, signup_url: str) -> None:
    _send_text(to_email, "Votre code d'accès Veilix a expiré", (
        "Bonjour,\n\n"
        "Votre code d'accès à la bêta n'a pas été utilisé à temps : il a expiré et votre place a été proposée à la personne suivante.\n\n"
        f"Vous pouvez vous réinscrire ici pour reprendre une place dans la liste d'attente :\n{signup_url}"
    ))


def send_feedback_due(to_email: str, due_on: str, form_url: str, final: bool) -> None:
    kind = "votre retour final" if final else "votre retour"
    _send_text(to_email, f"C'est le moment d'envoyer {kind} sur la bêta Veilix", (
        "Bonjour,\n\n"
        f"{kind[0].upper()}{kind[1:]} sur la bêta est attendu au plus tard le {due_on}.\n\n"
        f"Le formulaire prend quelques minutes. Ce lien l'ouvre directement dans votre tableau de bord :\n{form_url}\n\n"
        "Sans retour à cette date, vous recevrez un rappel, puis l'accès à la bêta sera suspendu 48 heures plus tard."
    ))


def send_feedback_reminder(to_email: str, due_on: str, form_url: str) -> None:
    _send_text(to_email, "Rappel : votre retour sur la bêta Veilix est attendu", (
        "Bonjour,\n\n"
        f"Votre retour sur la bêta était attendu le {due_on} et nous ne l'avons pas encore reçu.\n\n"
        f"Il ne prend que quelques minutes. Ce lien ouvre directement le formulaire :\n{form_url}\n\n"
        "Sans retour dans les 48 heures, votre accès à la bêta sera suspendu automatiquement. "
        "Il sera réactivé dès réception de votre retour si la bêta est toujours en cours.\n\n"
        "Un problème technique vous empêche de répondre ? Écrivez-nous en réponse à ce message."
    ))


def send_beta_suspended(to_email: str, form_url: str) -> None:
    _send_text(to_email, "Votre accès à la bêta Veilix est suspendu", (
        "Bonjour,\n\n"
        "Nous n'avons pas reçu votre retour dans les 48 heures suivant le rappel : votre accès à la bêta est suspendu. "
        "Vos alias et vos données sont conservés.\n\n"
        f"Envoyez votre retour avec ce lien pour réactiver l'accès immédiatement :\n{form_url}"
    ))


def send_beta_reactivated(to_email: str) -> None:
    _send_text(to_email, "Votre accès à la bêta Veilix est réactivé", (
        "Bonjour,\n\n"
        "Merci pour votre retour. Votre accès à la bêta est de nouveau actif."
    ))


def _review_invitation() -> str:
    if not TRUSTPILOT_REVIEW_URL:
        return ""
    return (
        "Si vous le souhaitez, vous pouvez partager votre expérience de Veilix, positive comme négative, sur Trustpilot :\n"
        f"{TRUSTPILOT_REVIEW_URL}\n"
        "C'est entièrement facultatif et sans aucune incidence sur votre accès ou votre offre.\n\n"
    )


def send_beta_closing(to_email: str, phase: str, launch_on: str | None = None) -> None:
    launch = f"le {launch_on}" if launch_on else "prochainement"
    next_step = (
        f"Votre Pack de lancement reste actif jusqu'au lancement officiel, {launch}. Il continue ensuite avec 3 mois offerts : "
        "il vous suffira d'enregistrer une carte bancaire, aucun prélèvement n'aura lieu pendant ces 3 mois. "
        "Sans carte enregistrée, l'accès sera coupé."
        if phase == "private" else
        f"Votre abonnement continue normalement. Le lancement officiel de Veilix a lieu {launch}."
    )
    _send_text(to_email, f"Fin de la {PHASE_NAMES[phase]} Veilix", (
        "Bonjour,\n\n"
        f"La {PHASE_NAMES[phase]} de Veilix est terminée. Merci pour votre participation et vos retours.\n\n"
        f"{_review_invitation()}"
        f"{next_step}\n\n"
        "Vous pouvez à tout moment quitter Veilix et supprimer vos données depuis votre tableau de bord."
    ))


def send_launch_waitlist(to_email: str, launch_on: str | None, leave_url: str) -> None:
    when = f"le {launch_on}" if launch_on else "très bientôt"
    _send_text(to_email, "Vous serez prévenu du lancement de Veilix", (
        "Bonjour,\n\n"
        "Merci pour votre intérêt. Votre adresse est bien inscrite sur la liste d'attente de Veilix.\n\n"
        f"Veilix ouvre {when}. Nous vous écrirons ce jour-là, une seule fois, puis votre adresse sera effacée de la liste. "
        "D'ici là, elle reste chiffrée et ne sert à rien d'autre.\n\n"
        f"Pour quitter la liste à tout moment :\n{leave_url}"
    ))


def send_launch_open(to_email: str, pricing_url: str, public_beta: bool = False) -> None:
    opening = (
        "Vous nous aviez demandé de vous prévenir : la bêta publique de Veilix est ouverte à tous.\n\n"
        if public_beta else
        "Vous nous aviez demandé de vous prévenir : Veilix est ouvert à tous.\n\n"
    )
    _send_text(to_email, "La bêta publique de Veilix est ouverte" if public_beta else "Veilix est ouvert", (
        "Bonjour,\n\n"
        f"{opening}"
        "Un alias différent pour chaque site, sans e-mail ni mot de passe pour vous connecter, "
        "avec un essai gratuit de 14 jours (moyen de paiement requis). "
        "Le Pack de lancement est limité à 100 exemplaires.\n\n"
        f"Choisir votre offre :\n{pricing_url}\n\n"
        "Votre adresse vient d'être effacée de la liste d'attente : vous ne recevrez pas d'autre message de notre part."
    ))


def send_reply_undelivered(to_email: str, alias_email: str, correspondent: str) -> None:
    _send_text(to_email, "Votre réponse via Veilix n'a pas pu être remise", (
        "Bonjour,\n\n"
        f"La réponse envoyée depuis votre alias {alias_email} à {correspondent} n'a pas pu être remise : "
        "le serveur du destinataire l'a refusée.\n\n"
        "Vérifiez l'adresse de votre correspondant. Votre adresse personnelle ne lui a pas été communiquée.\n\n"
        "--\n\n"
        f"Your reply sent from your alias {alias_email} to {correspondent} could not be delivered: "
        "the recipient's server refused it. Your personal address was not disclosed."
    ))


def send_payment_required(to_email: str, pricing_url: str, free_days: int) -> None:
    _send_text(to_email, "Veilix est lancé : ajoutez votre carte pour garder votre accès", (
        "Bonjour,\n\n"
        "Veilix est officiellement lancé. Comme annoncé à la fin de la bêta privée, votre Pack de lancement continue "
        f"avec {free_days} jours offerts dès que vous enregistrez une carte bancaire. Aucun prélèvement n'a lieu pendant cette période.\n\n"
        "En attendant, l'accès à votre tableau de bord est suspendu. Vos alias et vos données sont conservés.\n\n"
        f"Enregistrer votre carte :\n{pricing_url}\n\n"
        "Vous pouvez aussi quitter Veilix et supprimer vos données depuis votre tableau de bord."
    ))


def send_pack_sold_out(to_email: str, pricing_url: str) -> None:
    _send_text(to_email, "Pack de lancement épuisé : votre paiement est remboursé", (
        "Bonjour,\n\n"
        "Les 100 Packs de lancement ont tous trouvé preneur juste avant la validation de votre paiement. "
        "Votre abonnement au Pack a donc été résilié et le montant payé vous est remboursé intégralement, "
        "sur le moyen de paiement utilisé, dans les prochains jours.\n\n"
        f"Vous pouvez choisir l'offre Pro pour garder votre compte :\n{pricing_url}\n\n"
        "--\n\n"
        "Hello,\n\n"
        "All 100 launch Packs were taken just before your payment went through. "
        "Your Pack subscription has therefore been cancelled and the amount paid will be refunded in full "
        "to the payment method you used within the next few days.\n\n"
        f"You can choose the Pro plan to keep your account:\n{pricing_url}"
    ))


def send_reply_attachments_removed(to_email: str, alias_email: str, correspondent: str, filenames: list[str]) -> None:
    listing = "\n".join(f"- {name}" for name in filenames)
    _send_text(to_email, "Pièces jointes retirées de votre réponse via Veilix", (
        "Bonjour,\n\n"
        f"Votre réponse envoyée depuis l'alias {alias_email} à {correspondent} est bien partie, "
        "mais ces pièces jointes ont été retirées car elles contenaient votre adresse personnelle :\n\n"
        f"{listing}\n\n"
        "Retirez votre adresse de ces fichiers puis renvoyez-les si nécessaire.\n\n"
        "--\n\n"
        f"Your reply sent from your alias {alias_email} to {correspondent} was delivered, "
        "but these attachments were removed because they contained your personal address:\n\n"
        f"{listing}"
    ))


def send_alias_disabled_after_complaint(to_email: str, alias_email: str, dashboard_url: str) -> None:
    _send_text(to_email, "Un alias Veilix a été désactivé après un signalement", (
        "Bonjour,\n\n"
        f"Un message transféré par votre alias {alias_email} a été signalé comme indésirable depuis votre messagerie. "
        "Pour protéger la remise de vos autres messages, cet alias a été désactivé.\n\n"
        "Pour ne plus recevoir un expéditeur, désactivez l'alias concerné plutôt que de signaler le message : "
        "un signalement pénalise tous vos alias.\n\n"
        f"Vous pouvez réactiver l'alias depuis votre tableau de bord :\n{dashboard_url}\n\n"
        "--\n\n"
        f"A message forwarded by your alias {alias_email} was reported as spam from your mailbox, so this alias has been disabled. "
        "To stop a sender, disable the alias instead of reporting the message. "
        f"You can re-enable it from your dashboard:\n{dashboard_url}"
    ))


DOMAIN_PROBLEMS = {
    "ownership": (
        "l'enregistrement TXT de vérification ({host}) est introuvable",
        "the TXT verification record ({host}) can no longer be found",
    ),
    "receiving": (
        "les enregistrements MX ne pointent plus vers Veilix",
        "the MX records no longer point to Veilix",
    ),
    "sending": (
        "la clé DKIM de Veilix (veilix._domainkey) est introuvable ou différente",
        "the Veilix DKIM key (veilix._domainkey) is missing or different",
    ),
}


def _domain_problems(domain: str, problems: list[str], language: int) -> str:
    host = f"_veilix.{domain}"
    return "\n".join(f"- {DOMAIN_PROBLEMS[problem][language].format(host=host)}" for problem in problems if problem in DOMAIN_PROBLEMS)


def send_domain_dns_warning(to_email: str, domain: str, problems: list[str], settings_url: str) -> None:
    _send_text(to_email, f"Problème DNS détecté sur votre domaine {domain}", (
        "Bonjour,\n\n"
        f"Lors de notre contrôle quotidien, la configuration DNS de votre domaine {domain} ne correspond plus à celle attendue par Veilix :\n\n"
        f"{_domain_problems(domain, problems, 0)}\n\n"
        "Votre domaine reste actif pour l'instant et vos alias continuent de recevoir vos messages. "
        "Si le problème persiste lors des deux prochains contrôles (environ 48 heures), le domaine sera désactivé "
        "et ses alias ne recevront plus rien jusqu'à sa nouvelle vérification.\n\n"
        f"Les enregistrements attendus sont rappelés dans vos réglages :\n{settings_url}\n\n"
        "Si vous venez de modifier votre DNS, attendez sa propagation : aucune action n'est nécessaire si tout rentre dans l'ordre.\n\n"
        "--\n\n"
        f"During our daily check, the DNS configuration of your domain {domain} no longer matches what Veilix expects:\n\n"
        f"{_domain_problems(domain, problems, 1)}\n\n"
        "Your domain stays active for now and your aliases keep receiving mail. "
        "If the problem persists over the next two checks (about 48 hours), the domain will be deactivated "
        "and its aliases will stop receiving mail until it is verified again.\n\n"
        f"The expected records are listed in your settings:\n{settings_url}"
    ))


def send_domain_unverified(to_email: str, domain: str, settings_url: str) -> None:
    _send_text(to_email, f"Votre domaine {domain} a été désactivé sur Veilix", (
        "Bonjour,\n\n"
        f"La configuration DNS de votre domaine {domain} est restée incorrecte lors de trois contrôles consécutifs. "
        "Le domaine a donc été désactivé : ses alias ne reçoivent plus de messages.\n\n"
        "Vos alias et vos réglages, catch-all compris, sont conservés. Pour réactiver le domaine, rétablissez "
        f"les enregistrements DNS indiqués dans vos réglages puis cliquez sur « Vérifier » :\n{settings_url}\n\n"
        "--\n\n"
        f"The DNS configuration of your domain {domain} stayed incorrect over three consecutive checks, "
        "so the domain has been deactivated: its aliases no longer receive mail.\n\n"
        "Your aliases and settings, catch-all included, are kept. To reactivate the domain, restore "
        f"the DNS records shown in your settings, then click “Verify”:\n{settings_url}"
    ))
