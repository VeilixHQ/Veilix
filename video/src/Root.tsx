import { Composition } from 'remotion'
import type { ComponentType } from 'react'
import type { Lang } from './kit'
import { CreerUnAlias } from './films/CreerUnAlias'
import { CouperUnAlias } from './films/CouperUnAlias'
import { Repondre } from './films/Repondre'
import { AlerteDeFuite } from './films/AlerteDeFuite'

type Film = { id: string; seconds: number; component: ComponentType<{ lang: Lang }> }

export const FILMS: Film[] = [
  { id: 'creer-un-alias', seconds: 15, component: CreerUnAlias },
  { id: 'couper-un-alias', seconds: 6, component: CouperUnAlias },
  { id: 'repondre-depuis-alias', seconds: 8, component: Repondre },
  { id: 'alerte-de-fuite', seconds: 8, component: AlerteDeFuite },
]

const FORMATS = [
  { suffix: 'carre', width: 1080, height: 1080 },
  { suffix: 'vertical', width: 1080, height: 1920 },
]

export function Root() {
  return (
    <>
      {FILMS.flatMap(film => FORMATS.map(format => (
        <Composition
          key={`${film.id}-${format.suffix}`}
          id={`${film.id}-${format.suffix}`}
          component={film.component}
          durationInFrames={film.seconds * 30}
          fps={30}
          width={format.width}
          height={format.height}
          defaultProps={{ lang: 'fr' as Lang }}
        />
      )))}
    </>
  )
}
