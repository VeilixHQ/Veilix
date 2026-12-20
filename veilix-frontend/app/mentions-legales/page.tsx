'use client'
import { ContentShell } from '@/components/content/ContentShell'
import { useLang } from '@/hooks/useLang'

const EDITOR_INFO = {
  fr: {
    name: "[Prénom NOM de l’éditeur]",
    status: '[Statut\u00a0: entrepreneur individuel (micro-entreprise)]',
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
  const editor = EDITOR_INFO[lang]
  const isFr = lang === 'fr'
  const pending = isFr
    ? "Les informations relatives à l’éditeur seront publiées lors du lancement officiel de Veilix."
    : 'Information about the publisher will be published at the official launch of Veilix.'

  return (
    <ContentShell breadcrumb={isFr ? 'Mentions légales' : 'Legal notice'} lang={lang} setLang={setLang} article={false}>
        <div className="doc-head">
          <h1 className="ui-h1">
            {isFr ? 'Mentions légales' : 'Legal notice'}
          </h1>
          <p className="doc-meta">
            {isFr ? 'Mis à jour le 16 novembre 2026' : 'Updated 16 November 2026'}
          </p>
        </div>

        <div className="doc-sections">

          <div>
            <h2 className="doc-h2">
              {isFr ? '1. Éditeur du site' : '1. Site publisher'}
            </h2>
            <div className="doc-body">
              <p>{pending}</p>
              <p><strong>{isFr ? <>E-mail&nbsp;:</> : 'Email:'}</strong> {editor.email}</p>
            </div>
          </div>

          <div>
            <h2 className="doc-h2">
              {isFr ? '2. Directeur de la publication' : '2. Publication director'}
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
                <strong>{isFr ? 'Hébergement du site, de l’API et des données\u00a0:' : 'Website, API and data hosting:'}</strong><br />
                Hetzner Online GmbH, Industriestr. 25, 91710 Gunzenhausen, {isFr ? 'Allemagne' : 'Germany'}<br />
                {isFr ? 'Serveur situé à Falkenstein, Allemagne (Union européenne)' : 'Server located in Falkenstein, Germany (European Union)'}<br />
                <a href="https://www.hetzner.com" target="_blank" rel="noopener noreferrer" className="ui-link">hetzner.com</a>
              </p>
              <p>
                <strong>{isFr ? 'Gestion de la clé maîtresse de chiffrement\u00a0:' : 'Master encryption key management:'}</strong><br />
                Scaleway SAS, {isFr ? 'région de Paris, France' : 'Paris region, France'}<br />
                <a href="https://www.scaleway.com" target="_blank" rel="noopener noreferrer" className="ui-link">scaleway.com</a>
              </p>
              <p>
                <strong>{isFr ? 'Acheminement des e-mails\u00a0:' : 'Email routing:'}</strong><br />
                {isFr ? 'Serveur de messagerie Veilix (Stalwart), hébergé chez Hetzner à Falkenstein, Allemagne' : 'Veilix mail server (Stalwart), hosted by Hetzner in Falkenstein, Germany'}<br />
                {isFr ? 'Remise des e-mails\u00a0: Scaleway SAS (Transactional Email), région de Paris, France' : 'Email delivery: Scaleway SAS (Transactional Email), Paris region, France'}<br />
                <a href="https://www.scaleway.com" target="_blank" rel="noopener noreferrer" className="ui-link">scaleway.com</a>
              </p>
            </div>
          </div>

          <div>
            <h2 className="doc-h2">
              {isFr ? '4. Propriété intellectuelle' : '4. Intellectual property'}
            </h2>
            <p className="doc-body">
              {isFr
                ? "L’intégralité du code de Veilix, site et backend, est open source sous licence AGPL-3.0 et publiquement consultable sur github.com/VeilixHQ/Veilix. La marque «\u00a0Veilix\u00a0» et son logo restent la propriété de l’éditeur."
                : 'All of the Veilix code, website and backend, is open source under the AGPL-3.0 licence and publicly available at github.com/VeilixHQ/Veilix. The “Veilix” brand and logo remain the property of the publisher.'}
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
      </ContentShell>
  )
}