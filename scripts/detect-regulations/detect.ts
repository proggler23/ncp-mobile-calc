/** Pure comparison logic: which regulations are new and what their manual entries look like. */
import type { LearnsetDelta } from '../../src/data/types'
import type { FoundRegulation } from './parse-formats'

export const toID = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '')

export type Kind = 'species' | 'item'
/** Classifier backed by the pinned pokemon-showdown dex (same mod as the build). */
export type Classify = (id: string) => Kind | 'unknown'

export interface ManualEntry {
  base: string
  verified: boolean
  source: string
  note: string
  addSpecies: string[]
  addItems: string[]
  removeSpecies?: string[]
  removeItems?: string[]
  learnsets?: LearnsetDelta
}

export interface RegulationReport {
  id: string
  label: { en: string; de: string }
  format: string
  base: string
  baseFormat: string
  addSpecies: string[]
  addItems: string[]
  removeSpecies: string[]
  removeItems: string[]
  unresolved: string[]
  learnsetsRestated: LearnsetDelta | null
  manual: ManualEntry
}

export interface CurrentReg {
  id: string
  format?: string
}

const sorted = (ids: Iterable<string>) => [...new Set(ids)].sort()
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

export interface DetectResult {
  reports: RegulationReport[]
  /** Non-fatal findings (ignored older regulations, ruleset entries not understood, sanity checks) */
  warnings: string[]
}

/** Sanity bound on addSpecies + addItems of one regulation; above it a warning is emitted. */
export const MAX_PLAUSIBLE_ADDS = 100

const order = (a: FoundRegulation, b: FoundRegulation) =>
  a.year - b.year || a.id.localeCompare(b.id)

export function detect(opts: {
  found: FoundRegulation[]
  /** config.ts champions regulations, newest first */
  current: CurrentReg[]
  manual: Record<string, { learnsets?: LearnsetDelta } | undefined>
  classify: Classify
  sha: string
}): DetectResult {
  const known = new Set(opts.current.map((r) => r.id))
  const foundById = new Map<string, FoundRegulation>()
  for (const f of opts.found) {
    if (foundById.has(f.id)) throw new Error(`two formats map to regulation id ${f.id}`)
    foundById.set(f.id, f)
  }
  const unknown = [...opts.found].sort(order).filter((f) => !known.has(f.id))
  const out: RegulationReport[] = []
  const warnings: string[] = []
  let base = opts.current[0]
  if (!base && unknown.length) throw new Error('config.ts lists no champions regulation (no base)')
  // Only regulations that sort AFTER the current newest (year, then id) are new; any other
  // regulation missing from config.ts is reported but never applied.
  const newest = base && foundById.get(base.id)
  if (base && unknown.length && !newest)
    throw new Error(`base regulation ${base.id} (${base.format}) not found in formats.ts`)
  const fresh = newest ? unknown.filter((f) => order(f, newest) > 0) : []
  for (const f of unknown)
    if (!fresh.includes(f))
      warnings.push(
        `ignored ${f.id} (${f.format}): not in config.ts but does not sort after the current newest regulation ${base!.id}`,
      )
  let baseLearnsets: LearnsetDelta | undefined = base ? opts.manual[base.id]?.learnsets : undefined
  for (const f of fresh) {
    if (!base) break
    const baseFound = foundById.get(base.id)
    if (!baseFound)
      throw new Error(`base regulation ${base.id} (${base.format}) not found in formats.ts`)
    const baseBans = new Map(baseFound.banlist.map((n) => [toID(n), n]))
    const newBans = new Map(f.banlist.map((n) => [toID(n), n]))
    const lifted = [...baseBans.keys()].filter((id) => !newBans.has(id))
    const added = [...newBans.keys()].filter((id) => !baseBans.has(id))
    const sp = { add: [] as string[], remove: [] as string[] }
    const it = { add: [] as string[], remove: [] as string[] }
    const unresolved: string[] = []
    const sort = (ids: string[], k: 'add' | 'remove') => {
      for (const id of ids) {
        const kind = opts.classify(id)
        if (kind === 'species') sp[k].push(id)
        else if (kind === 'item') it[k].push(id)
        else unresolved.push(`${(k === 'add' ? baseBans : newBans).get(id)} (${id})`)
      }
    }
    sort(lifted, 'add')
    sort(added, 'remove')
    const learnsets =
      baseLearnsets && (baseLearnsets.add || baseLearnsets.remove)
        ? clone(baseLearnsets)
        : undefined
    const nS = sp.add.length
    const nI = it.add.length
    const manual: ManualEntry = {
      base: base.id,
      verified: false,
      source: `smogon/pokemon-showdown ${opts.sha} config/formats.ts (auto-detected)`,
      note: `Auto-generated: ${f.format} vs ${baseFound.format} in Showdown formats.ts lifts ${nS} species and ${nI} item bans${sp.remove.length + it.remove.length ? ` and adds ${sp.remove.length} species and ${it.remove.length} item bans` : ''}. Not checked against an official source. Learnset changes of ${base.id} are restated (learnsets are not inherited via base).`,
      addSpecies: sorted(sp.add),
      addItems: sorted(it.add),
    }
    if (sp.remove.length) manual.removeSpecies = sorted(sp.remove)
    if (it.remove.length) manual.removeItems = sorted(it.remove)
    if (learnsets) manual.learnsets = learnsets
    if (manual.addSpecies.length + manual.addItems.length > MAX_PLAUSIBLE_ADDS)
      warnings.push(
        `${f.id}: implausibly many lifted bans (${manual.addSpecies.length} species + ${manual.addItems.length} items > ${MAX_PLAUSIBLE_ADDS}); check the formats.ts parse`,
      )
    warnings.push(...f.warnings)
    out.push({
      id: f.id,
      label: f.label,
      format: f.format,
      base: base.id,
      baseFormat: baseFound.format,
      addSpecies: manual.addSpecies,
      addItems: manual.addItems,
      removeSpecies: manual.removeSpecies ?? [],
      removeItems: manual.removeItems ?? [],
      unresolved: sorted(unresolved),
      learnsetsRestated: learnsets ?? null,
      manual,
    })
    base = { id: f.id, format: f.format }
    baseLearnsets = learnsets
  }
  return { reports: out, warnings }
}
