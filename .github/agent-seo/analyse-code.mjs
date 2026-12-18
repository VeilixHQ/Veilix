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
  'execCommand', 'importScripts', 'postMessage',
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

  const visiter = n => {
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
    if (ts.isComputedPropertyName(n) && !accesSimple(n.expression)) noter('cle_calculee')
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
