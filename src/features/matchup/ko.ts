import type { DataGenId } from '../../bridge/types'
import type { MoveResult } from '../../engine/types'
import type { Lang } from '../../i18n'
import { translateKo, type NameLookup } from '../../i18n/koText'
import { getLib } from '../../state/lib'

export type KoLevel = 'ko1' | 'ko1p' | 'ko2' | 'ko3' | 'none'

/** NCP may emit HTML (status/joke texts); we only ever show it as plain text. */
export function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Classify NCP's KO chance text: `ko1` = guaranteed or >= 50% OHKO, `ko1p` = possible OHKO,
 * `ko2`/`ko3` = (guaranteed/likely) 2HKO / 3HKO, `none` = anything slower or no damage.
 */
export function koLevel(text: string): KoLevel {
  const m = /(\d+|O)HKO/.exec(text)
  if (!m) return 'none'
  const n = m[1] === 'O' ? 1 : Number(m[1])
  const chance = /(\d+(?:\.\d+)?)% chance/.exec(text)
  const sure = !chance && !/possible/i.test(text)
  if (n === 1) return sure || (chance && Number(chance[1]) >= 50) ? 'ko1' : 'ko1p'
  if (n === 2) return 'ko2'
  if (n === 3) return 'ko3'
  return 'none'
}

/** The `(48 - 56.9%)` part of NCP's damage text; falls back to the computed range. */
export function percentText(damageText: string, range: [number, number]): string {
  const m = /\(([^)]*%)\)/.exec(damageText)
  return m?.[1] ?? `${range[0]} - ${range[1]}%`
}

/** NCP names -> display names of `gen` in `lang` (for the text translators). */
export function nameLookup(gen: DataGenId, lang: Lang): NameLookup {
  const { bridge } = getLib()
  return (kind, ncp) => {
    const id = bridge.showdownId(gen, kind, ncp)
    return id ? bridge.displayName(gen, kind, id, lang) : undefined
  }
}

/** NCP's KO chance text as plain text in `lang` (English when it cannot be translated). */
export function koText(r: MoveResult, gen: DataGenId, lang: Lang): string {
  return translateKo(plainText(r.koChance), lang, nameLookup(gen, lang))
}

/**
 * The one-line result NCP shows for a move: `<description>: <damage> -- <KO chance>`. Without
 * `ko` the engine's English KO text is used.
 */
export function moveLine(r: MoveResult, ko = plainText(r.koChance)): string {
  return `${plainText(r.description)}: ${plainText(r.damageText)} -- ${ko}`
}
