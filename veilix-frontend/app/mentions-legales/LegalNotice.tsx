'use client'
import { ConsumerMediator } from '@/components/content/ConsumerMediator'
import { ContentShell } from '@/components/content/ContentShell'
import { useLang } from '@/hooks/useLang'
import type { Editor } from '@/lib/editor'

export function LegalNotice({ editor }: { editor: Editor | null }) {
  const [lang, setLang] = useLang()
  const isFr = lang === 'fr'
  const pending = isFr
    ? "Les informations relatives à l’éditeur seront publiées au plus tard à l’ouverture du paiement en ligne."
    : 'Information about the publisher will be published no later than the opening of online payment.'

  return (
    <ContentShell breadcrumb={isFr ? 'Mentions légales' : 'Legal notice'} lang={lang} setLang={setLang} article={false}>
        <div className="doc-head">
          <h1 className="ui-h1">
            {isFr ? 'Mentions légales' : 'Legal notice'}
          </h1>
          <p className="doc-meta">
            {isFr ? 'Mis à jour le 23 décembre 2026' : 'Updated 23 December 2026'}
          </p>
        </div>

        <div className="doc-sections">

          <div>
            <h2 className="doc-h2">
              {isFr ? '1. Éditeur du site' : '1. Site publisher'}
            </h2>
            <div className="doc-body">
              {editor ? (
                <>
                  <p>
                    {editor.name}<br />
                    {isFr ? 'Entrepreneur individuel (micro-entreprise)' : 'Sole trader (French micro-enterprise)'}<br />
                    {editor.address}
                  </p>
                  <p>
                    <strong>SIRET{isFr ? '\u00a0:' : ':'}</strong> {editor.siret}<br />
                    <strong>RCS{isFr ? '\u00a0:' : ':'}</strong> {editor.rcs}<br />
                    {isFr ? 'TVA non applicable, art. 293 B du CGI' : 'VAT not applicable, art. 293 B of the French Tax Code'}
                  </p>
                </>
              ) : (
                <p>{pending}</p>
              )}
              <p>
                {editor && (
                  <>
                    <strong>{isFr ? 'Téléphone\u00a0:' : 'Phone:'}</strong> <a href={editor.phoneHref} className="ui-link">{editor.phone}</a><br />
                  </>
                )}
                <strong>{isFr ? 'E-mail\u00a0:' : 'Email:'}</strong> <a href="mailto:contact@veilix.fr" className="ui-link">contact@veilix.fr</a>
              </p>
            </div>
          </div>

          <div>
            <h2 className="doc-h2">
              {isFr ? '2. Directeur de la publication' : '2. Publication director'}
            </h2>
            <p className="doc-body">
              {editor ? editor.name : pending}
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
                {isFr ? 'Téléphone\u00a0:' : 'Phone:'} <a href="tel:+4998315050" className="ui-link">+49 (0)9831 505-0</a><br />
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
                {isFr ? 'Boîtes contact, support, legal, security et partnership\u00a0: OVH SAS, 2 rue Kellermann, 59100 Roubaix, France' : 'Contact, support, legal, security and partnership inboxes: OVH SAS, 2 rue Kellermann, 59100 Roubaix, France'}<br />
                <a href="https://www.scaleway.com" target="_blank" rel="noopener noreferrer" className="ui-link">scaleway.com</a>, <a href="https://www.ovhcloud.com" target="_blank" rel="noopener noreferrer" className="ui-link">ovhcloud.com</a>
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
              {isFr ? '5. Médiation de la consommation' : '5. Consumer mediation'}
            </h2>
            <ConsumerMediator lang={lang} />
          </div>

          <div>
            <h2 className="doc-h2">
              6. Contact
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