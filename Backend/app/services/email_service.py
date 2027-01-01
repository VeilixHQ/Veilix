from dataclasses import dataclass
from datetime import date, datetime, timezone
from html import escape

from app.core import config
from app.core.config import TRUSTPILOT_REVIEW_URL
from app.core.dates import date_en, date_fr, day_en, day_fr
from app.services import dkim_service, stalwart_service
from app.services.stalwart_service import DirectLimit, SendError, SendRejected

__all__ = ["DirectLimit", "SendError", "SendRejected"]

ROLE_COPY_BYTES = 1024 * 1024


def _noreply() -> str:
    return f"Veilix <noreply@{config.SYSTEM_DOMAIN}>"


def send_message(data: dict, files: list | None = None, signer: dkim_service.Signer | None = None) -> None:
    stalwart_service.send_message(data, files, signer)


def send_mime(to: str, mime: bytes, signer: dkim_service.Signer | None = None, account: str = "") -> None:
    stalwart_service.send_mime(to, mime, signer, account=account)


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


PHASE_NAMES = {"private": "bêta privée", "public": "bêta publique"}
PHASE_NAMES_EN = {"private": "private beta", "public": "public beta"}
SIGNATURE = "\n\nL'équipe Veilix"
SEPARATOR = "\n\n--\n\n"


SUPPORT_EMAIL = "support@veilix.fr"
SUPPORT_ADDRESS = f"Veilix <{SUPPORT_EMAIL}>"


def _send_text(to_email: str, subject: str, text: str, headers: dict | None = None, files: list | None = None) -> None:
    send_message({
        **(headers or {}),
        "from":                       _noreply(),
        "to":                         to_email,
        "subject":                    subject,
        "text":                       text + SIGNATURE,
        "o:tracking":                 "no",
        "h:Reply-To":                 SUPPORT_ADDRESS,
        "h:Auto-Submitted":           "auto-generated",
        "h:X-Auto-Response-Suppress": "All",
    }, files)


def _bilingual(french: str, english: str) -> str:
    return f"Bonjour,\n\n{french}{SEPARATOR}Hello,\n\n{english}"


def send_beta_code(to_email: str, phase: str, code: str, access_url: str, expires_at: datetime) -> None:
    payment = (
        "Après la création de votre clé, vous choisirez votre offre (Pro ou Pack de lancement) pour activer l'accès.\n\n"
        if phase == "public" else
        "Pendant la bêta privée, le Pack de lancement vous est offert, sans carte bancaire.\n\n"
    )
    payment_en = (
        "Once your key is created, you will choose your plan (Pro or Launch pack) to activate access.\n\n"
        if phase == "public" else
        "During the private beta, the Launch pack is free for you, with no credit card.\n\n"
    )
    _send_text(to_email, "Votre code d'accès à la bêta Veilix", _bilingual(
        f"Bienvenue dans la {PHASE_NAMES[phase]} de Veilix. Voici votre code personnel :\n\n"
        f"    {code}\n\n"
        f"Il est valable jusqu'au {date_fr(expires_at)}. Saisissez-le ici pour créer votre clé :\n"
        f"{access_url}\n\n"
        f"{payment}"
        "Ce code est strictement personnel : le partager, le vendre ou le publier entraîne sa révocation immédiate.\n"
        "Pendant la bêta, un premier retour est attendu sous 7 jours après l'activation, puis à intervalles réguliers.",
        f"Welcome to the Veilix {PHASE_NAMES_EN[phase]}. Here is your personal code:\n\n"
        f"    {code}\n\n"
        f"It is valid until {date_en(expires_at)}. Enter it here to create your key:\n"
        f"{access_url}\n\n"
        f"{payment_en}"
        "This code is strictly personal: sharing, selling or publishing it leads to its immediate revocation.\n"
        "During the beta, a first round of feedback is expected within 7 days of activation, then at regular intervals.",
    ))


def send_beta_waitlist(to_email: str, phase: str, position: int) -> None:
    _send_text(to_email, "Vous êtes sur la liste d'attente de la bêta Veilix", _bilingual(
        f"Merci pour votre inscription à la {PHASE_NAMES[phase]} de Veilix. Toutes les places sont prises pour le moment.\n\n"
        f"Vous êtes en position {position} sur la liste d'attente. Dès qu'une place se libère, "
        "votre code personnel vous est envoyé automatiquement à cette adresse.",
        f"Thank you for signing up for the Veilix {PHASE_NAMES_EN[phase]}. All seats are taken for now.\n\n"
        f"You are number {position} on the waitlist. As soon as a seat becomes available, "
        "your personal code will be sent to this address automatically.",
    ))


def send_beta_code_expired(to_email: str, signup_url: str, opening: datetime | None = None) -> None:
    if opening is not None:
        _send_text(to_email, "Votre code d'accès Veilix a expiré", _bilingual(
            "Votre code d'accès à la bêta privée n'a pas été utilisé à temps : il a expiré.\n\n"
            f"Vous n'en avez plus besoin : Veilix est ouvert à tous à partir du {day_fr(opening)}, sans code, avec {config.TRIAL_DAYS} jours d'essai gratuit de l'offre Pro :\n{signup_url}",
            "Your private beta access code was not used in time: it has expired.\n\n"
            f"You no longer need it: Veilix is open to everyone from {day_en(opening)}, with no code and a {config.TRIAL_DAYS}-day free trial of the Pro plan:\n{signup_url}",
        ))
        return
    _send_text(to_email, "Votre code d'accès Veilix a expiré", _bilingual(
        "Votre code d'accès à la bêta n'a pas été utilisé à temps : il a expiré et votre place a été proposée à la personne suivante.\n\n"
        f"Vous pouvez vous réinscrire ici pour reprendre une place dans la liste d'attente :\n{signup_url}",
        "Your beta access code was not used in time: it has expired and your seat has been offered to the next person.\n\n"
        f"You can sign up again here to get back on the waitlist:\n{signup_url}",
    ))


def send_feedback_due(to_email: str, due_at: datetime, form_url: str, final: bool) -> None:
    kind = "votre retour final" if final else "votre retour"
    kind_en = "Your final feedback" if final else "Your feedback"
    _send_text(to_email, f"C'est le moment d'envoyer {kind} sur la bêta Veilix", _bilingual(
        f"{kind[0].upper()}{kind[1:]} sur la bêta est attendu au plus tard le {date_fr(due_at)}.\n\n"
        f"Le formulaire prend quelques minutes. Ce lien l'ouvre directement dans votre tableau de bord :\n{form_url}\n\n"
        "Sans retour à cette date, vous recevrez un rappel, puis l'accès à la bêta sera suspendu 48 heures plus tard.",
        f"{kind_en} on the beta is expected by {date_en(due_at)} at the latest.\n\n"
        f"The form takes a few minutes. This link opens it directly in your dashboard:\n{form_url}\n\n"
        "Without feedback by that date, you will receive a reminder, then your beta access will be suspended 48 hours later.",
    ))


def send_feedback_reminder(to_email: str, due_at: datetime, form_url: str) -> None:
    _send_text(to_email, "Rappel : votre retour sur la bêta Veilix est attendu", _bilingual(
        f"Votre retour sur la bêta était attendu le {date_fr(due_at)} et nous ne l'avons pas encore reçu.\n\n"
        f"Il ne prend que quelques minutes. Ce lien ouvre directement le formulaire :\n{form_url}\n\n"
        "Sans retour dans les 48 heures, votre accès à la bêta sera suspendu automatiquement. "
        "Il sera réactivé dès réception de votre retour si la bêta est toujours en cours.\n\n"
        "Un problème technique vous empêche de répondre ? Écrivez-nous en réponse à ce message.",
        f"Your feedback on the beta was expected on {date_en(due_at)} and we have not received it yet.\n\n"
        f"It only takes a few minutes. This link opens the form directly:\n{form_url}\n\n"
        "Without feedback within 48 hours, your beta access will be suspended automatically. "
        "It will be reactivated as soon as we receive your feedback, if the beta is still running.\n\n"
        "Is a technical problem preventing you from answering? Reply to this message.",
    ))


def send_beta_suspended(to_email: str, form_url: str) -> None:
    _send_text(to_email, "Votre accès à la bêta Veilix est suspendu", _bilingual(
        "Nous n'avons pas reçu votre retour dans les 48 heures suivant le rappel : votre accès à la bêta est suspendu. "
        "Vos alias et vos données sont conservés.\n\n"
        f"Envoyez votre retour avec ce lien pour réactiver l'accès immédiatement :\n{form_url}",
        "We did not receive your feedback within 48 hours of the reminder: your beta access is suspended. "
        "Your aliases and your data are kept.\n\n"
        f"Send your feedback with this link to reactivate access immediately:\n{form_url}",
    ))


def send_beta_reactivated(to_email: str) -> None:
    _send_text(to_email, "Votre accès à la bêta Veilix est réactivé", _bilingual(
        "Merci pour votre retour. Votre accès à la bêta est de nouveau actif.",
        "Thank you for your feedback. Your beta access is active again.",
    ))


def _review_invitation() -> tuple[str, str]:
    if not TRUSTPILOT_REVIEW_URL:
        return "", ""
    return (
        "Si vous le souhaitez, vous pouvez partager votre expérience de Veilix, positive comme négative, sur Trustpilot :\n"
        f"{TRUSTPILOT_REVIEW_URL}\n"
        "C'est entièrement facultatif et sans aucune incidence sur votre accès ou votre offre.\n\n",
        "If you wish, you can share your experience of Veilix, positive or negative, on Trustpilot:\n"
        f"{TRUSTPILOT_REVIEW_URL}\n"
        "This is entirely optional and has no effect on your access or your plan.\n\n",
    )


def send_beta_closing(to_email: str, phase: str, launch_at: datetime | None = None) -> None:
    launch = f"le {day_fr(launch_at)}" if launch_at else "prochainement"
    launch_en = f"on {day_en(launch_at)}" if launch_at else "soon"
    next_step = (
        f"Votre Pack de lancement reste actif jusqu'au lancement officiel, {launch}. Il continue ensuite avec {config.BETA_TESTER_FREE_DAYS} jours offerts : "
        "il vous suffira d'enregistrer une carte bancaire, aucun prélèvement n'aura lieu pendant cette période. "
        "Sans carte enregistrée, l'accès sera coupé."
        if phase == "private" else
        f"Votre abonnement continue normalement. Le lancement officiel de Veilix a lieu {launch}."
    )
    next_step_en = (
        f"Your Launch pack stays active until the official launch, {launch_en}. It then continues with {config.BETA_TESTER_FREE_DAYS} days free: "
        "you will only need to register a credit card, and no payment will be taken during this period. "
        "Without a registered card, access will be cut off."
        if phase == "private" else
        f"Your subscription continues as usual. The official launch of Veilix takes place {launch_en}."
    )
    review, review_en = _review_invitation()
    _send_text(to_email, f"Fin de la {PHASE_NAMES[phase]} Veilix", _bilingual(
        f"La {PHASE_NAMES[phase]} de Veilix est terminée. Merci pour votre participation et vos retours.\n\n"
        f"{review}"
        f"{next_step}\n\n"
        "Vous pouvez à tout moment quitter Veilix et supprimer vos données depuis votre tableau de bord.",
        f"The Veilix {PHASE_NAMES_EN[phase]} is over. Thank you for taking part and for your feedback.\n\n"
        f"{review_en}"
        f"{next_step_en}\n\n"
        "You can leave Veilix and delete your data from your dashboard at any time.",
    ))


def send_launch_waitlist(to_email: str, launch_at: datetime | None, leave_url: str, one_click_url: str | None = None) -> None:
    when = f"le {day_fr(launch_at)}" if launch_at else "très bientôt"
    when_en = f"on {day_en(launch_at)}" if launch_at else "very soon"
    _send_text(to_email, "Vous serez prévenu du lancement de Veilix", _bilingual(
        "Merci pour votre intérêt. Votre adresse est bien inscrite sur la liste d'attente de Veilix.\n\n"
        f"Veilix ouvre {when}. Nous vous écrirons ce jour-là, une seule fois, puis votre adresse sera effacée de la liste. "
        "D'ici là, elle reste chiffrée et ne sert à rien d'autre.\n\n"
        f"Pour quitter la liste à tout moment :\n{leave_url}",
        "Thank you for your interest. Your address is now on the Veilix waitlist.\n\n"
        f"Veilix opens {when_en}. We will write to you that day, only once, and your address will then be erased from the list. "
        "Until then, it stays encrypted and is used for nothing else.\n\n"
        f"To leave the list at any time:\n{leave_url}",
    ), _unsubscribe_headers(one_click_url))


def send_launch_confirm(to_email: str, confirm_url: str) -> None:
    _send_text(to_email, "Confirmez votre inscription à Veilix / Confirm your Veilix signup", _bilingual(
        "Quelqu'un, sans doute vous, a demandé à être prévenu de l'ouverture de Veilix avec cette adresse.\n\n"
        f"Pour confirmer votre inscription sur la liste d'attente :\n{confirm_url}\n\n"
        "Si ce n'est pas vous, ignorez ce message : sans confirmation, l'adresse est effacée sous 7 jours "
        "et vous ne recevrez rien d'autre.",
        "Someone, probably you, asked to be notified when Veilix opens using this address.\n\n"
        f"To confirm your place on the waitlist:\n{confirm_url}\n\n"
        "If this was not you, ignore this message: without confirmation, the address is erased within 7 days "
        "and you will receive nothing else.",
    ))


def send_launch_open(to_email: str, pricing_url: str, public_beta: bool = False) -> None:
    opening = (
        "Vous nous aviez demandé de vous prévenir : la bêta publique de Veilix est ouverte à tous.\n\n"
        if public_beta else
        "Vous nous aviez demandé de vous prévenir : Veilix est ouvert à tous.\n\n"
    )
    opening_en = (
        "You asked us to let you know: the Veilix public beta is open to everyone.\n\n"
        if public_beta else
        "You asked us to let you know: Veilix is open to everyone.\n\n"
    )
    _send_text(to_email, "La bêta publique de Veilix est ouverte" if public_beta else "Veilix est ouvert", _bilingual(
        f"{opening}"
        "Un alias différent pour chaque site, sans e-mail ni mot de passe pour vous connecter, "
        "avec un essai gratuit de 14 jours sur le plan Pro (moyen de paiement requis). "
        "Le Pack de lancement, limité à 100 exemplaires, se paie dès l'abonnement et reste remboursable pendant 14 jours.\n\n"
        f"Choisir votre offre :\n{pricing_url}\n\n"
        "Votre adresse vient d'être effacée de la liste d'attente : vous ne recevrez pas d'autre message de notre part.",
        f"{opening_en}"
        "A different alias for every site, with no email or password to sign in, "
        "and a 14-day free trial on the Pro plan (payment method required). "
        "The Launch pack, limited to 100 copies, is paid when you subscribe and can be refunded for 14 days.\n\n"
        f"Choose your plan:\n{pricing_url}\n\n"
        "Your address has just been erased from the waitlist: you will not receive any other message from us.",
    ))


def _unsubscribe_headers(one_click_url: str | None) -> dict | None:
    return {"h:List-Unsubscribe": f"<{one_click_url}>", "h:List-Unsubscribe-Post": "List-Unsubscribe=One-Click"} if one_click_url else None


def send_interest_confirm(to_email: str, confirm_url: str) -> None:
    _send_text(to_email, "Confirmez votre adresse / Confirm your address", _bilingual(
        "Quelqu'un, sans doute vous, a demandé à recevoir trois messages de Veilix en dix jours à cette adresse.\n\n"
        f"Pour les recevoir :\n{confirm_url}\n\n"
        "Si ce n'est pas vous, ignorez ce message : sans confirmation, l'adresse est effacée sous 7 jours "
        "et vous ne recevrez rien d'autre.",
        "Someone, probably you, asked to receive three messages from Veilix over ten days at this address.\n\n"
        f"To receive them:\n{confirm_url}\n\n"
        "If this was not you, ignore this message: without confirmation, the address is erased within 7 days "
        "and you will receive nothing else.",
    ))


def _interest_messages() -> tuple[tuple[str, str, str], ...]:
    site = config.FRONTEND_URL
    return (
        (
            "Veilix, une adresse différente par site",
            "Merci de votre intérêt. Voici l'essentiel.\n\n"
            "Sur chaque site, vous donnez un alias à la place de votre adresse. Les messages arrivent dans votre boîte habituelle, et vous répondez depuis l'alias. "
            "Un site vous écrit trop, ou laisse fuiter ses données ? Vous coupez son alias, les autres continuent.\n\n"
            f"Essayer la démonstration, sans rien créer :\n{site}/\n\n"
            f"Les tarifs :\n{site}/pricing",
            "Thank you for your interest. Here is what matters.\n\n"
            "On each site, you give an alias instead of your address. Messages reach your usual inbox, and you reply from the alias. "
            "A site writes too much, or leaks its data? You switch off its alias, the others keep working.\n\n"
            f"Try the demo, without creating anything:\n{site}/en\n\n"
            f"Pricing:\n{site}/en/pricing",
        ),
        (
            "Pourquoi votre adresse circule",
            "Votre adresse est la même partout : boutiques, livraisons, billets, newsletters. Il suffit qu'un seul de ces sites la revende ou se fasse pirater pour qu'elle circule, et vous ne savez pas lequel.\n\n"
            "Changer d'adresse ne règle rien si vous redonnez la nouvelle aux mêmes sites. Avec un alias par site, le nom de l'alias désigne la source, et le couper suffit.\n\n"
            f"Vérifier si votre adresse a déjà fuité, et quoi faire :\n{site}/adresse-mail-piratee",
            "Your address is the same everywhere: shops, deliveries, tickets, newsletters. It takes only one of these sites selling it or being hacked for it to circulate, and you do not know which one.\n\n"
            "Changing your address solves nothing if you give the new one to the same sites. With one alias per site, the alias tells you the source, and switching it off is enough.\n\n"
            f"Check whether your address has already leaked, and what to do:\n{site}/en/hacked-email-address",
        ),
        (
            "Dernier message : essayer, ou en rester là",
            "C'est le dernier message que vous recevez de nous. Votre adresse est effacée de cette liste juste après cet envoi.\n\n"
            "Si vous voulez essayer : Pro est gratuit pendant 14 jours, puis coûte 36 € par an ou 4,50 € par mois. Un moyen de paiement est demandé au départ, rien n'est débité avant la fin de l'essai, et vous arrêtez en ligne.\n\n"
            f"Essayer 14 jours :\n{site}/pricing\n\n"
            "Si Veilix n'est pas pour vous, vous n'avez rien à faire.",
            "This is the last message you receive from us. Your address is erased from this list right after this message is sent.\n\n"
            "If you want to try: Pro is free for 14 days, then costs €36 per year or €4.50 per month. A payment method is required to start, nothing is charged before the trial ends, and you stop online.\n\n"
            f"Try it for 14 days:\n{site}/en/pricing\n\n"
            "If Veilix is not for you, you have nothing to do.",
        ),
    )


def send_interest_message(to_email: str, step: int, leave_url: str, one_click_url: str | None = None) -> None:
    messages = _interest_messages()
    subject, french, english = messages[step]
    if step + 1 < len(messages):
        french += f"\n\nPour ne plus recevoir ces messages et effacer votre adresse :\n{leave_url}"
        english += f"\n\nTo stop these messages and erase your address:\n{leave_url}"
    _send_text(to_email, subject, _bilingual(french, english), _unsubscribe_headers(one_click_url))


def send_reply_undelivered(to_email: str, alias_email: str, correspondent: str) -> None:
    _send_text(to_email, "Votre réponse via Veilix n'a pas pu être remise", (
        "Bonjour,\n\n"
        f"La réponse envoyée depuis votre alias {alias_email} à {correspondent} n'a pas pu être remise : "
        "elle a été refusée, le plus souvent par le serveur du destinataire, parfois parce que son texte est trop long.\n\n"
        "Vérifiez l'adresse de votre correspondant. Votre adresse personnelle ne lui a pas été communiquée.\n\n"
        "--\n\n"
        f"Your reply sent from your alias {alias_email} to {correspondent} could not be delivered: "
        "it was refused, most often by the recipient's server, sometimes because its text is too long. Your personal address was not disclosed."
    ))


def send_forward_undelivered(to_email: str, alias_email: str) -> None:
    _send_text(to_email, "Un message pour votre alias Veilix n'a pas pu être remis", _bilingual(
        f"Un message reçu par votre alias {alias_email} n'a pas pu vous être remis : "
        "il a été refusé en chemin, le plus souvent à cause d'une pièce jointe d'un format bloqué.\n\n"
        "Si vous attendiez ce message, demandez à son expéditeur de vous le renvoyer sans cette pièce jointe "
        "ou sous un autre format. Le nombre de messages non remis est indiqué pour chaque alias dans votre tableau de bord.",
        f"A message received by your alias {alias_email} could not be delivered to you: "
        "it was refused on its way, most often because of an attachment in a blocked format.\n\n"
        "If you were expecting this message, ask its sender to send it again without that attachment "
        "or in another format. The number of undelivered messages is shown for each alias in your dashboard.",
    ))


def send_forward_limit_reached(to_email: str, alias_email: str, dashboard_url: str) -> None:
    _send_text(to_email, "Votre alias Veilix reçoit un volume inhabituel de messages", _bilingual(
        f"Votre alias {alias_email} a atteint sa limite de messages. "
        "Les suivants, réponses comprises, sont mis en attente et transmis plus tard. Si le volume continue, certains peuvent être abandonnés.\n\n"
        "Si vous n'attendiez pas ce volume, bloquez l'expéditeur ou désactivez cet alias depuis votre tableau de bord :\n"
        f"{dashboard_url}",
        f"Your alias {alias_email} has reached its message limit. "
        "Further messages, including replies, are delayed and delivered later. If the volume continues, some of them may be dropped.\n\n"
        "If you were not expecting this volume, block the sender or turn off this alias from your dashboard:\n"
        f"{dashboard_url}",
    ))


def send_role_message(to_email: str, recipient: str, raw: bytes) -> None:
    cut = " Il est coupé après 1 Mio." if len(raw) > ROLE_COPY_BYTES else ""
    send_message({
        "from":             _noreply(),
        "to":               to_email,
        "subject":          f"Message reçu à {recipient}",
        "text":             f"Un message a été adressé à {recipient}. L'original est en pièce jointe.{cut}",
        "o:tracking":       "no",
        "h:Auto-Submitted": "auto-generated",
    }, [("attachment", ("message.eml", raw[:ROLE_COPY_BYTES], "application/octet-stream"))])


def send_pgp_paused(to_email: str, pricing_url: str) -> None:
    _send_text(to_email, "Vos messages Veilix ne sont plus chiffrés", _bilingual(
        "Votre offre n'inclut plus le Pack : les messages transférés par vos alias ne sont plus chiffrés avec votre clé OpenPGP "
        "et vous parviennent désormais en clair. Votre clé reste enregistrée et le chiffrement reprendra dès que vous reviendrez au Pack.\n\n"
        f"Revenir au Pack :\n{pricing_url}\n\n"
        "Si vous ne voulez plus recevoir de messages en clair, désactivez vos alias depuis votre tableau de bord.",
        "Your plan no longer includes the Pack: messages forwarded by your aliases are no longer encrypted with your OpenPGP key "
        "and now reach you in clear text. Your key is still saved and encryption will resume as soon as you return to the Pack.\n\n"
        f"Return to the Pack:\n{pricing_url}\n\n"
        "If you no longer want to receive messages in clear text, turn off your aliases from your dashboard.",
    ))


def send_pgp_expiry(to_email: str, expiration: datetime, settings_url: str) -> None:
    expired = expiration <= datetime.now(timezone.utc)
    expires_at = expiration.astimezone(timezone.utc).replace(tzinfo=None)
    french = "a expiré" if expired else "expire bientôt"
    english = "has expired" if expired else "expires soon"
    _send_text(to_email, f"Votre clé OpenPGP {french} / Your OpenPGP key {english}", _bilingual(
        f"La clé OpenPGP qui chiffre les messages de vos alias {french} (date d'expiration : {date_fr(expires_at)}). "
        "Vos messages restent chiffrés avec elle, et votre logiciel de messagerie peut continuer à les ouvrir.\n\n"
        f"Prolongez cette clé ou créez-en une nouvelle, puis enregistrez-la dans vos paramètres :\n{settings_url}",
        f"The OpenPGP key that encrypts your aliases' messages {english} (expiry date: {date_en(expires_at)}). "
        "Your messages are still encrypted with it, and your mail software can still open them.\n\n"
        f"Extend this key or create a new one, then save it in your settings:\n{settings_url}",
    ))


def send_payment_required(to_email: str, pricing_url: str, free_days: int) -> None:
    _send_text(to_email, "Veilix est lancé : ajoutez votre carte pour garder votre accès", _bilingual(
        "Veilix est officiellement lancé. Comme annoncé à la fin de la bêta privée, votre Pack de lancement continue "
        f"avec {free_days} jours offerts dès que vous enregistrez une carte bancaire. Aucun prélèvement n'a lieu pendant cette période.\n\n"
        "En attendant, l'accès à votre tableau de bord est suspendu et vos alias ne transfèrent plus les messages. Vos alias et vos données sont conservés. "
        f"Votre exemplaire du Pack vous est réservé {config.PACK_SEAT_HOLD_DAYS} jours ; sans carte d'ici là, il est remis en vente.\n\n"
        f"Enregistrer votre carte :\n{pricing_url}\n\n"
        "Vous pouvez aussi quitter Veilix et supprimer vos données depuis votre tableau de bord.",
        "Veilix has officially launched. As announced at the end of the private beta, your Launch pack continues "
        f"with {free_days} days free as soon as you register a credit card. No payment is taken during this period.\n\n"
        "In the meantime, access to your dashboard is suspended and your aliases no longer forward messages. Your aliases and your data are kept. "
        f"Your copy of the pack is reserved for {config.PACK_SEAT_HOLD_DAYS} days; without a card by then, it goes back on sale.\n\n"
        f"Register your card:\n{pricing_url}\n\n"
        "You can also leave Veilix and delete your data from your dashboard.",
    ))


def send_trial_already_used(to_email: str, pricing_url: str) -> None:
    _send_text(to_email, "Votre carte a déjà servi à un essai gratuit", _bilingual(
        "L'essai gratuit du plan Pro est limité à une fois par carte, et celle que vous avez enregistrée a déjà servi à un essai ou n'a pas pu être vérifiée. "
        "Cet abonnement a donc été annulé. Rien n'a été débité.\n\n"
        f"Votre clé existe toujours. Pour l'utiliser, choisissez une offre, payée dès la souscription et remboursable pendant 14 jours :\n{pricing_url}",
        "The Pro free trial is limited to one per card, and the card you added has already been used for a trial or could not be verified. "
        "This subscription has therefore been cancelled. Nothing was charged.\n\n"
        f"Your key still exists. To use it, choose a plan, paid when you subscribe and refundable for 14 days:\n{pricing_url}",
    ))


def send_pack_sold_out(to_email: str, pricing_url: str, refunded: bool) -> None:
    if refunded:
        subject = "Pack de lancement épuisé : votre paiement est remboursé"
        outcome = (
            "Votre abonnement au Pack a donc été résilié et le montant payé vous est remboursé intégralement, "
            "sur le moyen de paiement utilisé, dans les prochains jours."
        )
        outcome_en = (
            "Your Launch pack subscription has therefore been cancelled and the amount paid will be refunded in full "
            "to the payment method you used within the next few days."
        )
    else:
        subject = "Pack de lancement épuisé : votre abonnement est résilié"
        outcome = (
            "Votre abonnement au Pack a donc été résilié. Si un montant a été prélevé, notre équipe termine elle-même le remboursement "
            "et vous rend tout ce qui vous est dû. Vous n'avez rien à faire. Une question ? Répondez à ce message."
        )
        outcome_en = (
            "Your Launch pack subscription has therefore been cancelled. If you were charged, our team is completing the refund itself "
            "and will return everything you are owed. You have nothing to do. Any question? Reply to this message."
        )
    _send_text(to_email, subject, _bilingual(
        f"Les 100 Packs de lancement ont tous trouvé preneur juste avant la validation de votre paiement. {outcome}\n\n"
        f"Vous pouvez choisir l'offre Pro pour garder votre compte :\n{pricing_url}",
        f"All 100 Launch packs were taken just before your payment went through. {outcome_en}\n\n"
        f"You can choose the Pro plan to keep your account:\n{pricing_url}",
    ))


OFFER_NAMES = {"pro-mensuel": "Pro mensuel", "pro-annuel": "Pro annuel", "pack": "Pack de lancement"}
OFFER_NAMES_EN = {"pro-mensuel": "Pro, monthly", "pro-annuel": "Pro, yearly", "pack": "Launch pack"}


def _amount(cents: int, currency: str) -> tuple[str, str]:
    value = f"{cents / 100:.2f}"
    if currency == "eur":
        return f"{value.replace('.', ',')} €", f"€{value}"
    return f"{value.replace('.', ',')} {currency.upper()}", f"{value} {currency.upper()}"


@dataclass(frozen=True)
class Seller:
    name: str
    address: str
    phone: str
    siret: str
    rcs: str


@dataclass(frozen=True)
class ContractDetails:
    offer: str
    amount: int
    currency: str
    monthly: bool
    aliases: int | None
    inboxes: int | None
    seat: int | None
    subscribed_on: date
    withdraw_until: date | None
    trial: bool
    late: bool
    suspended: bool
    frozen: bool
    switching: bool
    ends: datetime | None
    period_end: datetime | None
    reference: str


def _noon(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, 12)


def _price(details: ContractDetails) -> tuple[str, str]:
    amount, amount_en = _amount(details.amount, details.currency)
    return f"{amount} par {'mois' if details.monthly else 'an'}", f"{amount_en} per {'month' if details.monthly else 'year'}"


def _included(details: ContractDetails) -> tuple[str, str]:
    aliases, aliases_en = "alias illimités", "unlimited aliases"
    if details.aliases is not None:
        aliases, aliases_en = f"{details.aliases} alias actifs", f"{details.aliases} active aliases"
    content = f"{aliases}, {details.inboxes} boîtes de réception, réponse depuis l'alias, blocage d'expéditeurs"
    content_en = f"{aliases_en}, {details.inboxes} inboxes, replies from the alias, sender blocking"
    if details.seat:
        content += ", chiffrement PGP, API, signalement des expéditeurs inhabituels"
        content_en += ", PGP encryption, API, unusual sender alerts"
        if config.CUSTOM_DOMAINS_ENABLED:
            content += ", domaines personnalisés"
            content_en += ", custom domains"
    return content, content_en


def _schedule(details: ContractDetails) -> tuple[str, str]:
    if details.period_end is None or details.ends is not None:
        return "", ""
    if details.trial:
        return (
            f"    Essai gratuit jusqu'au {date_fr(details.period_end)}\n    Premier paiement : le {day_fr(details.period_end)}, sauf résiliation avant cette date\n",
            f"    Free trial until {date_en(details.period_end)}\n    First payment: {day_en(details.period_end)}, unless you cancel before\n",
        )
    return f"    Prochain renouvellement : le {day_fr(details.period_end)}\n", f"    Next renewal: {day_en(details.period_end)}\n"


def _seat(details: ContractDetails) -> tuple[str, str]:
    if details.offer != "pack":
        return "", ""
    if details.seat:
        return f"    Exemplaire : n° {details.seat} sur 100\n", f"    Copy: no. {details.seat} of 100\n"
    return (
        "    Votre exemplaire et les avantages du Pack vous sont attribués au premier paiement, dans la limite des exemplaires disponibles\n",
        "    Your copy and the benefits of the pack are assigned with the first payment, as long as copies are available\n",
    )


def _future(details: ContractDetails) -> tuple[str, str]:
    if details.ends is not None:
        return (
            f"Vous avez demandé la résiliation de cet abonnement : il prend fin le {date_fr(details.ends)}.",
            f"You have asked to cancel this subscription: it ends on {date_en(details.ends)}.",
        )
    return (
        f"L'abonnement se renouvelle automatiquement chaque {'mois' if details.monthly else 'année'}, jusqu'à votre résiliation.",
        f"The subscription renews automatically every {'month' if details.monthly else 'year'}, until you cancel.",
    )


def _seller_lines(seller: Seller | None) -> tuple[str, str]:
    if seller is None:
        return (
            f"Le vendeur est identifié ici : {config.FRONTEND_URL}/mentions-legales\nE-mail : {SUPPORT_EMAIL}",
            f"The seller is identified here: {config.FRONTEND_URL}/en/legal-notice\nEmail: {SUPPORT_EMAIL}",
        )
    return (
        f"{seller.name} (Veilix)\n{seller.address}\nSIRET {seller.siret}, RCS {seller.rcs}\nTéléphone : {seller.phone}\nE-mail : {SUPPORT_EMAIL}",
        f"{seller.name} (Veilix)\n{seller.address}\nSIRET {seller.siret}, RCS {seller.rcs}\nPhone: {seller.phone}\nEmail: {SUPPORT_EMAIL}",
    )


def _withdrawal(details: ContractDetails, named: str, subscribed: datetime, language: str) -> tuple[str, str]:
    if details.withdraw_until is None:
        return "", ""
    limit = _noon(details.withdraw_until)
    if language == "fr":
        return (
            "DROIT DE RÉTRACTATION\n\n"
            f"Vous pouvez renoncer à ce contrat sans donner de motif jusqu'au {day_fr(limit)} inclus, et être remboursé intégralement dans les 14 jours. "
            f"Le plus simple est de le faire en ligne : {config.FRONTEND_URL}/retractation\n"
            "Vous pouvez aussi renvoyer le formulaire placé à la fin de ce message.\n\n",
            "\n\nFORMULAIRE DE RÉTRACTATION\n\n"
            "(Veuillez compléter et renvoyer le présent formulaire uniquement si vous souhaitez vous rétracter du contrat.)\n\n"
            f"À l'attention de {named} :\n"
            "Je vous notifie par la présente ma rétractation du contrat portant sur la prestation de services ci-dessous :\n"
            f"Abonnement Veilix {OFFER_NAMES[details.offer]}, référence {details.reference}\n"
            f"Commandé le : {day_fr(subscribed)}\n"
            "Nom du consommateur :\nAdresse du consommateur :\nSignature du consommateur (uniquement en cas de notification du présent formulaire sur papier) :\nDate :",
        )
    return (
        "RIGHT OF WITHDRAWAL\n\n"
        f"You can withdraw from this contract without giving a reason until {day_en(limit)} included, and be refunded in full within 14 days. "
        f"The easiest way is online: {config.FRONTEND_URL}/en/withdrawal\n"
        "You can also send back the form at the end of this message.\n\n",
        "\n\nWITHDRAWAL FORM\n\n"
        "(Complete and return this form only if you wish to withdraw from the contract.)\n\n"
        f"To {named}:\n"
        "I hereby give notice that I withdraw from my contract for the provision of the following service:\n"
        f"Veilix subscription, {OFFER_NAMES_EN[details.offer]}, reference {details.reference}\n"
        f"Ordered on: {day_en(subscribed)}\n"
        "Name of consumer:\nAddress of consumer:\nSignature of consumer (only if this form is notified on paper):\nDate:",
    )


def send_contract(to_email: str, details: ContractDetails, seller: Seller | None, mediator: dict, terms: str) -> None:
    price, price_en = _price(details)
    included, included_en = _included(details)
    schedule, schedule_en = _schedule(details)
    owner, owner_en = _seller_lines(seller)
    seat, seat_en = _seat(details)
    future, future_en = _future(details)
    named = f"{seller.name}, {seller.address}, {SUPPORT_EMAIL}" if seller else f"Veilix, {SUPPORT_EMAIL}"
    referee = f"{mediator['name']}, {mediator['street']}, {mediator['city']}\n{mediator['site']}\n{mediator['email']}, {mediator['phone']}"
    subscribed = _noon(details.subscribed_on)
    right, form = _withdrawal(details, named, subscribed, "fr")
    right_en, form_en = _withdrawal(details, named, subscribed, "en")
    french = (
        "Votre abonnement Veilix est confirmé. Ce message confirme votre contrat : conservez-le, avec les conditions jointes.\n\n"
        "VOTRE ABONNEMENT\n\n"
        f"    Offre : {OFFER_NAMES[details.offer]}\n"
        f"    Prix : {price}, TVA non applicable, article 293 B du CGI\n"
        f"    Comprend : {included}\n"
        f"{seat}"
        f"    Souscrit le : {day_fr(subscribed)}\n"
        f"{schedule}"
        f"    Référence : {details.reference}\n\n"
        "Le service est actif dès maintenant et s'utilise depuis un navigateur à jour. "
        f"{future}\n\n"
        "RÉSILIER\n\n"
        f"Vous pouvez résilier à tout moment, sans frais, même sans votre clé : {config.FRONTEND_URL}/resiliation\n"
        "La résiliation prend effet à la fin de la période en cours.\n\n"
        f"{right}"
        "GARANTIES\n\n"
        "La garantie légale de conformité couvre votre abonnement pendant toute sa durée. Vous bénéficiez aussi de la garantie des vices cachés. Leur contenu figure à l'article 9 des conditions de vente jointes.\n\n"
        f"VENDEUR\n\n{owner}\n\n"
        f"MÉDIATEUR DE LA CONSOMMATION\n\nSi notre réponse à une réclamation ne vous convient pas, vous pouvez saisir gratuitement :\n{referee}"
        f"{form}"
    )
    english = (
        "Your Veilix subscription is confirmed. This message confirms your contract: please keep it, along with the attached terms.\n\n"
        "YOUR SUBSCRIPTION\n\n"
        f"    Plan: {OFFER_NAMES_EN[details.offer]}\n"
        f"    Price: {price_en}, VAT not applicable, article 293 B of the French General Tax Code\n"
        f"    Includes: {included_en}\n"
        f"{seat_en}"
        f"    Taken out on: {day_en(subscribed)}\n"
        f"{schedule_en}"
        f"    Reference: {details.reference}\n\n"
        "The service is active now and works in any up-to-date browser. "
        f"{future_en}\n\n"
        "CANCELLING\n\n"
        f"You can cancel at any time, free of charge, even without your key: {config.FRONTEND_URL}/en/cancellation\n"
        "Cancellation takes effect at the end of the current period.\n\n"
        f"{right_en}"
        "GUARANTEES\n\n"
        "The legal guarantee of conformity covers your subscription for its whole duration. You also have the guarantee against hidden defects. They are set out in article 9 of the attached terms of sale.\n\n"
        f"SELLER\n\n{owner_en}\n\n"
        f"CONSUMER MEDIATOR\n\nIf our reply to a complaint does not satisfy you, you can use this service free of charge:\n{referee}"
        f"{form_en}"
    )
    files = [("attachment", ("conditions-veilix.txt", terms.encode("utf-8-sig"), "text/plain"))]
    _send_text(to_email, "Confirmation de votre abonnement Veilix", _bilingual(french, english), files=files)


def _after_cancellation(details: ContractDetails, over: bool, erased: bool) -> tuple[str, str]:
    if erased:
        right = right_en = ""
        if details.withdraw_until and not details.trial:
            right = f"Cette suppression ne rembourse pas votre abonnement. Jusqu'au {day_fr(_noon(details.withdraw_until))} inclus, vous pouvez encore vous rétracter et être remboursé, même sans votre clé :\n{config.FRONTEND_URL}/retractation\n\n"
            right_en = f"This deletion does not refund your subscription. Until {day_en(_noon(details.withdraw_until))} inclusive, you can still withdraw and be refunded, even without your key:\n{config.FRONTEND_URL}/en/withdrawal\n\n"
        return (
            f"Votre contrat est terminé. Votre compte et vos alias ont été supprimés, comme vous l'avez demandé. Aucun nouveau paiement ne sera prélevé.\n\n{right}",
            f"Your contract has ended. Your account and your aliases have been deleted, as you requested. No further payment will be taken.\n\n{right_en}",
        )
    pack = details.offer == "pack"
    if over:
        seat = " Votre exemplaire du Pack et son prix garanti sont perdus." if pack else ""
        seat_en = " Your copy of the pack and its locked price are lost." if pack else ""
        return (
            f"Votre contrat est terminé. Vos alias ne transfèrent plus les messages. Ils restent conservés et fonctionnent de nouveau si vous reprenez un abonnement.{seat}\n\n"
            f"Pour reprendre un abonnement :\n{config.FRONTEND_URL}/pricing\n\n",
            f"Your contract has ended. Your aliases no longer forward messages. They are kept and work again if you take out a new subscription.{seat_en}\n\n"
            f"To take out a new subscription:\n{config.FRONTEND_URL}/en/pricing\n\n",
        )
    seat = " Votre exemplaire du Pack et son prix garanti seront alors perdus." if pack else ""
    seat_en = " Your copy of the pack and its locked price will then be lost." if pack else ""
    payment = "L'abonnement ne sera pas renouvelé. Le paiement déjà en attente peut encore être prélevé." if details.late else "Aucun nouveau paiement ne sera prélevé."
    payment_en = "The subscription will not renew. The payment already pending may still be taken." if details.late else "No further payment will be taken."
    stop = "Vos alias ne transfèrent plus les messages." if details.suspended else "Ensuite, vos alias ne transféreront plus les messages."
    stop_en = "Your aliases no longer forward messages." if details.suspended else "After that, your aliases will stop forwarding messages."
    until = "Votre accès reste suspendu jusqu'à cette date, sauf paiement de la somme due." if details.suspended else "Jusqu'à cette date, rien ne change."
    until_en = "Your access stays suspended until that date, unless the amount due is paid." if details.suspended else "Until that date, nothing changes."
    return (
        f"{until} {payment}\n"
        f"{stop} Ils restent conservés et fonctionnent de nouveau si vous reprenez un abonnement.{seat}\n\n"
        f"Si vous changez d'avis avant cette date, reprenez votre abonnement ici :\n{config.FRONTEND_URL}/settings?onglet=abonnement\n\n",
        f"{until_en} {payment_en}\n"
        f"{stop_en} They are kept and work again if you take out a new subscription.{seat_en}\n\n"
        f"If you change your mind before that date, resume your subscription here:\n{config.FRONTEND_URL}/settings?onglet=abonnement\n\n",
    )


def send_cancellation(to_email: str, details: ContractDetails, ending: datetime, over: bool = False, erased: bool = False) -> None:
    after, after_en = _after_cancellation(details, over, erased)
    _send_text(to_email, "Votre résiliation est enregistrée", _bilingual(
        "Nous avons bien reçu la résiliation de votre abonnement Veilix.\n\n"
        f"    Offre : {OFFER_NAMES[details.offer]}\n"
        f"    Fin du contrat : le {date_fr(ending)} (heure de Paris)\n"
        f"    Référence : {details.reference}\n\n"
        f"{after}"
        "Si vous n'êtes pas à l'origine de cette demande, répondez-nous.",
        "We have received the cancellation of your Veilix subscription.\n\n"
        f"    Plan: {OFFER_NAMES_EN[details.offer]}\n"
        f"    End of contract: {date_en(ending)}\n"
        f"    Reference: {details.reference}\n\n"
        f"{after_en}"
        "If you did not make this request, reply to us.",
    ))


def _framed(intro: str, deadline: str, outro: str) -> tuple[str, str]:
    rule = "-" * 60
    paragraphs = "".join(f"<p>{escape(part)}</p>".replace("\n", "<br>") for part in intro.split("\n\n"))
    closing = "".join(f"<p>{escape(part)}</p>".replace("\n", "<br>") for part in outro.split("\n\n"))
    frame = f'<p style="border:2px solid #0b1630;padding:12px 16px"><strong>{escape(deadline)}</strong></p>'
    return f"{intro}\n\n{rule}\n{deadline}\n{rule}\n\n{outro}", f"{paragraphs}{frame}{closing}"


def send_renewal_notice(to_email: str, details: ContractDetails) -> None:
    price, price_en = _price(details)
    link = f"{config.FRONTEND_URL}/settings?onglet=abonnement"
    renewal = f"Votre abonnement Veilix {OFFER_NAMES[details.offer]} se renouvelle automatiquement le {day_fr(details.period_end)}, au prix de {price}."
    renewal_en = f"Your Veilix subscription, {OFFER_NAMES_EN[details.offer]}, renews automatically on {day_en(details.period_end)}, at {price_en}."
    if details.switching:
        renewal = f"Votre abonnement Veilix se renouvelle automatiquement le {day_fr(details.period_end)}. Comme vous l'avez demandé, il passe ce jour-là du Pack de lancement à l'offre {OFFER_NAMES[details.offer]}, au prix de {price}."
        renewal_en = f"Your Veilix subscription renews automatically on {day_en(details.period_end)}. As you requested, it switches that day from the Launch pack to {OFFER_NAMES_EN[details.offer]}, at {price_en}."
    if details.frozen:
        renewal = f"{renewal} Rien n'est prélevé tant que votre compte est suspendu."
        renewal_en = f"{renewal_en} Nothing is charged while your account is suspended."
    french, french_html = _framed(
        f"Bonjour,\n\n{renewal}\n\n"
        "Vous pouvez choisir de ne pas le renouveler, sans frais ni justification.",
        f"Date limite pour ne pas renouveler : le {date_fr(details.period_end)} (heure de Paris)",
        f"Pour garder votre abonnement, vous n'avez rien à faire.\n\nPour ne pas le renouveler, résiliez ici avant cette date :\n{link}",
    )
    english, english_html = _framed(
        f"Hello,\n\n{renewal_en}\n\n"
        "You can choose not to renew it, free of charge and without giving a reason.",
        f"Last date to prevent the renewal: {date_en(details.period_end)}",
        f"To keep your subscription, you have nothing to do.\n\nTo prevent the renewal, cancel here before that date:\n{link}",
    )
    html = f"{french_html}<hr>{english_html}<p>L'équipe Veilix</p>"
    _send_text(to_email, "Votre abonnement Veilix se renouvelle bientôt", f"{french}{SEPARATOR}{english}", {"html": html})


def send_first_alias(to_email: str) -> None:
    link = f"{config.FRONTEND_URL}/dashboard"
    _send_text(to_email, "Votre première adresse prend une minute", _bilingual(
        "Votre essai Veilix a commencé, et vous n'avez pas encore créé d'alias.\n\n"
        "Commencez par le site qui vous écrit le plus : créez un alias, puis remplacez votre adresse par cet alias dans les réglages de ce site. "
        "Ses prochains messages arriveront dans votre boîte habituelle, et vous pourrez les couper d'un geste.\n\n"
        f"Créer mon premier alias :\n{link}\n\n"
        "Nous n'enverrons pas d'autre rappel à ce sujet.",
        "Your Veilix trial has started, and you have not created an alias yet.\n\n"
        "Start with the site that writes to you most: create an alias, then replace your address with it in that site's settings. "
        "Its next messages will reach your usual inbox, and you can switch them off in one move.\n\n"
        f"Create my first alias:\n{link}\n\n"
        "We will not send another reminder about this.",
    ))


def send_trial_ending(to_email: str, details: ContractDetails, forwarded: int, blocked: int) -> None:
    price, price_en = _price(details)
    link = f"{config.FRONTEND_URL}/settings?onglet=abonnement"
    usage = usage_en = ""
    if forwarded or blocked:
        usage = f"Depuis le début, vos alias ont transféré {forwarded} {'messages' if forwarded > 1 else 'message'} et en ont bloqué {blocked}.\n\n"
        usage_en = f"So far, your aliases have forwarded {forwarded} {'message' if forwarded == 1 else 'messages'} and blocked {blocked}.\n\n"
    _send_text(to_email, f"Votre essai se termine le {day_fr(details.period_end)}", _bilingual(
        f"Votre essai gratuit de Veilix se termine le {date_fr(details.period_end)} (heure de Paris).\n\n"
        f"{usage}"
        f"Pour continuer, vous n'avez rien à faire : l'offre {OFFER_NAMES[details.offer]} commence ce jour-là, et le premier paiement est de {price}.\n\n"
        f"Pour arrêter, résiliez avant cette date. Rien ne sera prélevé :\n{link}",
        f"Your Veilix free trial ends on {date_en(details.period_end)}.\n\n"
        f"{usage_en}"
        f"To continue, you have nothing to do: {OFFER_NAMES_EN[details.offer]} starts that day, and the first payment is {price_en}.\n\n"
        f"To stop, cancel before that date. Nothing will be charged:\n{link}",
    ))


def _declaration(declaration) -> tuple[str, str]:
    contract, contract_en = "abonnement Veilix", "Veilix subscription"
    if declaration.offer:
        contract, contract_en = f"{contract} {OFFER_NAMES[declaration.offer]}", f"{contract_en}, {OFFER_NAMES_EN[declaration.offer]}"
    if declaration.subscribed_on:
        day = datetime(declaration.subscribed_on.year, declaration.subscribed_on.month, declaration.subscribed_on.day, 12)
        contract, contract_en = f"{contract}, souscrit le {day_fr(day)}", f"{contract_en}, taken out on {day_en(day)}"
    return (
        f"    Nom : {declaration.name}\n"
        f"    Contrat : {contract}\n"
        f"    Adresse de réception de cet accusé : {declaration.email}\n"
        f"    Envoyée le : {date_fr(declaration.submitted_at)} (heure de Paris)",
        f"    Name: {declaration.name}\n"
        f"    Contract: {contract_en}\n"
        f"    Address receiving this acknowledgement: {declaration.email}\n"
        f"    Sent on: {date_en(declaration.submitted_at)}",
    )


def send_withdrawal_receipt(declaration, refunded: int | None, currency: str, to_email: str | None = None) -> None:
    content, content_en = _declaration(declaration)
    if refunded is None:
        outcome = "Notre équipe termine le traitement. Si votre déclaration est dans le délai de rétractation, tout montant payé vous est remboursé au plus tard 14 jours après son envoi."
        outcome_en = "Our team is completing the process. If your statement was sent within the withdrawal period, any amount paid will be refunded within 14 days of it."
    elif refunded == 0:
        outcome = "Votre abonnement est résilié. Aucun montant n'est à rembourser."
        outcome_en = "Your subscription is cancelled. There is nothing to refund."
    else:
        amount, amount_en = _amount(refunded, currency)
        outcome = f"Votre abonnement est résilié et {amount} vous sont remboursés sur le moyen de paiement utilisé. Le délai d'affichage dépend de votre banque, en général 5 à 10 jours."
        outcome_en = f"Your subscription is cancelled and {amount_en} is being refunded to the payment method you used. How soon it appears depends on your bank, usually 5 to 10 days."
    _send_text(to_email or declaration.email, "Accusé de réception de votre rétractation", _bilingual(
        f"Nous avons bien reçu votre déclaration de rétractation. En voici le contenu :\n\n{content}\n\n{outcome}\n\n"
        "Conservez ce message. Si vous n'êtes pas à l'origine de cette demande, répondez-nous.",
        f"We have received your withdrawal statement. Here is its content:\n\n{content_en}\n\n{outcome_en}\n\n"
        "Please keep this message. If you did not make this request, reply to us.",
    ))


def send_withdrawal_to_support(declaration, reference: str, progress=None) -> None:
    content, _ = _declaration(declaration)
    done = ""
    if progress is not None:
        done = f"    Déjà résilié : {'oui' if progress.canceled else 'non'}\n    Déjà remboursé : {_amount(progress.refunded, progress.currency)[0]}\n"
        if progress.failed:
            done += f"    Factures à rembourser : {', '.join(progress.failed)}\n"
        if progress.repeated:
            done += "    Une rétractation a déjà été demandée par ce client (même compte, même carte ou même e-mail) : remboursement à valider à la main\n"
    _send_text(SUPPORT_EMAIL, "Rétractation à traiter", (
        f"Une déclaration de rétractation demande un traitement manuel :\n\n{content}\n    {reference}\n{done}\n"
        "À faire dans Stripe : vérifier le contrat, le résilier et rembourser les paiements au plus tard 14 jours après l'envoi."
    ))


def send_refund_to_support(reference: str, amount: int, currency: str) -> None:
    _send_text(SUPPORT_EMAIL, "Remboursement à vérifier", (
        f"Un remboursement n'a pas abouti :\n\n    Montant : {_amount(amount, currency)[0]}\n    Référence Stripe : {reference}\n\n"
        "À faire dans Stripe : ouvrir ce paiement, vérifier ce qui a déjà été rendu au client, puis lui rembourser le reste."
    ))


def send_kept_cards_to_support(customer: str, methods: list[str]) -> None:
    _send_text(SUPPORT_EMAIL, "Carte à retirer dans Stripe", (
        f"Un client a demandé la suppression de son compte, mais Stripe a refusé de retirer sa carte :\n\n    Client Stripe : {customer}\n    Moyens de paiement : {', '.join(methods)}\n\n"
        "À faire dans Stripe : ouvrir ce client, puis retirer ces moyens de paiement. Les factures doivent rester."
    ))


def send_unlinked_customer_to_support(customer: str, account: int) -> None:
    _send_text(SUPPORT_EMAIL, "Client Stripe à rattacher", (
        f"Stripe a envoyé un événement pour un client qui n'est pas celui du compte indiqué :\n\n    Client Stripe : {customer}\n    Compte Veilix : {account}\n\n"
        "Aucun accès n'a été modifié. À faire : vérifier dans Stripe si ce client a un abonnement en cours, puis le rattacher au bon compte, ou le résilier et le rembourser."
    ))


def send_unknown_price_to_support(subscription_id: str, price_id: str | None, account: int) -> None:
    _send_text(SUPPORT_EMAIL, "Prix Stripe à reconnaître", (
        f"Un abonnement en cours utilise un prix que Veilix ne connaît pas :\n\n    Abonnement Stripe : {subscription_id}\n    Prix Stripe : {price_id or 'aucun'}\n    Compte Veilix : {account}\n\n"
        "Le compte garde la dernière offre reconnue pour cet abonnement. Si aucune offre n'a encore été reconnue, ou si un Pack de lancement n'est pas réglé, il reste fermé. À faire : ouvrir cet abonnement dans Stripe. S'il s'agit d'un ancien tarif de Veilix, ajouter ce prix dans la configuration du serveur, à STRIPE_PRICE_PRO_MONTHLY_FORMER, STRIPE_PRICE_PRO_YEARLY_FORMER ou STRIPE_PRICE_PACK_YEARLY_FORMER selon l'offre. Sinon, corriger l'abonnement."
    ))


def send_wrong_mode_to_support(kind: str, live: bool) -> None:
    expected, received = ("réel", "test") if live else ("test", "réel")
    _send_text(SUPPORT_EMAIL, "Message Stripe du mauvais mode", (
        f"Veilix fonctionne avec le Stripe {expected}, mais a reçu un message du Stripe {received}. Il a été ignoré.\n\n    Type de message : {kind}\n\n"
        "À faire : vérifier dans Stripe l'adresse du webhook de chaque mode, puis la clé et le secret du webhook dans la configuration du serveur. Ils doivent venir du même mode."
    ))


def _cancellation_lines(contracts: list[tuple[dict, str | None]], english: bool) -> str:
    names, day = (OFFER_NAMES_EN, day_en) if english else (OFFER_NAMES, day_fr)
    blocks = []
    for state, token in contracts:
        name = names.get(state["offer"], "Veilix subscription" if english else "Abonnement Veilix")
        end = day(_noon(state["ends_on"])) if state["ends_on"] else "-"
        if token is None:
            outcome = f"Already cancelled: it ends on {end}." if english else f"Abonnement déjà résilié : il prend fin le {end}."
        elif english:
            outcome = f"To cancel it, with effect on {end}, open this link then confirm:\n    {config.FRONTEND_URL}/en/cancellation#t={token}"
        else:
            outcome = f"Pour le résilier, avec effet le {end}, ouvrez ce lien puis confirmez :\n    {config.FRONTEND_URL}/resiliation#t={token}"
        blocks.append(f"    {name}, {'reference' if english else 'référence'} {state['reference']}\n    {outcome}")
    return "\n\n".join(blocks)


def send_cancellation_links(to_email: str, contracts: list[tuple[dict, str | None]], days: int) -> None:
    waiting = any(token for _, token in contracts)
    validity = f"Le lien est valable {days} jours. Tant que vous n'avez pas confirmé, rien n'est résilié.\n\n" if waiting else ""
    validity_en = f"The link is valid for {days} days. Nothing is cancelled until you confirm.\n\n" if waiting else ""
    _send_text(to_email, "Résilier votre abonnement Veilix", _bilingual(
        f"Vous avez demandé à résilier un abonnement payé avec cette adresse :\n\n{_cancellation_lines(contracts, False)}\n\n{validity}"
        "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.",
        f"You asked to cancel a subscription paid with this address:\n\n{_cancellation_lines(contracts, True)}\n\n{validity_en}"
        "If you did not make this request, ignore this message.",
    ))


def send_cancellation_not_found(to_email: str) -> None:
    _send_text(to_email, "Votre demande de résiliation Veilix", _bilingual(
        "Nous n'avons trouvé aucun abonnement en cours payé avec cette adresse. Notre équipe a reçu votre demande.\n\n"
        f"Si vous avez payé avec une autre adresse, recommencez avec celle-ci : {config.FRONTEND_URL}/resiliation\n"
        f"Vous pouvez aussi écrire à {SUPPORT_EMAIL}, avec la référence indiquée dans l'e-mail de confirmation de votre contrat.\n\n"
        "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.",
        "We found no current subscription paid with this address. Our team has received your request.\n\n"
        f"If you paid with another address, try again with that one: {config.FRONTEND_URL}/en/cancellation\n"
        f"You can also write to {SUPPORT_EMAIL}, with the reference shown in the email confirming your contract.\n\n"
        "If you did not make this request, ignore this message.",
    ))


def send_cancellation_to_support(name: str, address: str, reference: str) -> None:
    _send_text(SUPPORT_EMAIL, "Résiliation à traiter", (
        f"Une demande de résiliation n'a pas pu être traitée automatiquement :\n\n    Nom : {name}\n    E-mail utilisé pour le paiement : {address}\n    Référence : {reference or 'non indiquée'}\n"
        "    Demande envoyée sans clé : identité non vérifiée\n\n"
        "À faire dans Stripe : chercher ce client, vérifier avec lui qu'il est bien le titulaire, puis résilier l'abonnement à la fin de la période."
    ))


def send_missing_subscription_to_support(subscription_id: str, account: int) -> None:
    _send_text(SUPPORT_EMAIL, "Abonnement Stripe introuvable", (
        f"Un compte garde son accès, mais Stripe ne connaît plus son abonnement :\n\n    Abonnement Stripe : {subscription_id}\n    Compte Veilix : {account}\n\n"
        "Aucun accès n'a été modifié. À faire : vérifier dans Stripe si ce client a un abonnement en cours."
    ))


def send_refunded_subscription_to_support(subscription_id: str, invoice_id: str, amount: int, currency: str) -> None:
    _send_text(SUPPORT_EMAIL, "Paiement remboursé, abonnement toujours actif", (
        f"Un paiement a été remboursé en totalité, mais l'abonnement continue :\n\n    Montant : {_amount(amount, currency)[0]}\n    Facture Stripe : {invoice_id}\n    Abonnement Stripe : {subscription_id}\n\n"
        "Si c'est un geste commercial, il n'y a rien à faire. Sinon, résiliez cet abonnement dans Stripe : le client garde son accès jusque-là, et sera prélevé à la prochaine échéance."
    ))


def send_opening_blocked_to_support(start: datetime, started: bool) -> None:
    situation = "Les inscriptions sont fermées" if started else "Sans correction, les inscriptions resteront fermées"
    _send_text(SUPPORT_EMAIL, "Ouverture de Veilix bloquée : les paiements sont fermés", (
        f"L'ouverture à tous est fixée au {date_fr(start)}, heure de Paris, mais les paiements ne sont pas ouverts sur le serveur.\n\n"
        f"{situation} et le site continuera d'afficher la liste d'attente.\n\n"
        "Vérifiez les réglages Stripe et les mentions légales du serveur, puis ouvrez les paiements. Cet avis est renvoyé chaque jour tant que l'ouverture est bloquée."
    ))


def send_registrations_busy_to_support(taken: int, limit: int) -> None:
    _send_text(SUPPORT_EMAIL, "Inscriptions Veilix : la moitié du plafond horaire est atteinte", (
        f"Le serveur a compté {taken} inscriptions sur l'heure en cours, pour un plafond de {limit}.\n\n"
        "Une fois le plafond atteint, les nouvelles inscriptions sont refusées jusqu'à la fin de l'heure. Les comptes existants ne sont pas touchés.\n\n"
        "Si cette affluence est normale, augmentez REGISTER_GLOBAL_PER_HOUR sur le serveur. Cet avis est envoyé une fois par jour au plus."
    ))


def _listing(filenames: list[str]) -> str:
    return "\n".join(f"- {name}" for name in filenames)


def send_reply_attachments_removed(to_email: str, alias_email: str, correspondent: str, filenames: list[str], unverifiable: list[str] = (), signature: bool = False) -> None:
    french, english = [], []
    if signature:
        french.append(
            "Votre signature électronique (OpenPGP ou S/MIME) a été retirée : elle désigne votre clé "
            "et permettrait de retrouver votre identité. Désactivez la signature automatique pour les réponses "
            "envoyées depuis vos alias si vous ne souhaitez plus recevoir cet avis."
        )
        english.append(
            "Your digital signature (OpenPGP or S/MIME) was removed: it points to your key "
            "and could reveal your identity. Turn off automatic signing for replies sent from your aliases "
            "if you no longer want to receive this notice."
        )
    if filenames:
        french.append(
            "Ces pièces jointes ont été retirées car elles contenaient votre adresse personnelle ou un lien qui permet de gérer votre alias :\n\n"
            f"{_listing(filenames)}\n\n"
            "Retirez cette adresse ou ce lien de ces fichiers puis renvoyez-les si nécessaire."
        )
        english.append(
            "These attachments were removed because they contained your personal address or a link that can manage your alias:\n\n"
            f"{_listing(filenames)}\n\n"
            "Remove this address or link from these files, then send them again if needed."
        )
    if unverifiable:
        french.append(
            "Ces pièces jointes ont été retirées car Veilix ne peut pas vérifier qu'elles ne contiennent ni votre adresse personnelle ni un lien de gestion de votre alias "
            "(archive chiffrée ou protégée par mot de passe, format de compression non pris en charge, fichier chiffré) :\n\n"
            f"{_listing(unverifiable)}\n\n"
            "Envoyez-les si nécessaire dans un format ordinaire : ZIP sans mot de passe, PDF, image ou texte."
        )
        english.append(
            "These attachments were removed because Veilix cannot check that they do not contain your personal address or a link that can manage your alias "
            "(encrypted or password-protected archive, unsupported compression format, encrypted file):\n\n"
            f"{_listing(unverifiable)}\n\n"
            "If needed, send them in an ordinary format: ZIP without a password, PDF, image or text."
        )
    _send_text(to_email, "Pièces jointes retirées de votre réponse via Veilix", (
        "Bonjour,\n\n"
        f"Votre réponse envoyée depuis l'alias {alias_email} à {correspondent} est bien partie, "
        "mais certaines pièces jointes ont été retirées.\n\n"
        + "\n\n".join(french)
        + "\n\n--\n\n"
        f"Your reply sent from your alias {alias_email} to {correspondent} was delivered, "
        "but some attachments were removed.\n\n"
        + "\n\n".join(english)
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


KEY_ROTATED_SUBJECT = "Votre clé Veilix a été renouvelée / Your Veilix key was renewed"


def send_key_rotated(to_email: str, rotated_at: datetime) -> None:
    _send_text(to_email, KEY_ROTATED_SUBJECT, _bilingual(
        f"La clé d'accès de votre compte Veilix a été renouvelée le {date_fr(rotated_at)}. L'ancienne clé ne fonctionne plus.\n\n"
        "En même temps, les passkeys, les fichiers de récupération et les clés d'API du compte ont été supprimés, "
        "les liens des e-mails déjà transférés (désactiver un alias, bloquer un expéditeur) et les confirmations de boîte en attente ont été annulés, "
        "et le catch-all de vos domaines personnalisés a été coupé.\n\n"
        "Si vous êtes à l'origine de ce renouvellement, vérifiez vos boîtes de réception dans les paramètres, puis réactivez le catch-all si vous l'utilisiez.\n\n"
        "Si ce n'est pas vous, une personne qui connaissait votre clé l'a remplacée : écrivez sans attendre à support@veilix.fr depuis cette adresse.",
        f"The access key of your Veilix account was renewed on {date_en(rotated_at)}. The old key no longer works.\n\n"
        "At the same time, the account's passkeys, recovery files and API keys were deleted, "
        "the links in emails already forwarded (disable an alias, block a sender) and pending inbox confirmations were cancelled, "
        "and the catch-all of your custom domains was turned off.\n\n"
        "If you renewed the key yourself, check your inboxes in the settings, then turn the catch-all back on if you used it.\n\n"
        "If this was not you, someone who knew your key has replaced it: write to support@veilix.fr from this address right away.",
    ))


ALIASES_MOVED_SUBJECT = "Vos alias Veilix changent de boîte / Your Veilix aliases moved to another inbox"


def send_aliases_moved(to_email: str, moved_at: datetime, source: str, target: str, count: int, undo_url: str | None = None, catch_all: bool = False, settled: bool = False, home: str | None = None) -> None:
    french = f"{count} alias de votre compte Veilix ont été déplacés" if count > 1 else "Un alias de votre compte Veilix a été déplacé"
    english = f"{count} aliases of your Veilix account were moved" if count > 1 else "One alias of your Veilix account was moved"
    if catch_all:
        french = "La réception de toutes les adresses d'un de vos domaines Veilix a été déplacée"
        english = "The catch-all of one of your Veilix domains was moved"
    undo_fr = f"Pour annuler et tout remettre dans la boîte {home or source}, ouvrez ce lien, valable 7 jours :\n{undo_url}\n\n" if undo_url else ""
    undo_en = f"To undo this and move everything back to the inbox {home or source}, open this link, valid for 7 days:\n{undo_url}\n\n" if undo_url else ""
    if settled and not undo_url:
        undo_fr = "Un déplacement a déjà été annulé depuis cette boîte et la clé du compte a été renouvelée : cet avis ne contient donc plus de lien d'annulation. Si ce déplacement ne vient pas de vous, écrivez tout de suite à support@veilix.fr depuis cette adresse.\n\n"
        undo_en = "A move was already undone from this inbox and the account key was renewed: this notice therefore no longer contains an undo link. If you did not make this move, write to support@veilix.fr from this address right away.\n\n"
    _send_text(to_email, ALIASES_MOVED_SUBJECT, _bilingual(
        f"{french} le {date_fr(moved_at)}, de la boîte {source} vers la boîte {target}. Leurs prochains e-mails arriveront dans cette dernière.\n\n"
        "D'autres alias déplacés entre ces deux boîtes dans les 24 heures ne donneront pas de nouvel avis.\n\n"
        "Si c'est bien vous, vous n'avez rien à faire.\n\n"
        f"{undo_fr}"
        "Si ce n'est pas vous, une autre personne connaît votre clé : renouvelez-la aussitôt dans Paramètres, Sécurité et accès, "
        "puis retirez la boîte inconnue dans Paramètres, Boîtes de réception.\n\n"
        "Si votre clé ne fonctionne plus, écrivez sans attendre à support@veilix.fr depuis cette adresse.",
        f"{english} on {date_en(moved_at)}, from the inbox {source} to the inbox {target}. Their next emails will arrive in the latter.\n\n"
        "Other aliases moved between these two inboxes within 24 hours will not trigger another notice.\n\n"
        "If this was you, there is nothing to do.\n\n"
        f"{undo_en}"
        "If this was not you, someone else knows your key: renew it right away in Settings, Security and access, "
        "then remove the unknown inbox in Settings, Inboxes.\n\n"
        "If your key no longer works, write to support@veilix.fr from this address right away.",
    ))


MOVE_UNDONE_SUBJECT = "Déplacement d'alias annulé / Alias move undone"


def send_move_undone(to_email: str, undone_at: datetime, destination: str, count: int, final: bool = False) -> None:
    again_fr = f" Si vous les déplacez de nouveau dans les 7 jours, la boîte {destination} ne pourra plus annuler : seule votre adresse de contact le pourra." if final else f" Pour que la boîte {destination} ne puisse plus annuler, renouvelez d'abord votre clé dans Paramètres, Sécurité et accès, puis déplacez vos alias de nouveau."
    again_en = f" If you move them again within 7 days, the inbox {destination} can no longer undo it: only your contact address can." if final else f" To prevent the inbox {destination} from undoing it again, first renew your key in Settings, Security and access, then move your aliases again."
    french = f"{count} alias de votre compte Veilix sont revenus" if count > 1 else "Un alias de votre compte Veilix est revenu"
    english = f"{count} aliases of your Veilix account are back" if count > 1 else "One alias of your Veilix account is back"
    _send_text(to_email, MOVE_UNDONE_SUBJECT, _bilingual(
        f"{french} dans la boîte {destination} le {date_fr(undone_at)} : leur déplacement a été annulé depuis le lien reçu par e-mail.\n\n"
        "Si vous aviez déplacé ces alias vous-même et que vous n'avez rien annulé, une autre personne lit la boîte qui a reçu ce lien : "
        f"sécurisez-la, puis écrivez à support@veilix.fr.{again_fr}",
        f"{english} in the inbox {destination} since {date_en(undone_at)}: their move was undone from the link received by email.\n\n"
        "If you had moved these aliases yourself and did not undo anything, someone else reads the inbox that received this link: "
        f"secure it, then write to support@veilix.fr.{again_en}",
    ))


ACCESS_ADDED = {
    "passkey": ("Une passkey a été ajoutée à votre compte Veilix", "A passkey was added to your Veilix account"),
    "file": ("Un fichier de récupération a été créé pour votre compte Veilix", "A recovery file was created for your Veilix account"),
    "api": ("Une clé d'API a été créée pour votre compte Veilix", "An API key was created for your Veilix account"),
    "extension": ("L'extension Veilix a été connectée à votre compte sur un navigateur", "The Veilix extension was connected to your account on a browser"),
    "export": ("Les données de votre compte Veilix ont été exportées", "The data of your Veilix account was exported"),
    "alias": ("Un alias supprimé d'un de vos domaines Veilix a été créé de nouveau", "A deleted alias of one of your Veilix domains was created again"),
}


def send_access_added(to_email: str, added_at: datetime, kind: str) -> None:
    french, english = ACCESS_ADDED[kind]
    _send_text(to_email, f"{french} / {english}", _bilingual(
        f"{french} le {date_fr(added_at)}.\n\n"
        "Si c'est bien vous, vous n'avez rien à faire.\n\n"
        "Si ce n'est pas vous, une autre personne connaît votre clé. Connectez-vous et renouvelez-la dans Paramètres, Sécurité et accès : "
        "les passkeys, les fichiers de récupération, les clés d'API et les extensions connectées seront supprimés en même temps.\n\n"
        "Si votre clé ne fonctionne plus, écrivez sans attendre à support@veilix.fr depuis cette adresse.",
        f"{english} on {date_en(added_at)}.\n\n"
        "If this was you, there is nothing to do.\n\n"
        "If this was not you, someone else knows your key. Log in and renew it in Settings, Security and access: "
        "passkeys, recovery files, API keys and connected extensions will be deleted at the same time.\n\n"
        "If your key no longer works, write to support@veilix.fr from this address right away.",
    ))
