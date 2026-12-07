# Domaine : site et interface (Next.js)

Modèle de Veilix : le site rend l'interface, et le navigateur appelle l'API directement avec le `keyId` gardé dans IndexedDB. Toute XSS sur l'origine du site donne donc accès au `keyId`, c'est-à-dire au compte entier. Le moindre point d'injection a une gravité élevée.

## WEB-01 XSS par rendu HTML brut
- Vérifier : chaque `dangerouslySetInnerHTML`, `innerHTML` ou `insertAdjacentHTML`. D'où vient la valeur (constante, traduction, Markdown du blog, JSON-LD, donnée de l'API) ? Est-elle échappée ?
- Où : grep dans `veilix-frontend/app`, `veilix-frontend/components`, `veilix-frontend/lib/markdown.tsx`.
- Faille si : une donnée non constante atteint le HTML sans échappement, ou si le JSON-LD n'échappe pas `</script>`.

## WEB-02 Rendu du Markdown et du contenu
- Vérifier : le moteur Markdown désactive le HTML brut, les liens `javascript:` et `data:`, et le contenu du blog ne peut pas injecter de script.
- Où : `veilix-frontend/lib/markdown.tsx`, `lib/blog.ts`, `content/blog*`, `app/blog`, `app/en/blog`, `app/blog/rss.xml`.
- Faille si : HTML ou URL dangereuse rendus tels quels, ou flux RSS non échappé.

## WEB-03 Données de l'API affichées
- Vérifier : les libellés d'alias, étiquettes, noms d'expéditeurs et domaines venant de l'API (donc potentiellement d'un expéditeur d'email hostile) passent par le rendu React échappé, et jamais dans `href`, `src` ou `style` sans validation.
- Où : `app/dashboard`, `app/settings`, `components/settings/*`, `app/admin`.
- Faille si : un expéditeur hostile injecte du contenu actif dans le tableau de bord.

## WEB-04 CSP
- Vérifier : la CSP réelle (`proxy.ts` et `next.config.ts`) a un `script-src` sans `unsafe-inline` ni `unsafe-eval` (nonce ou hash), `object-src 'none'`, `base-uri 'none'` ou `'self'`, `frame-ancestors 'none'`, et un `connect-src` limité à l'API. Elle doit être appliquée à toutes les routes, y compris les pages d'erreur et les fichiers statiques HTML.
- Où : `veilix-frontend/proxy.ts`, `veilix-frontend/next.config.ts`, `app/layout.tsx`.
- Faille si : directive permissive, route sans CSP, nonce réutilisé ou prévisible.

## WEB-05 Stockage du keyId
- Vérifier : seul le `keyId` (et pas la graine) est stocké, la déconnexion et l'inactivité effacent l'IndexedDB, et aucune copie ne reste dans `localStorage`, `sessionStorage`, un cookie, l'URL ou l'historique.
- Où : `lib/crypto.ts`, `hooks/useAuth.ts`, `hooks/useInactivityTimeout.ts`, grep de `localStorage` et `sessionStorage`.
- Faille si : graine stockée, keyId dans un stockage plus exposé ou une URL.

## WEB-06 Redirections et navigation
- Vérifier : aucun paramètre (`next`, `redirect`, `returnTo`, `url`) ne mène à `router.push`, `window.location` ou `redirect()` sans liste blanche, et les liens externes ont `rel="noopener noreferrer"`.
- Où : `app/access`, `app/confirm`, `app/beta`, `proxy.ts`, grep de `window.location`, `router.push`, `redirect(`.
- Faille si : redirection ouverte, ou `javascript:` accepté.

## WEB-07 Pages sensibles
- Vérifier : `app/confirm` (confirmation de destination) n'agit pas sur un simple GET préchargeable (préchargement de lien par un client mail), `app/access` ne divulgue pas de code, et `app/admin` ne repose que sur l'API pour l'autorisation.
- Où : `app/confirm`, `app/access`, `app/admin`.
- Faille si : confirmation déclenchée par un scanner d'email, ou contrôle d'accès uniquement côté client.

## WEB-08 Variables d'environnement exposées
- Vérifier : seules des valeurs publiques sont en `NEXT_PUBLIC_*`, et aucun secret n'est lu dans un composant client.
- Où : grep de `process.env` dans `veilix-frontend`, `veilix-frontend/.env.example`.
- Faille si : secret embarqué dans le bundle client.

## WEB-09 Outils côté client
- Vérifier : l'outil de vérification de mot de passe hache localement et n'envoie qu'un préfixe, sans jamais envoyer le mot de passe à l'API ni le stocker.
- Où : `components/tools/PasswordCheck.tsx`, `app/mot-de-passe-compromis`.
- Faille si : mot de passe ou hash complet envoyé.

## WEB-10 Fichiers publics
- Vérifier : `public/` ne contient rien de sensible, les SVG n'embarquent ni script ni lien externe, `security.txt` est valide et non expiré, et le fichier de vérification `public/*.txt` est attendu.
- Où : `veilix-frontend/public/**`.
- Faille si : SVG actif, `security.txt` expiré, fichier inattendu.

## WEB-11 Routes serveur et proxy
- Vérifier : `proxy.ts` et les routes serveur (sitemap, robots, RSS, images OG) ne font pas de requête vers une URL contrôlée par l'utilisateur, et ne reflètent pas d'en-tête non échappé.
- Où : `veilix-frontend/proxy.ts`, `app/sitemap.ts`, `app/robots.ts`, `app/blog/rss.xml`.
- Faille si : SSRF ou injection d'en-tête.

## WEB-12 Version de Next.js
- Vérifier : la version de `next` contre les avis connus (sortie `npm-audit.json`), en particulier les contournements de middleware ou proxy, les SSRF et les empoisonnements de cache. Dire si le site est réellement exposé selon l'usage fait dans le code.
- Où : `veilix-frontend/package.json`, `package-lock.json`, sortie npm audit.
- Faille si : avis critique ou élevé applicable à une fonction utilisée.
