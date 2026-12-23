import ts from 'typescript'
import { posix } from 'node:path'
import { liensDuTexte, lienAutorise } from './commun.mjs'

const IDENTIFIANTS = new Set([
  'fetch', 'sendBeacon', 'importScripts', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'RTCPeerConnection',
  'Worker', 'SharedWorker', 'ServiceWorker', 'eval', 'Function', 'AsyncFunction', 'Reflect', 'Proxy', 'globalThis',
  'global', 'window', 'self', 'top', 'parent', 'frames', 'opener', 'document', 'navigator', 'location', 'history',
  'process', 'require', 'module', 'exports', '__dirname', '__filename', 'Buffer', 'createRequire', 'setTimeout',
  'setInterval', 'setImmediate', 'queueMicrotask', 'requestIdleCallback', 'localStorage', 'sessionStorage',
  'indexedDB', 'caches', 'cookieStore', 'postMessage', 'redirect', 'permanentRedirect', 'useRouter', 'RedirectType',
  'createElement', 'cloneElement', 'createPortal', 'constructor', 'prototype', '__proto__', 'getPrototypeOf',
  'setPrototypeOf', 'defineProperty', 'getBuiltinModule', 'atob', 'fromCharCode', 'fromCodePoint', 'unescape',
  'decodeURIComponent',
])

const PROPRIETES = new Set([
  'constructor', 'prototype', '__proto__', '__defineGetter__', '__defineSetter__', '__lookupGetter__', 'getPrototypeOf',
  'setPrototypeOf', 'defineProperty', 'sendBeacon', 'cookie', 'credentials', 'clipboard', 'innerHTML', 'outerHTML',
  'insertAdjacentHTML', 'srcdoc', 'srcDoc', 'httpEquiv', 'dangerouslySetInnerHTML', 'formAction', 'location',
  'localStorage', 'sessionStorage', 'indexedDB', 'getBuiltinModule', 'mainModule', 'binding', 'fetch', 'eval',
  'process', 'globalThis', 'window', 'document', 'createElement', 'cloneElement', 'fromCharCode', 'fromCodePoint',
  'execCommand', 'importScripts', 'postMessage', 'redirect', 'permanentRedirect',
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

export function analyserCode(source, fichier, guard) {
  const constats = new Map()
  const noter = cle => constats.set(cle, (constats.get(cle) ?? 0) + 1)
  const tsx = /\.[cm]?[jt]sx$/u.test(fichier)
  const sf = ts.createSourceFile(fichier, source, ts.ScriptTarget.Latest, true, tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  if ((sf.parseDiagnostics ?? []).length > 0) noter('syntaxe')
  const donnees = (guard.fichiers_de_donnees ?? []).some(p => fichier.startsWith(p))
  const imports = guard.imports_autorises

  const texte = valeur => {
    const brut = valeur.toLowerCase().replace(/[\s\p{Cc}\p{Cf}]+/gu, '')
    for (const motif of CONTENUS) if (motif.test(brut)) noter(`contenu:${motif.source}`)
    for (const lien of liensDuTexte(valeur)) if (!lienAutorise(lien, guard.liens_autorises)) noter(`lien:${lien}`)
  }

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

export function nouveauxConstats(avant, apres, fichier, guard) {
  const base = avant === null ? new Map() : analyserCode(avant, fichier, guard)
  const nouveau = analyserCode(apres, fichier, guard)
  const sortie = []
  for (const [cle, nombre] of nouveau) if (nombre > (base.get(cle) ?? 0)) sortie.push(cle)
  return sortie
}
