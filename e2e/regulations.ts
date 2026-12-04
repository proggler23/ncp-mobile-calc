/**
 * Regulation facts of the committed generated data, read when a test runs (the same facts as
 * src/test/regulations.ts, which only works under Vitest). The e2e tests use these instead of
 * pinning the current default or list, so a new default regulation needs no spec edits.
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

interface RegRecord {
  id: string
  label: { en: string; de: string }
  default?: true
}

const GENERATED = fileURLToPath(new URL('../src/data/generated/', import.meta.url))
const readJson = <T>(gen: string, file: string): T =>
  JSON.parse(readFileSync(`${GENERATED}${gen}/${file}`, 'utf8')) as T

/** The regulations of a generation in config order (the first one is shown first). */
export function regulationRecords(gen: string): RegRecord[] {
  const path = `${GENERATED}${gen}/regulations.json`
  if (!existsSync(path)) {
    throw new Error(`no committed regulations file for gen "${gen}" (${path})`)
  }
  return readJson<{ regulations: RegRecord[] }>(gen, 'regulations.json').regulations
}

export function regulationIds(gen: string): string[] {
  return regulationRecords(gen).map((r) => r.id)
}

/** The one regulation marked `default` in the committed data. */
export function defaultRegulation(gen: string): RegRecord {
  const defaults = regulationRecords(gen).filter((r) => r.default)
  if (defaults.length !== 1) throw new Error(`${gen}: expected one default, got ${defaults.length}`)
  return defaults[0]!
}

/** Ids (config order) of the regulations that have Smogon popular data. */
export function popularRegulationIds(gen: string): string[] {
  const popular = readJson<{ regs: Record<string, unknown> }>(gen, 'popular.json').regs
  return regulationIds(gen).filter((id) => id in popular)
}

/** The label as the app shows it, e.g. "Reg M-C" (en) or "Reg. M-C" (de). */
export function regulationLabel(gen: string, id: string, lang: 'en' | 'de' = 'en'): string {
  const r = regulationRecords(gen).find((x) => x.id === id)
  if (!r) throw new Error(`${gen}: no regulation ${id}`)
  return r.label[lang]
}
