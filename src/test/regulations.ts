/**
 * Regulation facts read from the committed generated data (src/data/generated/<gen>/), so tests
 * follow the data: the default, the list order and which regulations have Smogon popular data.
 * Adding a regulation as the new default then needs no test edits. Tests that are about one
 * particular regulation's own content still name its id.
 */
import type { PopularFile, RegulationRecord, RegulationsFile } from '../data/types'

const regulationFiles = import.meta.glob<{ default: RegulationsFile }>(
  '../data/generated/*/regulations.json',
  { eager: true },
)
const popularFiles = import.meta.glob<{ default: PopularFile }>(
  '../data/generated/*/popular.json',
  { eager: true },
)

/** The regulations of a generation in config order (the first one is shown first). */
export function regulationRecords(gen: string): RegulationRecord[] {
  const file = regulationFiles[`../data/generated/${gen}/regulations.json`]
  if (!file) {
    throw new Error(
      `no committed regulations file for gen "${gen}" (src/data/generated/${gen}/regulations.json)`,
    )
  }
  return file.default.regulations
}

/** Ids in config order. */
export function regulationIds(gen: string): string[] {
  return regulationRecords(gen).map((r) => r.id)
}

/** The one regulation marked `default` in the committed data. */
export function defaultRegulation(gen: string): RegulationRecord {
  const defaults = regulationRecords(gen).filter((r) => r.default)
  if (defaults.length !== 1) throw new Error(`${gen}: expected one default, got ${defaults.length}`)
  return defaults[0]!
}

/** Ids (config order) of the regulations that have Smogon popular data. */
export function popularRegulationIds(gen: string): string[] {
  const popular = popularFiles[`../data/generated/${gen}/popular.json`]?.default
  return regulationIds(gen).filter((id) => !!popular?.regs[id])
}

/** Localized label of a regulation as the app shows it, e.g. "Reg M-C" or "Reg. M-C". */
export function regulationLabel(gen: string, id: string, lang: 'en' | 'de' = 'en'): string {
  const r = regulationRecords(gen).find((x) => x.id === id)
  if (!r) throw new Error(`${gen}: no regulation ${id}`)
  return r.label[lang]
}
