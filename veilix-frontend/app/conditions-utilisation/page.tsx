'use client'
import { useState, useSyncExternalStore } from 'react'
import { ConsumerMediator } from '@/components/content/ConsumerMediator'
import { ContentShell } from '@/components/content/ContentShell'
import type { Lang } from '@/lib/translations'
import { useLang } from '@/hooks/useLang'
import { Notice, Tabs } from '@/components/ui'

type Tab = 'cgu' | 'cgv' | 'beta' | 'abus'
type Section = { title: string; content: string } | { title: string; mediator: true }

const TAB_IDS: Tab[] = ['cgu', 'cgv', 'beta', 'abus']

const CONTENT: Record<Lang, {
  kicker: string
  title: string
  updated: string
  tabs: Record<Tab, string>
  titles: Record<Tab, string>
  intro: Partial<Record<Tab, string>>
  sections: Record<Tab, Section[]>
}> = {
  fr: {
    kicker: 'Légal',
    title: "Conditions d’utilisation",
    updated: 'Mis à jour le 23 décembre 2026',
    tabs: { cgu: 'CGU', cgv: 'CGV', beta: 'Bêta', abus: 'Signaler un abus' },
    titles: {
      cgu: "Conditions générales d’utilisation",
      cgv: 'Conditions générales de vente',
      beta: 'Conditions de participation à la bêta',
      abus: 'Signaler un abus',
    },
    intro: {
      abus: 'Si vous constatez une utilisation abusive de Veilix (spam, hameçonnage, contenu illégal, harcèlement via un alias Veilix), vous pouvez le signaler.',
    },
    sections: {
      cgu: [
        { title: '1. Objet', content: "Les présentes conditions encadrent l’utilisation de Veilix, service d’alias e-mail édité par la personne identifiée dans les mentions légales. Utiliser Veilix vaut acceptation de ces conditions." },
        { title: '2. Le service', content: "Veilix permet de créer des adresses e-mail de substitution (alias) qui transfèrent les messages reçus vers une adresse de destination que vous avez confirmée, et de répondre depuis ces alias sans révéler votre adresse e-mail personnelle. Le service fonctionne sans compte\u00a0: l’accès repose sur une clé générée dans votre navigateur." },
        { title: '3. Votre clé', content: "Vous retrouvez votre clé avec les moyens de récupération que vous avez choisis\u00a0: passkey, fichier de récupération ou phrase de 12 mots. Veilix ne peut pas les remplacer ni retrouver votre clé à votre place\u00a0: si vous les perdez tous, l’accès à vos alias est définitivement perdu. Gardez-les en lieu sûr, ne les communiquez à personne et révoquez sans attendre une passkey ou un fichier perdu." },
        { title: '4. Utilisation acceptable', content: "Il est interdit d’utiliser Veilix pour envoyer du spam, de l’hameçonnage ou des logiciels malveillants, pour harceler, usurper une identité, contourner une interdiction ou diffuser un contenu illégal. Il est également interdit de tenter de perturber le service, de contourner ses limites ou d’accéder aux données d’autrui." },
        { title: '5. Limites et suspension', content: "Des limites d’envoi et de création d’alias protègent le service et sa réputation auprès des fournisseurs de messagerie. En cas de manquement aux présentes conditions, de rebonds ou de plaintes répétés, Veilix peut désactiver un alias ou suspendre une clé, si possible après avertissement." },
        { title: '6. Disponibilité', content: "Veilix s’efforce de rendre le service disponible en continu, sans garantie d’absence d’interruption, notamment pendant les maintenances et pendant la bêta. N’utilisez pas Veilix comme unique moyen de recevoir des messages indispensables." },
        { title: '7. Responsabilité', content: "Veilix n’est pas responsable du contenu des messages transférés ni des pertes indirectes. Sa responsabilité, si elle était engagée, est limitée aux sommes que vous avez versées au cours des 12 derniers mois, sauf faute lourde ou disposition légale contraire." },
        { title: '8. Fin du service', content: "Vous pouvez supprimer à tout moment votre clé, vos alias et vos données depuis le tableau de bord. Dès la suppression, les messages envoyés à vos anciens alias ne sont plus transférés. Vos données disparaissent immédiatement de la base, puis des sauvegardes chiffrées au plus tard 15 jours après, sauf si la sauvegarde de la base échoue durablement\u00a0: sa dernière copie valable est alors gardée jusqu’à la reprise des sauvegardes. Deux exceptions\u00a0: pour un compte suspendu pour abus, Veilix garde une empreinte de ses adresses de destination\u00a0; pour un compte banni pour fraude, son code d’accès révoqué, sans limite de durée, et, jusqu’à la fin de la phase de bêta, une empreinte de son adresse de contact." },
        { title: '9. Données personnelles', content: 'Le traitement de vos données est décrit dans la politique de confidentialité.' },
        { title: '10. Propriété intellectuelle', content: "L’intégralité du code de Veilix, site et backend, est open source sous licence AGPL-3.0 et publiquement consultable sur github.com/VeilixHQ/Veilix. La marque Veilix et son logo restent la propriété de l’éditeur." },
        { title: '11. Modifications', content: "Toute modification importante des présentes conditions est annoncée sur le site au moins 30 jours avant son entrée en vigueur." },
        { title: '12. Droit applicable', content: "Les présentes conditions sont soumises au droit français. En cas de litige, une solution amiable est recherchée en priorité, y compris avec le médiateur de la consommation indiqué dans les CGV\u00a0; à défaut, les tribunaux français sont compétents, sous réserve des règles protectrices du consommateur." },
      ],
      cgv: [
        { title: '1. Objet', content: "Les présentes conditions régissent la vente des abonnements Veilix. Le paiement en ligne ouvre le 5 janvier 2027, avec la bêta publique." },
        { title: '2. Offres et prix', content: "Pro\u00a0: 4,50 € par mois ou 36 € par an, 100 alias actifs inclus, alias désactivés non comptés. Pack de lancement\u00a0: 49 € par an, alias illimités, 100 exemplaires numérotés, dont ceux attribués aux testeurs de la bêta privée. Il n’existe pas de plan gratuit. Les prix sont indiqués TTC. TVA non applicable, article 293 B du CGI." },
        { title: '3. Crédits', content: "Un crédit permet de créer un alias. Il est consommé à la création et n’est pas rendu si l’alias est supprimé. Les crédits restent utilisables au-delà du quota d’un abonnement Pro." },
        { title: "4. Période d’essai", content: "Les abonnements Pro commencent par un essai de 14 jours. Un moyen de paiement est demandé à l’inscription, sans débit pendant l’essai. Sans résiliation avant la fin de l’essai, l’abonnement démarre automatiquement. Le Pack de lancement n’a pas d’essai\u00a0: il est payé dès la souscription, et l’un des 100 exemplaires est attribué à la réception du paiement. La période offerte aux testeurs de la bêta privée reste acquise." },
        { title: '5. Paiement et renouvellement', content: "Les paiements sont traités par Stripe par carte, Google Pay ou Apple Pay. Les abonnements se renouvellent automatiquement à chaque échéance. En cas d’échec de paiement, l’accès est suspendu jusqu’à régularisation." },
        { title: '6. Prix garanti du Pack de lancement', content: "Le prix d’un Pack de lancement payé reste inchangé tant que l’abonnement reste actif. Il est perdu en cas de résiliation, de passage à l’offre Pro ou de paiement non régularisé." },
        { title: '7. Droit de rétractation et remboursement', content: "Vous pouvez renoncer à votre abonnement sans justification dès la souscription et jusqu’à 14 jours après la fin de l’essai, ou après la souscription s’il n’y a pas d’essai. Un délai qui se termine un samedi, un dimanche ou un jour férié est prolongé jusqu’au jour ouvrable suivant. La rétractation se fait en ligne, avec le lien «\u00a0Renoncer au contrat ici\u00a0» en bas de chaque page (veilix.fr/retractation), ou en écrivant à support@veilix.fr. Un accusé de réception vous est envoyé par e-mail. L’abonnement prend fin aussitôt et tout montant payé est remboursé sur le moyen de paiement utilisé, dans les 14 jours qui suivent votre déclaration. Après un passage de Pro au Pack de lancement, un nouveau délai de 14 jours commence\u00a0; si celui de l’offre Pro est terminé, le remboursement correspond au prix du Pack, avec la part de l’offre Pro qui avait été déduite. Les crédits déjà utilisés ne sont pas remboursés." },
        { title: '8. Changement d’offre et résiliation', content: "Passer de Pro au Pack de lancement\u00a0: le changement est immédiat, dans la limite des exemplaires disponibles. Une nouvelle année commence, et la part de l’offre Pro déjà payée et non utilisée est déduite du prix. Un essai gratuit en cours s’arrête, sauf la période offerte aux testeurs. Passer du Pack de lancement à Pro\u00a0: le changement prend effet à la fin de la période déjà payée, au prix annuel de Pro, et s’annule sans frais jusque-là. Les avantages propres au Pack s’arrêtent alors. Votre numéro d’exemplaire vous reste réservé tant que l’abonnement est actif\u00a0; revenir au Pack se fait au prix alors en vigueur. Les abonnements sont sans engagement. Vous pouvez résilier à tout moment depuis les paramètres\u00a0; la résiliation prend effet à la fin de la période déjà payée." },
        { title: '9. Paiement contesté auprès de votre banque', content: "Vous restez libre de contester un paiement auprès de votre banque. Si elle reprend la somme versée, l’abonnement prend fin aussitôt, vos alias ne transfèrent plus les messages et, pour un Pack de lancement, l’exemplaire et le prix garanti sont perdus. Vos alias sont conservés et fonctionnent de nouveau si vous reprenez un abonnement. Si la contestation est finalement rejetée et que la somme nous est rendue, la période payée est rétablie ou remboursée, à votre choix. En cas de problème, vous pouvez d’abord écrire à support@veilix.fr\u00a0: aucune démarche préalable n’est exigée." },
        { title: '10. Évolution des prix', content: "Les prix peuvent évoluer avec un préavis de 30 jours par e-mail ou sur le site, sans effet sur un Pack de lancement payé et toujours actif." },
        { title: '11. Factures', content: "Les factures sont disponibles dans votre espace de paiement Stripe." },
        { title: '12. Médiation de la consommation', mediator: true },
      ],
      beta: [
        { title: '1. Calendrier', content: "Bêta privée du 1er décembre 2026 au 15 janvier 2027, sur invitation, inscriptions jusqu’au 31 décembre 2026. Bêta publique à partir du 5 janvier 2027\u00a0: inscription ouverte à tous, sans code, avec l’essai gratuit de 14 jours puis l’abonnement choisi. Lancement officiel le 1er février 2027. Ces dates peuvent évoluer\u00a0; tout changement est annoncé par e-mail." },
        { title: "2. Code d’accès", content: "Votre code est personnel et lié à l’adresse avec laquelle vous vous êtes inscrit. Il est valable 7 jours\u00a0: passé ce délai, la place est proposée à la personne suivante de la liste d’attente. Partager, vendre ou publier un code entraîne sa révocation." },
        { title: '3. Bêta privée', content: "Elle est gratuite et vous donne le Pack de lancement pendant la bêta et jusqu’au lancement. Au lancement, vous gardez le Pack avec 3 mois offerts\u00a0: une carte bancaire vous est demandée, sans débit pendant ces 3 mois, puis l’abonnement se poursuit au prix du Pack sauf résiliation. Sans carte enregistrée, l’accès est coupé. Vous recevez le badge Pionnier." },
        { title: '4. Vos retours', content: "Participer à la bêta implique de transmettre vos retours via le formulaire du tableau de bord\u00a0: un premier retour 7 jours après la création de votre clé, puis un retour chaque semaine, et un retour final au plus tard 48 heures avant la clôture. Vous disposez toujours d’au moins 3 jours d’utilisation avant un retour." },
        { title: '5. Rappels et suspension', content: "Un e-mail vous prévient 24 heures avant chaque échéance. En cas de retour manquant, un rappel vous est envoyé\u00a0; sans retour 48 heures après ce rappel, votre accès est suspendu. Il est réactivé dès réception de votre retour si la bêta est toujours en cours." },
        { title: '6. Données', content: "Votre adresse de contact est obligatoire pendant la bêta. Elle est chiffrée et sert uniquement à vous écrire au sujet de votre compte\u00a0: la bêta, le paiement, les alertes sur vos domaines personnalisés, le renouvellement de votre clé et les avis de sécurité. Pendant la bêta, elle apparaît aussi dans la liste des testeurs consultée par l’équipe Veilix. Vos réponses aux formulaires sont chiffrées. Votre inscription est effacée à la fin de la phase de bêta." },
        { title: '7. Quitter la bêta', content: "Vous pouvez quitter la bêta à tout moment en supprimant votre compte depuis le tableau de bord. Pendant la bêta, le service peut connaître des interruptions\u00a0: ne l’utilisez pas pour des messages indispensables." },
      ],
      abus: [
        { title: 'Comment signaler', content: "Écrivez à legal@veilix.fr en précisant l’alias concerné si vous le connaissez, une description du problème et, si possible, un exemple du message reçu." },
        { title: 'Notre traitement', content: "Chaque signalement est examiné. En cas d’abus confirmé, l’alias concerné est désactivé et la clé peut être suspendue. Veilix ne demande pas l’identité de ses utilisateurs à l’inscription, mais il détient des données qui peuvent permettre de les identifier, comme l’adresse de destination d’un alias. Hors des prestataires nécessaires au service, il ne les communique à un tiers que sur réquisition judiciaire." },
        { title: 'Signalement légal', content: "Pour une infraction pénale, vous pouvez aussi contacter les autorités compétentes\u00a0: police, gendarmerie ou plateforme PHAROS (internet-signalement.gouv.fr)." },
      ],
    },
  },
  en: {
    kicker: 'Legal',
    title: 'Terms of use',
    updated: 'Updated 23 December 2026',
    tabs: { cgu: 'Terms of service', cgv: 'Terms of sale', beta: 'Beta', abus: 'Report abuse' },
    titles: {
      cgu: 'Terms of service',
      cgv: 'Terms of sale',
      beta: 'Beta participation terms',
      abus: 'Report abuse',
    },
    intro: {
      abus: 'If you notice abusive use of Veilix (spam, phishing, illegal content, harassment through a Veilix alias), you can report it.',
    },
    sections: {
      cgu: [
        { title: '1. Purpose', content: 'These terms govern the use of Veilix, an email alias service published by the person identified in the legal notice. Using Veilix means you accept these terms.' },
        { title: '2. The service', content: 'Veilix lets you create substitute email addresses (aliases) that forward incoming messages to a destination address you have confirmed, and reply from these aliases without revealing your personal email address. The service works without an account: access relies on a key generated in your browser.' },
        { title: '3. Your key', content: 'You recover your key with the recovery methods you chose: passkey, recovery file or 12-word phrase. Veilix cannot replace them or recover your key for you: if you lose all of them, access to your aliases is lost for good. Keep them safe, never share them, and revoke a lost passkey or file right away.' },
        { title: '4. Acceptable use', content: 'You may not use Veilix to send spam, phishing or malware, to harass, impersonate, evade a ban or spread illegal content. You may not try to disrupt the service, bypass its limits or access other people’s data.' },
        { title: '5. Limits and suspension', content: 'Sending and alias creation limits protect the service and its reputation with email providers. If these terms are breached, or after repeated bounces or complaints, Veilix may disable an alias or suspend a key, with prior warning where possible.' },
        { title: '6. Availability', content: 'Veilix aims to keep the service available at all times, without guaranteeing it will never be interrupted, especially during maintenance and the beta. Do not rely on Veilix as your only way to receive essential messages.' },
        { title: '7. Liability', content: 'Veilix is not responsible for the content of forwarded messages or for indirect losses. Its liability, if any, is limited to the amounts you paid in the last 12 months, except in case of gross negligence or where the law provides otherwise.' },
        { title: '8. Ending the service', content: 'You can delete your key, aliases and data at any time from the dashboard. As soon as you delete them, messages sent to your former aliases are no longer forwarded. Your data disappears from the database immediately, then from the encrypted backups at most 15 days later, unless the backup of the database keeps failing: its last valid copy is then kept until backups resume. Two exceptions: for an account suspended for abuse, Veilix keeps a fingerprint of its destination addresses; for an account banned for fraud, its revoked access code, with no time limit, and, until the end of the beta phase, a fingerprint of its contact address.' },
        { title: '9. Personal data', content: 'How your data is processed is described in the privacy policy.' },
        { title: '10. Intellectual property', content: 'All of the Veilix code, website and backend, is open source under the AGPL-3.0 licence and publicly available at github.com/VeilixHQ/Veilix. The Veilix brand and logo remain the property of the publisher.' },
        { title: '11. Changes', content: 'Any significant change to these terms is announced on the site at least 30 days before it takes effect.' },
        { title: '12. Governing law', content: 'These terms are governed by French law. Any dispute will first be settled amicably where possible, including with the consumer mediator named in the Terms of sale; otherwise French courts have jurisdiction, subject to consumer protection rules.' },
      ],
      cgv: [
        { title: '1. Purpose', content: 'These terms govern the sale of Veilix subscriptions. Online payment opens on 5 January 2027, with the public beta.' },
        { title: '2. Offers and prices', content: 'Pro: €4.50 per month or €36 per year, 100 active aliases included, disabled aliases not counted. Launch pack: €49 per year, unlimited aliases, 100 numbered copies, including those given to private beta testers. There is no free plan. Prices are final. VAT not applicable, article 293 B of the French General Tax Code.' },
        { title: '3. Credits', content: 'One credit creates one alias. It is used when the alias is created and is not refunded if the alias is deleted. Credits remain usable beyond the quota of a Pro subscription.' },
        { title: '4. Trial', content: 'Pro subscriptions start with a 14-day trial. A payment method is required at signup, with no charge during the trial. Unless cancelled before the trial ends, the subscription starts automatically. The Launch pack has no trial: it is paid when you subscribe, and one of the 100 copies is assigned once the payment is received. The free period granted to private beta testers still applies.' },
        { title: '5. Payment and renewal', content: 'Payments are processed by Stripe by card, Google Pay or Apple Pay. Subscriptions renew automatically at each term. If a payment fails, access is suspended until it is settled.' },
        { title: '6. Locked Launch pack price', content: 'The price of a paid Launch pack stays the same as long as the subscription remains active. It is lost if you cancel, switch to Pro or leave a payment unsettled.' },
        { title: '7. Withdrawal and refunds', content: 'You can withdraw from your subscription without giving a reason, from the moment you subscribe until 14 days after the end of the trial, or after subscribing if there is no trial. A period ending on a Saturday, Sunday or French public holiday is extended to the next working day. You can withdraw online, with the “Withdraw from contract here” link at the bottom of every page (veilix.fr/retractation), or by writing to support@veilix.fr. An acknowledgement is sent to you by email. The subscription ends immediately and any amount paid is refunded to the payment method used, within 14 days of your statement. After switching from Pro to the Launch pack, a new 14-day period starts; if the one for Pro has ended, the refund equals the price of the pack, including the part of Pro that had been deducted. Credits already used are not refunded.' },
        { title: '8. Changing plan and cancellation', content: 'Switching from Pro to the Launch pack: the change is immediate, as long as copies are available. A new year starts, and the part of Pro already paid and not used is deducted from the price. A free trial in progress ends, except the free period granted to testers. Switching from the Launch pack to Pro: the change takes effect at the end of the period already paid, at the yearly Pro price, and can be undone free of charge until then. The benefits specific to the pack then stop. Your copy number stays reserved for you as long as the subscription is active; returning to the pack is at the price then in force. Subscriptions have no commitment. You can cancel at any time from settings; cancellation takes effect at the end of the period already paid.' },
        { title: '9. Payment disputed with your bank', content: 'You remain free to dispute a payment with your bank. If it takes the amount back, the subscription ends immediately, your aliases stop forwarding messages and, for a Launch pack, the copy and the locked price are lost. Your aliases are kept and work again if you take out a new subscription. If the dispute is finally rejected and the amount is returned to us, the paid period is restored or refunded, as you choose. If something is wrong, you can write to support@veilix.fr first: no prior step is required.' },
        { title: '10. Price changes', content: 'Prices may change with 30 days’ notice by email or on the site, with no effect on a paid and still active Launch pack.' },
        { title: '11. Invoices', content: 'Invoices are available in your Stripe payment portal.' },
        { title: '12. Consumer mediation', mediator: true },
      ],
      beta: [
        { title: '1. Schedule', content: 'Private beta from 1 December 2026 to 15 January 2027, by invitation, signups until 31 December 2026. Public beta from 5 January 2027: signup open to everyone, without a code, with the 14-day free trial and then the chosen plan. Official launch on 1 February 2027. These dates may change; any change is announced by email.' },
        { title: '2. Access code', content: 'Your code is personal and tied to the address you signed up with. It is valid for 7 days: after that, the seat goes to the next person on the waiting list. Sharing, selling or publishing a code gets it revoked.' },
        { title: '3. Private beta', content: 'It is free and gives you the Launch pack during the beta and until launch. At launch, you keep the Launch pack with 3 months free: a card is requested, with no charge during those 3 months, then the subscription continues at the Launch pack price unless you cancel. Without a saved card, access is cut. You receive the Pioneer badge.' },
        { title: '4. Your feedback', content: 'Taking part in the beta means sending feedback through the dashboard form: a first one 7 days after your key is created, then one every week, and a final one at least 48 hours before the end. You always get at least 3 days of use before feedback is due.' },
        { title: '5. Reminders and suspension', content: 'An email warns you 24 hours before each deadline. If feedback is missing, a reminder is sent; without feedback 48 hours after that reminder, your access is suspended. It is restored as soon as your feedback is received if the beta is still running.' },
        { title: '6. Data', content: 'Your contact address is required during the beta. It is encrypted and used only to write to you about your account: the beta, payment, alerts about your custom domains, the renewal of your key and security notices. During the beta, it also appears in the list of testers viewed by the Veilix team. Your form answers are encrypted. Your signup is erased when the beta phase ends.' },
        { title: '7. Leaving the beta', content: 'You can leave the beta at any time by deleting your account from the dashboard. The service may be interrupted during the beta: do not use it for essential messages.' },
      ],
      abus: [
        { title: 'How to report', content: 'Write to legal@veilix.fr with the alias involved if you know it, a description of the problem and, if possible, an example of the message received.' },
        { title: 'Our process', content: 'Every report is reviewed. If abuse is confirmed, the alias is disabled and the key may be suspended. Veilix does not ask for the identity of its users at signup, but it holds data that may make it possible to identify them, such as the destination address of an alias. Apart from the providers needed to run the service, it only discloses this data to a third party in response to a request from the judicial authorities.' },
        { title: 'Legal reporting', content: 'For a criminal offence, you can also contact the relevant authorities.' },
      ],
    },
  },
}

function subscribeToHash(callback: () => void) {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}

function readHash() {
  return window.location.hash.slice(1)
}

function noHashOnServer() {
  return ''
}

export default function ConditionsUtilisation() {
  const [lang, setLang] = useLang()
  const c = CONTENT[lang]
  const hash = useSyncExternalStore(subscribeToHash, readHash, noHashOnServer)
  const [chosen, setChosen] = useState<Tab | null>(null)
  const active: Tab = chosen ?? (TAB_IDS.includes(hash as Tab) ? (hash as Tab) : 'cgu')

  function choose(tab: Tab) {
    setChosen(tab)
    window.history.replaceState(null, '', `#${tab}`)
  }

  return (
    <ContentShell breadcrumb={c.title} lang={lang} setLang={setLang} article={false}>
        <div className="doc-head doc-head--tight">
          <h1 className="ui-h1">{c.title}</h1>
          <p className="doc-meta">{c.updated}</p>
        </div>

        <Tabs
          id="cgu-tabs"
          controls="cgu-panel"
          label={c.kicker}
          value={active}
          onChange={choose}
          tabs={TAB_IDS.map(id => ({ value: id, label: c.tabs[id] }))}
        />

        <div id="cgu-panel" role="tabpanel" aria-labelledby={`cgu-tabs-${active}`} tabIndex={0} className="doc-panel">
          <h2 className="doc-panel__title">{c.titles[active]}</h2>

          {c.intro[active] && <Notice>{c.intro[active]}</Notice>}

          <div className="doc-sections doc-sections--tight">
            {c.sections[active].map(section => (
              <section key={section.title}>
                <h3 className="doc-h3">{section.title}</h3>
                {'mediator' in section ? <ConsumerMediator lang={lang} /> : <p className="doc-body">{section.content}</p>}
              </section>
            ))}
          </div>
        </div>
      </ContentShell>
  )
}
