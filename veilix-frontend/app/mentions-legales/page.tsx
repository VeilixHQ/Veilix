'use client'
import { SiteNav } from '@/components/landing/SiteNav'
import { SiteFooter } from '@/components/landing/SiteFooter'
import { T } from '@/lib/translations'
import { useLang } from '@/hooks/useLang'

const EDITOR_INFO = {
  fr: {
    name: "[Prénom NOM de l’éditeur]",
    status: '[Statut : entrepreneur individuel (micro-entreprise)]',
    address: '[Adresse de domiciliation]',
    email: 'contact@veilix.fr',
    siret: '[Numéro SIRET]',
  },
  en: {
    name: '[Publisher first name and LAST NAME]',
    status: '[Status: sole trader (micro-enterprise)]',
    address: '[Registered address]',
    email: 'contact@veilix.fr',
    siret: '[SIRET number]',
  },
}

export default function MentionsLegales() {
  const [lang, setLang] = useLang()
  const t = T[lang]
  const editor = EDITOR_INFO[lang]
  const isFr = lang === 'fr'
  const pending = isFr
    ? "Les informations relatives à l’éditeur seront publiées lors du lancement officiel de Veilix."
    : 'Information about the publisher will be published at the official launch of Veilix.'

  return (
    <div className="content-shell">
      <SiteNav t={t} lang={lang} setLang={setLang} mode="public" hideNavLinks />

      <main id="contenu" className="page-wrap doc">
        <div className="doc-head">
          <div className="doc-eyebrow">
            {isFr ? 'Légal' : 'Legal'}
          </div>
          <h1 className="ui-h1">
            {isFr ? 'Mentions légales' : 'Legal Notice'}
          </h1>
          <p className="doc-meta">
            {isFr ? 'Dernière mise à jour\u00a0: 16 novembre 2026' : 'Last updated: November 16, 2026'}
          </p>
        </div>

        <div className="doc-sections">

          <div>
            <h2 className="doc-h2">
              {isFr ? '1. Éditeur du site' : '1. Site Publisher'}
            </h2>
            <div className="doc-body">
              <p>{pending}</p>
              <p><strong>Email :</strong> {editor.email}</p>
            </div>
          </div>

          <div>
            <h2 className="doc-h2">
              {isFr ? '2. Directeur de la publication' : '2. Publication Director'}
            </h2>
            <p className="doc-body">
              {pending}
            </p>
          </div>

          <div>
            <h2 className="doc-h2">
              {isFr ? '3. Hébergement' : '3. Hosting'}
            </h2>
            <div className="doc-body">
              <p>
                <strong>{isFr ? 'Hébergement du site, de l’API et des données' : 'Website, API and data hosting'} :</strong><br />
                Hetzner Online GmbH, Industriestr. 25, 91710 Gunzenhausen, {isFr ? 'Allemagne' : 'Germany'}<br />
                {isFr ? 'Serveur situé à Falkenstein, Allemagne (Union européenne)' : 'Server located in Falkenstein, Germany (European Union)'}<br />
                <a href="https://www.hetzner.com" target="_blank" rel="noopener noreferrer" className="ui-link">hetzner.com</a>
              </p>
              <p>
                <strong>{isFr ? 'Gestion de la clé maîtresse de chiffrement' : 'Master encryption key management'} :</strong><br />
                Scaleway SAS, {isFr ? 'région de Paris, France' : 'Paris region, France'}<br />
                <a href="https://www.scaleway.com" target="_blank" rel="noopener noreferrer" className="ui-link">scaleway.com</a>
              </p>
              <p>
                <strong>{isFr ? 'Acheminement des e-mails' : 'Email routing'} :</strong><br />
                {isFr ? 'Serveur de messagerie Veilix (Stalwart), hébergé chez Hetzner à Falkenstein, Allemagne' : 'Veilix mail server (Stalwart), hosted by Hetzner in Falkenstein, Germany'}<br />
                {isFr ? 'Remise des e-mails\u00a0: Scaleway SAS (Transactional Email), région de Paris, France' : 'Email delivery: Scaleway SAS (Transactional Email), Paris region, France'}<br />
                <a href="https://www.scaleway.com" target="_blank" rel="noopener noreferrer" className="ui-link">scaleway.com</a>
              </p>
            </div>
          </div>

          <div>
            <h2 className="doc-h2">
              {isFr ? '4. Propriété intellectuelle' : '4. Intellectual Property'}
            </h2>
            <p className="doc-body">
              {isFr
                ? "L’intégralité du code de Veilix, site et backend, est open source sous licence AGPL-3.0 et publiquement consultable sur github.com/VeilixHQ/Veilix. La marque \"Veilix\" et son logo restent la propriété de l’éditeur."
                : 'All of the Veilix code, website and backend, is open source under the AGPL-3.0 license and publicly available at github.com/VeilixHQ/Veilix. The "Veilix" brand and logo remain the property of the publisher.'}
            </p>
          </div>

          <div>
            <h2 className="doc-h2">
              {isFr ? '5. Contact' : '5. Contact'}
            </h2>
            <p className="doc-body">
              {isFr
                ? 'Pour toute question juridique ou relative à ces mentions légales\u00a0: legal@veilix.fr.'
                : 'For any legal question or question regarding this legal notice: legal@veilix.fr.'}
            </p>
          </div>
        </div>
      </main>

      <SiteFooter t={t} />
    </div>
  )
}