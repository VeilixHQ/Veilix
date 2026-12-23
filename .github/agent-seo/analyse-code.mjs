import ts from 'typescript'
import { posix } from 'node:path'
import { courrielAutorise, decoderEntites, liensDuTexte, lienAutorise } from './commun.mjs'

const IDENTIFIANTS = new Set([
  'fetch', 'sendBeacon', 'importScripts', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'RTCPeerConnection',
  'Worker', 'SharedWorker', 'ServiceWorker', 'eval', 'Function', 'AsyncFunction', 'Reflect', 'Proxy', 'globalThis',
  'global', 'window', 'self', 'top', 'parent', 'frames', 'opener', 'document', 'navigator', 'location', 'history',
  'process', 'require', 'module', 'exports', '__dirname', '__filename', 'Buffer', 'createRequire', 'setTimeout',
  'setInterval', 'setImmediate', 'queueMicrotask', 'requestIdleCallback', 'localStorage', 'sessionStorage',
  'indexedDB', 'caches', 'cookieStore', 'postMessage', 'redirect', 'permanentRedirect', 'useRouter', 'RedirectType',
  'createElement', 'cloneElement', 'createPortal', 'constructor', 'prototype', '__proto__', 'getPrototypeOf',
  'setPrototypeOf', 'defineProperty', 'getBuiltinModule', 'atob', 'fromCharCode', 'fromCodePoint', 'unescape',
  'decodeURIComponent', 'searchParams', 'useSearchParams', 'useParams', 'use',
])

const PROPRIETES = new Set([
  'constructor', 'prototype', '__proto__', '__defineGetter__', '__defineSetter__', '__lookupGetter__', 'getPrototypeOf',
  'setPrototypeOf', 'defineProperty', 'sendBeacon', 'cookie', 'credentials', 'clipboard', 'innerHTML', 'outerHTML',
  'insertAdjacentHTML', 'srcdoc', 'srcDoc', 'httpEquiv', 'dangerouslySetInnerHTML', 'formAction', 'location',
  'localStorage', 'sessionStorage', 'indexedDB', 'getBuiltinModule', 'mainModule', 'binding', 'fetch', 'eval',
  'process', 'globalThis', 'window', 'document', 'createElement', 'cloneElement', 'fromCharCode', 'fromCodePoint',
  'execCommand', 'importScripts', 'postMessage', 'redirect', 'permanentRedirect',
  'useRouter', 'RedirectType', 'searchParams', 'useSearchParams', 'useParams',
])

const ATTRIBUTS = new Set(['dangerouslySetInnerHTML', 'httpEquiv', 'http-equiv', 'srcDoc', 'srcdoc', 'formAction', 'action', 'ping', 'is'])

const BALISES = new Set([
  'a', 'abbr', 'address', 'article', 'aside', 'b', 'bdi', 'bdo', 'blockquote', 'br', 'button', 'caption', 'cite',
  'code', 'col', 'colgroup', 'data', 'dd', 'del', 'details', 'dfn', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure',
  'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'i', 'ins', 'kbd', 'label', 'li', 'main',
  'mark', 'nav', 'ol', 'p', 'pre', 'q', 's', 'samp', 'section', 'small', 'span', 'strong', 'sub', 'summary', 'sup',
  'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'time', 'tr', 'u', 'ul', 'var', 'wbr',
  'svg', 'g', 'path', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'rect', 'title', 'desc', 'defs',
  'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'symbol', 'text', 'tspan',
])

const CHAINES = new Set([
  ...PROPRIETES, 'Function', 'Reflect', 'global', 'self', 'navigator', 'require', 'setTimeout', 'setInterval',
  'iframe', 'script', 'meta', 'frame', 'frameset', 'object', 'embed', 'base', 'portal', 'link', 'form', 'style',
  'http-equiv', 'refresh', 'use client', 'use server',
])

const METHODES = new Set([
  'map', 'filter', 'flatMap', 'forEach', 'find', 'findIndex', 'some', 'every', 'includes', 'indexOf', 'slice', 'at',
  'keys', 'values', 'entries', 'has', 'get', 'trim', 'toLowerCase', 'toUpperCase', 'startsWith', 'endsWith',
  'toLocaleDateString', 'toLocaleTimeString', 'toLocaleString', 'toISOString', 'getFullYear', 'format', 'toFixed',
  'round', 'floor', 'ceil', 'min', 'max', 'abs', 'isFinite', 'isInteger', 'isArray',
])

const METHODES_A_RAPPEL = new Set([
  'map', 'filter', 'flatMap', 'forEach', 'find', 'findIndex', 'findLast', 'findLastIndex', 'some', 'every', 'reduce',
  'reduceRight', 'sort', 'toSorted', 'from', 'replace', 'replaceAll', 'then', 'catch', 'finally',
])

const CROCHETS_A_RAPPEL = new Set([
  'useEffect', 'useLayoutEffect', 'useInsertionEffect', 'useCallback', 'useMemo', 'useReducer', 'useState',
  'useSyncExternalStore', 'useImperativeHandle', 'useTransition', 'startTransition',
])

const APPELS_GLOBAUX = new Set(['Boolean', 'Number', 'String', 'parseInt', 'parseFloat', 'isNaN', 'encodeURIComponent'])

const CONSTRUCTEURS = new Set(['Date', 'Set', 'Map', 'URL', 'URLSearchParams', 'Intl.NumberFormat', 'Intl.DateTimeFormat'])

const RESERVES = new Set([
  ...APPELS_GLOBAUX, ...[...CONSTRUCTEURS].map(nom => nom.split('.')[0]), 'Object', 'Array', 'JSON', 'Math', 'Promise',
  'Symbol', 'Error', 'RegExp', 'undefined', 'NaN', 'Infinity',
])

const IMPLICITES = new Set(['toString', 'valueOf', 'toJSON', 'then', 'next'])

const CONTENUS = [/javascript:/u, /vbscript:/u, /data:text\/html/u, /<\/?script/u, /http-?equiv/u]

const ACCES_SIMPLES = new Set([
  ts.SyntaxKind.Identifier, ts.SyntaxKind.NumericLiteral, ts.SyntaxKind.PropertyAccessExpression,
  ts.SyntaxKind.ThisKeyword,
])

const estLitteralTexte = n => ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)

function accesSimple(n) {
  if (ACCES_SIMPLES.has(n.kind)) return true
  if (estLitteralTexte(n)) return true
  if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n)) return accesSimple(n.expression)
  if (ts.isPrefixUnaryExpression(n)) return accesSimple(n.operand) && !estLitteralTexte(n.operand)
  if (ts.isElementAccessExpression(n)) return accesSimple(n.expression) && accesSimple(n.argumentExpression)
  if (ts.isConditionalExpression(n)) return [n.whenTrue, n.whenFalse, n.condition].every(accesSimple) && !estLitteralTexte(n.whenTrue) && !estLitteralTexte(n.whenFalse)
  if (ts.isBinaryExpression(n)) {
    const k = n.operatorToken.kind
    return (k === ts.SyntaxKind.PlusToken || k === ts.SyntaxKind.MinusToken || k === ts.SyntaxKind.AsteriskToken || k === ts.SyntaxKind.PercentToken)
      && accesSimple(n.left) && accesSimple(n.right) && !estLitteralTexte(n.left) && !estLitteralTexte(n.right)
  }
  return false
}

function positionPropriete(n) {
  const p = n.parent
  if (!p) return false
  if ((ts.isPropertyAccessExpression(p) || ts.isQualifiedName(p)) && (p.name === n || p.right === n)) return true
  if ((ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p) || ts.isPropertySignature(p)
    || ts.isGetAccessorDeclaration(p) || ts.isSetAccessorDeclaration(p) || ts.isEnumMember(p) || ts.isMethodSignature(p)) && p.name === n) return true
  if (ts.isBindingElement(p) && p.propertyName === n) return true
  if (ts.isJsxAttribute(p) && p.name === n) return true
  return false
}

function moduleAutorise(specificateur, fichier, imports) {
  if (imports.paquets.includes(specificateur)) return true
  let chemin
  if (specificateur.startsWith('@/')) chemin = `veilix-frontend/${specificateur.slice(2)}`
  else if (specificateur.startsWith('./') || specificateur.startsWith('../')) chemin = posix.normalize(posix.join(posix.dirname(fichier), specificateur))
  else return false
  if (imports.chemins_interdits.some(p => chemin === p || chemin.startsWith(p))) return false
  return imports.chemins.some(p => chemin === p || chemin.startsWith(p))
}

const FONCTIONS = new Set([
  ts.SyntaxKind.ArrowFunction, ts.SyntaxKind.FunctionExpression, ts.SyntaxKind.FunctionDeclaration,
  ts.SyntaxKind.MethodDeclaration, ts.SyntaxKind.GetAccessor, ts.SyntaxKind.SetAccessor, ts.SyntaxKind.ClassDeclaration,
  ts.SyntaxKind.ClassExpression, ts.SyntaxKind.CallExpression, ts.SyntaxKind.NewExpression,
  ts.SyntaxKind.TaggedTemplateExpression, ts.SyntaxKind.Decorator, ts.SyntaxKind.SpreadAssignment,
  ts.SyntaxKind.ComputedPropertyName, ts.SyntaxKind.ElementAccessExpression, ts.SyntaxKind.TemplateExpression,
  ts.SyntaxKind.ImportDeclaration, ts.SyntaxKind.ExportDeclaration, ts.SyntaxKind.ExportAssignment,
])

function nu(n) {
  while (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n) || ts.isSatisfiesExpression?.(n)) n = n.expression
  return n
}

function valeurInerte(n) {
  const valeur = nu(n)
  if (estLitteralTexte(valeur) || ts.isNumericLiteral(valeur) || ts.isArrayLiteralExpression(valeur) || ts.isJsxElement(valeur) || ts.isJsxFragment(valeur) || ts.isJsxSelfClosingElement(valeur)) return true
  return ts.isObjectLiteralExpression(valeur) || ts.isTemplateExpression(valeur) || valeur.kind === ts.SyntaxKind.TrueKeyword || valeur.kind === ts.SyntaxKind.FalseKeyword || valeur.kind === ts.SyntaxKind.NullKeyword
}

const additionDeNoms = n => ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken && !ts.isNumericLiteral(nu(n.left)) && !ts.isNumericLiteral(nu(n.right))

const NOM_D_ADRESSE = /(?:href|url|src)$/iu
const DEFINITION_D_ADRESSE = /(?:href|url|src)$|^(?:canonical|path)$/iu
const NOM_DE_COURRIEL = /^email$/iu
const ATTRIBUTS_D_ADRESSE = new Set(['to', 'as', 'poster', 'background'])
const PROPRIETES_D_IMAGE = /^(?:--|background|mask|list|border|cursor|content|filter|clip)/u
const IMAGE = /\.(?:png|jpe?g|webp|avif)$/iu
const sansCoupure = texte => decoderEntites(texte).replace(/[\t\r\n]+/gu, '').replaceAll('\\', '/').replace(/^[\u0000-\u0020]+/u, '').trim()

function litteralSur(valeur, guard) {
  const adresse = sansCoupure(valeur)
  if (adresse.startsWith('//') || /^https?:/iu.test(adresse)) return lienAutorise(adresse, guard.liens_autorises)
  if (/^mailto:/iu.test(adresse)) return courrielAutorise(adresse)
  return /^tel:[+\d\s.-]+$/iu.test(adresse) || !/^[^/?#]*:/u.test(adresse) || /^[a-z\d-]+\.[a-z]+\s*:\s/iu.test(adresse)
}

function nomDe(n) {
  const nom = n && ts.isComputedPropertyName(n) ? nu(n.expression) : n
  return nom && (ts.isIdentifier(nom) || estLitteralTexte(nom)) ? nom.text : null
}

function adressesDuFichier(sf, fichier, guard) {
  const variables = new Map()
  const ranger = (nom, valeur) => variables.set(nom, [...(variables.get(nom) ?? []), valeur])
  const relever = n => {
    if (ts.isImportDeclaration(n) && n.importClause) {
      const { name, namedBindings } = n.importClause
      const module = n.moduleSpecifier.text
      if (name) ranger(name.text, { module, origine: 'default' })
      if (namedBindings && ts.isNamespaceImport(namedBindings)) ranger(namedBindings.name.text, { module, origine: '*' })
      else if (namedBindings) for (const e of namedBindings.elements) ranger(e.name.text, { module, origine: (e.propertyName ?? e.name).text })
    } else if ((ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isBindingElement(n)) && ts.isIdentifier(n.name)) ranger(n.name.text, { noeud: n })
    else if ((ts.isFunctionDeclaration(n) || ts.isClassLike(n) || ts.isEnumDeclaration(n)) && n.name) ranger(n.name.text, { declaration: n })
    ts.forEachChild(n, relever)
  }
  relever(sf)

  const protege = module => {
    const chemin = module.startsWith('@/') ? `veilix-frontend/${module.slice(2)}` : posix.normalize(posix.join(posix.dirname(fichier), module))
    return /^(?:@\/|\.{1,2}\/)/u.test(module) && moduleAutorise(module, fichier, guard.imports_autorises) && !guard.allowed_paths.some(p => chemin.startsWith(p) || p.startsWith(`${chemin}.`))
  }
  const importeProtege = (nom, attendu) => {
    const trouves = variables.get(nom) ?? []
    return trouves.length === 1 && Boolean(trouves[0].module) && protege(trouves[0].module) && (!attendu || trouves[0].origine === attendu.nom && trouves[0].module === attendu.module)
  }
  const constante = nom => {
    const trouves = variables.get(nom) ?? []
    const [declaration] = trouves
    const n = declaration?.noeud
    return trouves.length === 1 && n && ts.isVariableDeclaration(n) && n.parent.flags & ts.NodeFlags.Const && n.initializer ? nu(n.initializer) : null
  }
  const tableSure = (n, vus) => {
    const cible = nu(n)
    if (ts.isIdentifier(cible) && importeProtege(cible.text)) return true
    const table = ts.isIdentifier(cible) ? constante(cible.text) : cible
    return Boolean(table) && (ts.isObjectLiteralExpression(table) || ts.isArrayLiteralExpression(table)) && feuillesSures(table, vus)
  }
  const feuillesSures = (n, vus) => {
    const valeur = nu(n)
    if (ts.isArrayLiteralExpression(valeur)) return valeur.elements.every(e => feuillesSures(e, vus))
    if (ts.isObjectLiteralExpression(valeur)) return valeur.properties.every(e => ts.isPropertyAssignment(e) && feuillesSures(e.initializer, vus))
    return sure(valeur, vus)
  }
  const proprieteSure = (n, nom) => NOM_D_ADRESSE.test(nom) && !/\b(?:params|searchParams)\b/u.test(n.expression.getText(sf))
  const variableSure = (nom, vus) => {
    if (vus.has(nom)) return false
    const suite = new Set([...vus, nom])
    const trouves = variables.get(nom) ?? []
    return trouves.length > 0 && trouves.every(({ module, origine, noeud }) => {
      if (module) return origine !== '*' && (protege(module) || IMAGE.test(module) || origine !== 'default' && NOM_D_ADRESSE.test(origine) && module !== 'next/navigation')
      if (!noeud) return false
      if (ts.isBindingElement(noeud)) {
        return ts.isObjectBindingPattern(noeud.parent) && !noeud.dotDotDotToken && NOM_D_ADRESSE.test(nomDe(noeud.propertyName ?? noeud.name) ?? '')
          && (!noeud.initializer || sure(noeud.initializer, suite))
      }
      const valeur = constante(nom)
      return valeur !== null && sure(valeur, suite)
    })
  }
  const gabaritSur = n => {
    const tete = sansCoupure(n.head.text)
    if (/^(?:\/[^/]|#)/u.test(tete)) return true
    if (tete) return false
    const premier = nu(n.templateSpans[0].expression)
    if (!/^[/?#]/u.test(n.templateSpans[0].literal.text)) return false
    return ts.isIdentifier(premier) && importeProtege(premier.text, guard.adresse_du_site)
  }
  const sure = (n, vus = new Set()) => {
    const valeur = nu(n)
    if (estLitteralTexte(valeur)) return litteralSur(valeur.text, guard)
    if (valeur.kind === ts.SyntaxKind.NullKeyword || ts.isIdentifier(valeur) && valeur.text === 'undefined') return true
    if (ts.isTemplateExpression(valeur)) return gabaritSur(valeur)
    if (ts.isConditionalExpression(valeur)) return sure(valeur.whenTrue, vus) && sure(valeur.whenFalse, vus)
    if (ts.isBinaryExpression(valeur)) {
      const k = valeur.operatorToken.kind
      if (k === ts.SyntaxKind.AmpersandAmpersandToken) return sure(valeur.right, vus)
      return (k === ts.SyntaxKind.BarBarToken || k === ts.SyntaxKind.QuestionQuestionToken) && sure(valeur.left, vus) && sure(valeur.right, vus)
    }
    if (ts.isIdentifier(valeur)) return variableSure(valeur.text, vus)
    if (ts.isPropertyAccessExpression(valeur)) return proprieteSure(valeur, valeur.name.text)
    if (ts.isElementAccessExpression(valeur)) {
      if (estLitteralTexte(nu(valeur.argumentExpression))) return proprieteSure(valeur, nu(valeur.argumentExpression).text)
      return tableSure(valeur.expression, vus)
    }
    if (ts.isCallExpression(valeur) && ts.isIdentifier(valeur.expression)) {
      const module = guard.fonctions_d_adresse[valeur.expression.text]
      return Boolean(module) && importeProtege(valeur.expression.text, { nom: valeur.expression.text, module }) && valeur.arguments.length > 0 && sure(valeur.arguments[0], vus)
    }
    return false
  }

  const adressesDe = n => {
    if (ts.isJsxAttribute(n)) {
      const nom = n.name.getText(sf)
      if (!DEFINITION_D_ADRESSE.test(nom) && !ATTRIBUTS_D_ADRESSE.has(nom) || !n.initializer) return []
      return [ts.isJsxExpression(n.initializer) ? n.initializer.expression : n.initializer]
    }
    if (ts.isPropertyAssignment(n) || ts.isEnumMember(n)) return DEFINITION_D_ADRESSE.test(nomDe(n.name) ?? '') ? [n.initializer] : []
    if (ts.isShorthandPropertyAssignment(n)) return DEFINITION_D_ADRESSE.test(n.name.text) ? [n.name] : []
    if (ts.isGetAccessorDeclaration(n)) return DEFINITION_D_ADRESSE.test(nomDe(n.name) ?? '') ? [n] : []
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) return NOM_D_ADRESSE.test(n.name.text) && n.initializer && !estFonction(nu(n.initializer)) ? [n.initializer] : []
    if (ts.isBindingElement(n) && ts.isIdentifier(n.name) && NOM_D_ADRESSE.test(n.name.text)) return [n.name]
    if (ts.isExportSpecifier(n) && n.propertyName && NOM_D_ADRESSE.test(n.name.text)) return [n.propertyName]
    if (ts.isNewExpression(n) && n.expression.getText(sf) === 'URL') return [...(n.arguments ?? [])]
    if (ts.isBinaryExpression(n) && ts.isIdentifier(nu(n.left)) && NOM_D_ADRESSE.test(nu(n.left).text)
      && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      return [n.operatorToken.kind === ts.SyntaxKind.EqualsToken ? n.right : n]
    }
    return []
  }
  const courrielSur = (n, vus = new Set()) => {
    const valeur = nu(n)
    if (estLitteralTexte(valeur)) {
      return [...sansCoupure(valeur.text).replace(/%40/gu, '@').matchAll(/@([^\s@?,;&<>"')]*)/gu)].every(([, hote]) => /^(?:[a-z\d-]+\.)*veilix\.fr\.?$/iu.test(hote))
    }
    if (ts.isConditionalExpression(valeur)) return courrielSur(valeur.whenTrue, vus) && courrielSur(valeur.whenFalse, vus)
    if (ts.isPropertyAccessExpression(valeur)) return NOM_DE_COURRIEL.test(valeur.name.text) && !/\b(?:params|searchParams)\b/u.test(valeur.getText(sf))
    if (!ts.isIdentifier(valeur) || vus.has(valeur.text)) return false
    const source = constante(valeur.text)
    return source !== null && courrielSur(source, new Set([...vus, valeur.text]))
  }
  const courrielsDe = n => {
    if (ts.isJsxAttribute(n)) return NOM_DE_COURRIEL.test(n.name.getText(sf)) && n.initializer ? [ts.isJsxExpression(n.initializer) ? n.initializer.expression : n.initializer] : []
    if (ts.isPropertyAssignment(n) || ts.isEnumMember(n)) return NOM_DE_COURRIEL.test(nomDe(n.name) ?? '') ? [n.initializer] : []
    if (ts.isShorthandPropertyAssignment(n)) return NOM_DE_COURRIEL.test(n.name.text) ? [n.name] : []
    return ts.isGetAccessorDeclaration(n) && NOM_DE_COURRIEL.test(nomDe(n.name) ?? '') ? [n] : []
  }
  const imageAssemblee = n => ts.isTemplateExpression(n) && [n.head, ...n.templateSpans.slice(0, -1).map(s => s.literal)].some(p => /url\(\s*["']?[^)]*$/iu.test(p.text))
  const enClair = n => n.getText(sf).replace(/\s+/gu, ' ')
  const sourcesDe = e => {
    const noms = new Set()
    const relire = n => {
      if (ts.isIdentifier(n)) noms.add(n.text)
      ts.forEachChild(n, relire)
    }
    relire(e)
    return [...noms].flatMap(nom => (variables.get(nom) ?? []).flatMap(({ module, origine, noeud, declaration }) => {
      if (module) return [`${nom} importé de ${module} (${origine})`]
      if (declaration) return [enClair(declaration)]
      return noeud && ts.isVariableDeclaration(noeud) && noeud.initializer && estFonction(nu(noeud.initializer)) ? [enClair(noeud)] : []
    }))
  }
  return n => [
    ...adressesDe(n).filter(e => e && !sure(e)).flatMap(e => [enClair(e), ...sourcesDe(e)]).map(texte => `adresse_calculee:${texte}`),
    ...courrielsDe(n).filter(e => e && !courrielSur(e)).flatMap(e => [enClair(e), ...sourcesDe(e)]).map(texte => `courriel_calcule:${texte}`),
    ...(imageAssemblee(n) ? [`adresse_calculee:${enClair(n)}`] : []),
    ...(ts.isPropertyAssignment(n) && PROPRIETES_D_IMAGE.test(nomDe(n.name) ?? '') && additionDeNoms(nu(n.initializer)) ? [`adresse_calculee:${enClair(n)}`] : []),
  ]
}

export const EXPLICATIONS = {
  adresse_calculee: 'écris l’adresse en entier, ou un gabarit qui commence par un chemin interne comme `/blog/${slug}`, par une ancre `#${id}` ou par `${SITE_URL}/` ; dans une liste, nomme la propriété href',
  courriel_calcule: 'une propriété email contient un texte écrit en entier, et toute adresse y finit par @veilix.fr',
  attente: 'une page de contenu est statique : pas de await ni de lecture des paramètres de la requête',
  lien: 'seuls les domaines de liens_autorises sont admis',
  navigation_entiere: 'importe par leur nom les fonctions utiles de next/navigation',
  appel: 'appelle seulement une fonction importée ou déclarée dans ce fichier',
  methode: 'cette méthode n’est pas dans la liste admise',
  concatenation: 'écris le texte d’un seul tenant',
}

const estFonction = n => ts.isArrowFunction(n) || ts.isFunctionExpression(n)

function fonctionsConnues(sf) {
  const locales = new Set()
  const sures = new Set()
  const douteuses = new Set()
  const noms = (cible, sur) => {
    if (ts.isIdentifier(cible)) (sur ? sures : douteuses).add(cible.text)
    else for (const element of cible.elements) if (!ts.isOmittedExpression(element)) noms(element.name, false)
  }
  const etat = n => {
    if (!ts.isArrayBindingPattern(n.name) || !n.initializer) return false
    const appel = nu(n.initializer)
    return ts.isCallExpression(appel) && ts.isIdentifier(appel.expression) && appel.expression.text === 'useState' && n.name.elements.length === 2
  }
  const visiter = n => {
    if (ts.isImportClause(n) && n.name || ts.isImportSpecifier(n) || ts.isNamespaceImport(n)) sures.add(n.name.text)
    else if (ts.isFunctionDeclaration(n) && n.name) { sures.add(n.name.text); locales.add(n.name.text) }
    else if (ts.isParameter(n) || ts.isCatchClause(n) && n.variableDeclaration) noms((n.variableDeclaration ?? n).name, false)
    else if (ts.isVariableDeclaration(n) && etat(n)) {
      const [valeur, changer] = n.name.elements
      if (!ts.isOmittedExpression(valeur)) noms(valeur.name, false)
      noms(changer.name, ts.isIdentifier(changer.name))
    } else if (ts.isVariableDeclaration(n)) {
      const fonction = Boolean(n.initializer) && estFonction(nu(n.initializer))
      noms(n.name, fonction)
      if (fonction && ts.isIdentifier(n.name)) locales.add(n.name.text)
    }
    else if (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      const relever = c => { if (ts.isIdentifier(c)) douteuses.add(c.text); else ts.forEachChild(c, relever) }
      if (!ts.isPropertyAccessExpression(nu(n.left))) relever(n.left)
    } else if (ts.isClassLike(n) && n.name) douteuses.add(n.name.text)
    ts.forEachChild(n, visiter)
  }
  visiter(sf)
  return { connue: nom => sures.has(nom) && !douteuses.has(nom), locale: nom => locales.has(nom) }
}

function importes(sf) {
  const noms = new Set()
  for (const instruction of sf.statements) {
    if (!ts.isImportDeclaration(instruction) || !instruction.importClause) continue
    const { name, namedBindings } = instruction.importClause
    if (name) noms.add(name.text)
    if (namedBindings) for (const element of ts.isNamespaceImport(namedBindings) ? [namedBindings] : namedBindings.elements) noms.add(element.name.text)
  }
  return noms
}

export function analyserCode(source, fichier, guard, lignes = new Map()) {
  const constats = new Map()
  let courant = null
  const noter = cle => {
    constats.set(cle, (constats.get(cle) ?? 0) + 1)
    const ligne = courant ? sf.getLineAndCharacterOfPosition(courant.getStart(sf)).line + 1 : 1
    lignes.set(cle, new Set([...(lignes.get(cle) ?? []), ligne]))
  }
  const tsx = /\.[cm]?[jt]sx$/u.test(fichier)
  const sf = ts.createSourceFile(fichier, source, ts.ScriptTarget.Latest, true, tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  if ((sf.parseDiagnostics ?? []).length > 0) noter('syntaxe')
  const donnees = (guard.fichiers_de_donnees ?? []).some(p => fichier.startsWith(p))
  const imports = guard.imports_autorises

  const texte = valeur => {
    const brut = decoderEntites(valeur).toLowerCase().replace(/[\s\p{Cc}\p{Cf}]+/gu, '')
    for (const motif of CONTENUS) if (motif.test(brut)) noter(`contenu:${motif.source}`)
    for (const lien of liensDuTexte(valeur)) if (!lienAutorise(lien, guard.liens_autorises)) noter(`lien:${lien}`)
  }

  const adresses = adressesDuFichier(sf, fichier, guard)
  const { connue, locale } = fonctionsConnues(sf)
  const cleFixe = n => estLitteralTexte(nu(n)) || ts.isNumericLiteral(nu(n))
  const tableLisible = n => {
    const objet = nu(n)
    if (ts.isIdentifier(objet)) return !locale(objet.text)
    if (objet.kind === ts.SyntaxKind.ThisKeyword) return true
    if (ts.isPropertyAccessExpression(objet)) return tableLisible(objet.expression)
    if (ts.isElementAccessExpression(objet)) return cleFixe(objet.argumentExpression) && tableLisible(objet.expression)
    return false
  }
  const declare = nom => { if (nom && ts.isIdentifier(nom) && RESERVES.has(nom.text)) noter(`ombrage:${nom.text}`) }
  const importesDuFichier = importes(sf)
  const rappelSur = n => {
    const valeur = nu(n)
    return estFonction(valeur) || ts.isIdentifier(valeur) && (connue(valeur.text) || APPELS_GLOBAUX.has(valeur.text))
  }
  const appel = n => {
    const cible = nu(n.expression)
    if (cible.kind === ts.SyntaxKind.ImportKeyword) return
    if (ts.isIdentifier(cible)) {
      if (!connue(cible.text) && !APPELS_GLOBAUX.has(cible.text)) noter(`appel:${cible.text}`)
      if (CROCHETS_A_RAPPEL.has(cible.text)) {
        for (const argument of n.arguments) if (ts.isElementAccessExpression(nu(argument))) noter('rappel_calcule')
        if (cible.text !== 'useState' && n.arguments[0] && !rappelSur(n.arguments[0])) noter('rappel_calcule')
      }
      return
    }
    if (!ts.isPropertyAccessExpression(cible)) {
      noter('appel_calcule')
      return
    }
    const methode = cible.name.text
    const racine = nu(cible.expression)
    const importee = ts.isIdentifier(racine) && importesDuFichier.has(racine.text) && connue(racine.text)
    if (!importee && !METHODES.has(methode)) noter(`methode:${methode}`)
    if (METHODES_A_RAPPEL.has(methode)) {
      const rappel = n.arguments[methode === 'from' || methode.startsWith('replace') ? 1 : 0]
      if (rappel && !rappelSur(rappel) && !(methode.startsWith('replace') && estLitteralTexte(nu(rappel)))) noter('rappel_calcule')
    }
  }

  const visiter = n => {
    courant = n
    adresses(n).forEach(noter)
    if (ts.isAwaitExpression(n) || ts.isForOfStatement(n) && n.awaitModifier) noter('attente')
    if (ts.isCallExpression(n)) appel(n)
    if (ts.isNewExpression(n) && !CONSTRUCTEURS.has(n.expression.getText(sf))) noter('construction')
    if (ts.isClassLike(n) || ts.isDecorator(n)) noter('classe')
    if (ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isBindingElement(n) || ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n)
      || ts.isClassLike(n) || ts.isImportClause(n) || ts.isImportSpecifier(n) || ts.isNamespaceImport(n) || ts.isImportEqualsDeclaration(n)
      || ts.isEnumDeclaration(n) || ts.isModuleDeclaration(n)) declare(n.name)
    if (ts.isElementAccessExpression(n) && !cleFixe(n.argumentExpression) && !tableLisible(n.expression)) noter('acces_calcule')
    if (ts.isSpreadElement(n) && n.parent && ts.isCallExpression(n.parent)) noter('arguments_etales')
    if (ts.isElementAccessExpression(n) && additionDeNoms(nu(n.argumentExpression))) noter('acces_additionne')
    if (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment
      && (ts.isPropertyAccessExpression(nu(n.left)) || ts.isElementAccessExpression(nu(n.left)))) noter('affectation_de_propriete')
    if ((ts.isPropertyAssignment(n) || ts.isShorthandPropertyAssignment(n) || ts.isMethodDeclaration(n) || ts.isGetAccessorDeclaration(n)) && n.name
      && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name)) && (METHODES.has(n.name.text) || IMPLICITES.has(n.name.text))
      && !(ts.isPropertyAssignment(n) && valeurInerte(n.initializer))) noter(`methode_redefinie:${n.name.text}`)
    if (ts.isComputedPropertyName(n) && !estLitteralTexte(nu(n.expression)) && !ts.isNumericLiteral(nu(n.expression))) noter('cle_calculee')

    if (donnees && FONCTIONS.has(n.kind)) noter('code_dans_traductions')

    if (ts.isIdentifier(n) || ts.isPrivateIdentifier(n)) {
      if (n.getText(sf).includes('\\')) noter('identifiant_echappe')
      const nom = n.text
      if (positionPropriete(n)) {
        if (PROPRIETES.has(nom)) noter(`propriete:${nom}`)
      } else if (IDENTIFIANTS.has(nom)) {
        noter(`identifiant:${nom}`)
      }
    }

    if (estLitteralTexte(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n) || ts.isJsxText(n)) {
      const valeur = n.text
      if (!ts.isJsxText(n) && CHAINES.has(valeur.trim())) noter(`chaine:${valeur.trim()}`)
      texte(valeur)
    }

    if (ts.isExpressionStatement(n) && ts.isStringLiteral(n.expression) && /^use (client|server)$/u.test(n.expression.text)) noter('directive')

    if (ts.isElementAccessExpression(n) && !accesSimple(n.argumentExpression)) noter('acces_calcule')
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken && (estLitteralTexte(n.left) || estLitteralTexte(n.right) || ts.isTemplateExpression(n.left) || ts.isTemplateExpression(n.right))) noter('concatenation')
    if (ts.isTemplateExpression(n) && n.templateSpans.some(s => estLitteralTexte(s.expression) || ts.isTemplateExpression(s.expression))) noter('concatenation')
    if (ts.isTaggedTemplateExpression(n)) noter('gabarit_etiquete')

    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) noter('import_dynamique')
    if (ts.isMetaProperty(n)) noter('import_meta')
    if (ts.isImportEqualsDeclaration(n) || ts.isExternalModuleReference(n)) noter('import_require')
    if (ts.isWithStatement(n) || n.kind === ts.SyntaxKind.DebuggerStatement) noter('instruction_interdite')
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) {
      if (!moduleAutorise(n.moduleSpecifier.text, fichier, imports)) noter(`module:${n.moduleSpecifier.text}`)
      const entier = ts.isImportDeclaration(n) ? n.importClause?.namedBindings && ts.isNamespaceImport(n.importClause.namedBindings) : !n.exportClause || ts.isNamespaceExport(n.exportClause)
      if (entier && n.moduleSpecifier.text === 'next/navigation') noter('navigation_entiere')
    }
    if (ts.isImportTypeNode(n)) noter('import_type')

    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const balise = n.tagName
      if (ts.isJsxNamespacedName(balise)) noter('balise_espace_de_noms')
      else if (ts.isIdentifier(balise) && /^[a-z]/u.test(balise.text) && !BALISES.has(balise.text)) noter(`balise:${balise.text}`)
      else if (ts.isIdentifier(balise) && !/^[a-z]/u.test(balise.text) && !connue(balise.text)) noter('balise_calculee')
      else if (ts.isPropertyAccessExpression(balise)) {
        let racine = balise
        while (ts.isPropertyAccessExpression(racine)) racine = racine.expression
        if (!ts.isIdentifier(racine) || !importesDuFichier.has(racine.text) || !connue(racine.text)) noter('balise_calculee')
      }
      const intrinseque = ts.isIdentifier(balise) && /^[a-z]/u.test(balise.text)
      for (const attribut of n.attributes.properties) {
        if (ts.isJsxSpreadAttribute(attribut)) {
          if (intrinseque) noter('attributs_etales')
          continue
        }
        const nom = attribut.name.getText(sf)
        if (nom === 'dangerouslySetInnerHTML' || intrinseque && (ATTRIBUTS.has(nom) || /^on/iu.test(nom) && attribut.initializer && ts.isStringLiteral(attribut.initializer))) noter(`attribut:${nom}`)
      }
    }

    ts.forEachChild(n, visiter)
  }
  visiter(sf)
  return constats
}

export function nouveauxConstats(avant, apres, fichier, guard, lignes) {
  const base = avant === null ? new Map() : analyserCode(avant, fichier, guard)
  const nouveau = analyserCode(apres, fichier, guard, lignes)
  const sortie = []
  for (const [cle, nombre] of nouveau) if (nombre > (base.get(cle) ?? 0)) sortie.push(cle)
  return sortie
}
