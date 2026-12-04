import type { GenConfig, RegConfig, VgcFormat } from './config'
import { listStatsMonths } from './sets'
import type { PopularFile, SetsFile } from '../../src/data/types'
import { toID } from '../shared/id'

export type UsageSource = 'config' | 'auto'
export interface EffectiveUsage {
  usage: VgcFormat
  source: UsageSource
}

/** Smogon stats format id of a Showdown format name ("[Gen 9 Champions] VGC 2026 Reg M-D (Bo3)"). */
export function smogonIdFromFormat(format: string): string {
  return toID(format.replace(/\s*\((?:Bo\d+)\)\s*$/i, ''))
}

/** Newest-first unique YYYY-MM months of a stats index listing. */
export function candidateMonths(listing: readonly string[], n = 4): string[] {
  const uniq = [...new Set(listing.filter((m) => /^\d{4}-\d{2}$/.test(m)))]
  return uniq.sort().reverse().slice(0, n)
}

/** Months of the previously committed data per Smogon format id (popular.json entries, sets.json sets). */
export type PreviousMonths = ReadonlyMap<string, readonly string[]>

export function previousMonthsOf(popular?: PopularFile, sets?: SetsFile): PreviousMonths {
  const by = new Map<string, Set<string>>()
  const add = (format: string | undefined, month: string | undefined) => {
    if (!format || !month || format === 'curated') return
    if (!by.has(format)) by.set(format, new Set())
    by.get(format)!.add(month)
  }
  for (const p of Object.values(popular?.regs ?? {})) add(p.format, p.month)
  for (const list of Object.values(sets ?? {})) for (const s of list) add(s.format, s.month)
  return new Map([...by].map(([k, v]) => [k, [...v].sort().reverse()]))
}

/**
 * Usage of a regulation without explicit `usage`: derived from its `format`. Months of the
 * previously committed data (`previous`) stay candidates after they left the discovery window,
 * so data of a finished regulation is neither lost nor silently replaced by older formats.
 */
export function autoUsage(
  reg: RegConfig,
  months: string[],
  previous?: PreviousMonths,
): VgcFormat | undefined {
  if (!reg.format) return undefined
  const id = smogonIdFromFormat(reg.format)
  const window = months.slice(0, 4)
  const extra = (previous?.get(id) ?? []).filter((m) => !window.includes(m))
  return { id, months, ...(extra.length ? { extraMonths: [...new Set(extra)] } : {}) }
}

/** Whether a gen consults Smogon usage at all (explicit `vgc` formats or auto-discovered regulations). */
export const usesUsageStats = (cfg: Pick<GenConfig, 'regulations' | 'vgc'>): boolean =>
  cfg.vgc.length > 0 || (cfg.regulations ?? []).some(isAuto)

/** Regulations whose usage has to be discovered (no explicit `usage`, but a `format`). */
export const isAuto = (reg: RegConfig): boolean => !reg.usage && !!reg.format

let listing: Promise<string[]> | undefined
/** Candidate months from the smogon.com/stats index; fetched at most once per process. Throws when unavailable. */
export function discoverMonths(): Promise<string[]> {
  // a failed lookup is not memoized: the next caller retries
  listing ??= (async () => {
    try {
      const months = candidateMonths(await listStatsMonths())
      if (!months.length) throw new Error('smogon.com/stats index lists no months')
      return months
    } catch (e) {
      listing = undefined
      throw e
    }
  })()
  return listing
}

/** Effective usage of one regulation (explicit wins), or undefined when it has none. */
export async function effectiveUsage(
  reg: RegConfig,
  months: () => Promise<string[]> = discoverMonths,
  previous?: PreviousMonths,
): Promise<EffectiveUsage | undefined> {
  if (reg.usage) return { usage: reg.usage, source: 'config' }
  if (!reg.format) return undefined
  const usage = autoUsage(reg, await months(), previous)
  return usage && { usage, source: 'auto' }
}

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/**
 * buildSets format list: auto-discovered usage (config order) first, then config `vgc`; deduped by id.
 * A discovery failure (`discoveryError` set) cannot resolve months, but the auto format ids follow
 * from the regulations' `format` names: they are still listed (no months), marked `auto` and
 * `unresolved`, so chooseSetsLayers can keep their previously committed sets. Explicit `vgc`
 * formats are unaffected.
 */
export async function effectiveVgc(
  cfg: Pick<GenConfig, 'regulations' | 'vgc'>,
  months: () => Promise<string[]> = discoverMonths,
  previous?: PreviousMonths,
): Promise<{
  formats: VgcFormat[]
  auto: ReadonlySet<string>
  unresolved: ReadonlySet<string>
  discoveryError?: string
}> {
  const out: VgcFormat[] = []
  const seen = new Set<string>()
  const auto = new Set<string>()
  const unresolved = new Set<string>()
  const add = (f: VgcFormat) => {
    if (!seen.has(f.id)) {
      seen.add(f.id)
      out.push(f)
    }
  }
  let discoveryError: string | undefined
  for (const reg of cfg.regulations ?? []) {
    if (!isAuto(reg)) continue
    if (!discoveryError) {
      try {
        const u = await effectiveUsage(reg, months, previous)
        if (u) {
          if (!seen.has(u.usage.id)) auto.add(u.usage.id)
          add(u.usage)
        }
        continue
      } catch (e) {
        discoveryError = errorMessage(e)
        console.warn(
          `  usage discovery unavailable: ${discoveryError}; previous sets of auto formats are kept`,
        )
      }
    }
    const id = smogonIdFromFormat(reg.format!)
    if (!seen.has(id)) {
      auto.add(id)
      unresolved.add(id)
      add({ id, months: [] })
    }
  }
  cfg.vgc.forEach(add)
  return { formats: out, auto, unresolved, ...(discoveryError ? { discoveryError } : {}) }
}
