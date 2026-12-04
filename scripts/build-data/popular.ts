/**
 * "Popular" lists (top moves / items / abilities / natures per species and regulation) from the
 * Smogon chaos usage stats. Pure over an already downloaded chaos file (unit tested); the download
 * and the choice of month / cutoff are shared with the common sets (sets.ts `chooseChaos`).
 */
import type {
  PopularEntry,
  PopularFile,
  PopularRegulation,
  PopularSpecies,
} from '../../src/data/types'
import type { RegConfig } from './config'
import { discoverMonths, effectiveUsage, errorMessage, isAuto } from './usage-discovery'
import type { PreviousMonths, UsageSource } from './usage-discovery'
import { chooseChaos } from './sets'
import type { ChaosSpeciesLike, ChosenFormat } from './sets'
import type { RawGen } from './dex-sources'

export const POPULAR_TOP = 10

const round1 = (n: number) => Math.round(n * 10) / 10
const sum = (m: Record<string, number> | undefined) =>
  Object.values(m ?? {}).reduce((a, b) => a + (Number.isFinite(b) && b > 0 ? b : 0), 0)

/** Ids of the Showdown dex are lowercase alphanumerics; Smogon uses display names. */
type Resolve = RawGen['resolve']

/**
 * Highest-weight entries as [id, % of `total`]. Names that do not resolve to an id of the gen's dex
 * (Other, Nothing, empty, unknown) are dropped BEFORE the top-N cut, ids that resolve to the same
 * entity are summed, entries that round to 0 are dropped.
 */
export function topUsage(
  map: Record<string, number> | undefined,
  total: number,
  resolve: (name: string) => string | undefined,
  n = POPULAR_TOP,
): PopularEntry[] {
  if (total <= 0) return []
  const byId = new Map<string, number>()
  for (const [name, w] of Object.entries(map ?? {})) {
    if (!(w > 0)) continue
    const id = resolve(name)
    if (id) byId.set(id, (byId.get(id) ?? 0) + w)
  }
  return [...byId.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, n)
    .map(([id, w]): PopularEntry => [id, round1(Math.min(100, (w / total) * 100))])
    .filter(([, pct]) => pct > 0)
}

/**
 * Nature usage: spread keys look like "Adamant:0/252/0/0/4/252" (EVs, or Stat Points in Champions);
 * only the prefix matters. Natures are the canonical Showdown names ("Adamant").
 */
export function natureUsage(
  spreads: Record<string, number> | undefined,
  isNature: (name: string) => boolean,
  n = POPULAR_TOP,
): PopularEntry[] {
  const total = sum(spreads)
  const by: Record<string, number> = {}
  for (const [key, w] of Object.entries(spreads ?? {})) {
    const name = key.split(':')[0] ?? ''
    if (!(w > 0) || !isNature(name)) continue
    by[name] = (by[name] ?? 0) + w
  }
  return topUsage(by, total, (x) => x, n)
}

const NATURE_NAMES = new Set([
  'Hardy',
  'Lonely',
  'Brave',
  'Adamant',
  'Naughty',
  'Bold',
  'Docile',
  'Relaxed',
  'Impish',
  'Lax',
  'Timid',
  'Hasty',
  'Serious',
  'Jolly',
  'Naive',
  'Modest',
  'Mild',
  'Quiet',
  'Bashful',
  'Rash',
  'Calm',
  'Gentle',
  'Sassy',
  'Careful',
  'Quirky',
])

export function popularForSpecies(sp: ChaosSpeciesLike, resolve: Resolve): PopularSpecies {
  // Every battler has exactly one ability / item / spread, so each of these sums to the species'
  // total weight; moves are counted per battler (usage of the move among users of the species).
  const total = Math.max(sum(sp.Abilities), sum(sp.Items), sum(sp.Spreads))
  return {
    moves: topUsage(sp.Moves, total, resolve.moves),
    items: topUsage(sp.Items, total, resolve.items),
    abilities: topUsage(sp.Abilities, total, resolve.abilities),
    natures: natureUsage(sp.Spreads, (n) => NATURE_NAMES.has(n)),
  }
}

export function buildPopularRegulation(raw: RawGen, chosen: ChosenFormat): PopularRegulation {
  const species: Record<string, PopularSpecies> = {}
  for (const name of Object.keys(chosen.chaos.data).sort()) {
    const sid = raw.resolve.species(name)
    if (!sid || species[sid]) continue
    const p = popularForSpecies(chosen.chaos.data[name]!, raw.resolve)
    if (p.moves.length || p.items.length || p.abilities.length || p.natures.length) species[sid] = p
  }
  return {
    format: chosen.format,
    month: chosen.month,
    cutoff: chosen.cutoff,
    battles: chosen.battles,
    species,
  }
}

export interface PopularBuild {
  file: PopularFile | undefined
  /** regulation ids whose data could not be refreshed (previous snapshot kept) */
  kept: string[]
  /** regulation ids with no data at all (explicit `usage`, or discovery failed) */
  missing: string[]
  /** auto-discovered regulations Smogon has no stats for yet (not an error) */
  pending: string[]
  /** auto regulations with no committed entry whose usage could not be checked (discovery failed) */
  unchecked: string[]
  /** auto regulations without committed entry whose stats download failed (not "no stats yet") */
  failed: { id: string; reason: string }[]
  /** how each regulation's usage was determined */
  usageSource: Record<string, UsageSource>
  /**
   * why auto-discovery was unavailable (auto regulations were kept/unchecked; explicit ones
   * unaffected)
   */
  discoveryError?: string
}

/**
 * Popular data of every regulation with explicit `usage` or an auto-discovered one
 * (usage-discovery.ts). Per regulation: chosen month / cutoff as for the sets (cutoff 1760, then 1630, 1500; newest candidate month with a usable
 * file). When the download fails or nothing usable exists, the regulation's entry of the
 * previously committed file is kept.
 */
export async function buildPopular(
  raw: RawGen,
  regs: readonly RegConfig[],
  previous: PopularFile | undefined,
  choose: (f: NonNullable<RegConfig['usage']>) => Promise<ChosenFormat | null> = chooseChaos,
  months: () => Promise<string[]> = discoverMonths,
  extraMonths?: PreviousMonths,
): Promise<PopularBuild> {
  const out: PopularFile = { source: 'smogon', regs: {} }
  const kept: string[] = []
  const missing: string[] = []
  const pending: string[] = []
  const unchecked: string[] = []
  const failed: { id: string; reason: string }[] = []
  const usageSource: Record<string, UsageSource> = {}
  let discoveryError: string | undefined
  for (const reg of regs) {
    if (!reg.usage && !isAuto(reg)) continue
    const old = previous?.regs[reg.id]
    usageSource[reg.id] = isAuto(reg) ? 'auto' : 'config'
    // months of the committed data stay candidates (an auto regulation outside the discovery window)
    const prevMonths = new Map([...(extraMonths ?? [])])
    if (old) prevMonths.set(old.format, [...(prevMonths.get(old.format) ?? []), old.month])
    let fetchFailed = false
    try {
      let eff
      try {
        eff = await effectiveUsage(reg, months, prevMonths)
      } catch (e) {
        // only auto regulations reach discovery; explicit `usage` never calls it
        discoveryError = errorMessage(e)
        console.warn(
          `  [popular] ${reg.id}: usage discovery unavailable: ${discoveryError}; auto format skipped${old ? '; keeping committed data' : ''}`,
        )
        if (old) {
          out.regs[reg.id] = old
          kept.push(reg.id)
        } else unchecked.push(reg.id)
        continue
      }
      if (!eff) continue
      let chosen: ChosenFormat | null
      try {
        chosen = await choose(eff.usage)
      } catch (e) {
        fetchFailed = true
        throw e
      }
      if (!chosen) {
        if (eff.source === 'auto') {
          // Smogon has no (usable) stats for the derived format yet: not an error
          console.warn(`  [popular] ${reg.id}: no Smogon stats yet for ${eff.usage.id}`)
          if (old) {
            out.regs[reg.id] = old
            kept.push(reg.id)
          } else pending.push(reg.id)
          continue
        }
        throw new Error(`no usable stats for ${eff.usage.id}`)
      }
      const built = buildPopularRegulation(raw, chosen)
      if (!Object.keys(built.species).length) throw new Error('no species with popular data')
      out.regs[reg.id] = built
    } catch (e) {
      console.warn(
        `  [popular] ${reg.id}: ${e instanceof Error ? e.message : String(e)}${old ? '; keeping committed data' : ''}`,
      )
      if (old) {
        out.regs[reg.id] = old
        kept.push(reg.id)
      } else if (isAuto(reg) && fetchFailed) failed.push({ id: reg.id, reason: errorMessage(e) })
      else missing.push(reg.id)
    }
  }
  return {
    file: Object.keys(out.regs).length ? out : undefined,
    kept,
    missing,
    pending,
    unchecked,
    failed,
    usageSource,
    ...(discoveryError ? { discoveryError } : {}),
  }
}
