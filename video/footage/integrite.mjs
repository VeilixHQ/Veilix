import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'

const SHA256 = /^[0-9a-f]{64}$/

export function assetAutorise(adresse) {
  try {
    const url = new URL(adresse)
    return url.protocol === 'https:' && url.hostname === 'assets.mixkit.co' && url.port === '' && url.username === '' && url.password === ''
  } catch {
    return false
  }
}

export function empreinteFichier(chemin) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(chemin)
      .on('data', bloc => hash.update(bloc))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')))
  })
}

export function controlerEmpreinte(clip, empreinte, { figer }) {
  if (clip.sha256 !== undefined) {
    if (!SHA256.test(clip.sha256)) throw new Error(`${clip.id} : empreinte mal formée dans clips.json`)
    if (clip.sha256 !== empreinte) {
      throw new Error(`${clip.id} : empreinte ${empreinte} différente de clips.json (${clip.sha256}), fichier refusé`)
    }
    return { statut: 'conforme' }
  }
  if (figer) return { statut: 'figée', sha256: empreinte }
  return {
    statut: 'non vérifiée',
    avertissement: `${clip.id} : AUCUNE EMPREINTE dans clips.json, contenu accepté sans vérification. Relancez avec --figer pour enregistrer ${empreinte} après avoir regardé le clip.`,
  }
}

export async function enregistrerSortie(sortie, trace) {
  await writeFile(trace, `${await empreinteFichier(sortie)}\n`)
}

export async function controlerSortie(sortie, trace) {
  if (!existsSync(trace)) return false
  const attendue = (await readFile(trace, 'utf8')).trim()
  if (attendue !== (await empreinteFichier(sortie))) {
    throw new Error(`${sortie} a été modifié depuis sa production : supprimez-le pour le régénérer depuis le fichier vérifié`)
  }
  return true
}
