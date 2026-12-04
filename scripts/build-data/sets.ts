import type { CommonSet, EvSpread, SetsFile } from '../../src/data/types'
import type { VgcFormat } from './config'
import { cachedJson, cachedText } from './fetch'
import type { RawGen } from './dex-sources'

const STATS_BASE = 'https://www.smogon.com/stats'
const CUTOFFS = [1760, 1630, 1500, 0]

export interface ChaosSpeciesLike {
  'Raw count'?: number
  usage?: number
  Abilities?: Record<string, number>
  Items?: Record<string, number>
  Spreads?: Record<string, number>
  Moves?: Record<string, number>
  'Tera Types'?: Record<string, number>
}
export interface Chaos {
  info: { metagame: string; cutoff: number; 'number of battles': number }
  data: Record<string, ChaosSpeciesLike>
}

export interface ChosenFormat {
  format: string
  month: string
  cutoff: number
  battles: number
  url: string
  chaos: Chaos
}

/**
 * Minimum number of battles an AUTO-discovered format needs to supply common sets (its chosen
 * chaos file is skipped for sets below it; species then fall through to the next format). The
 * popular lists are not affected. Explicitly configured formats have no minimum.
 */
export const MIN_AUTO_SETS_BATTLES = 1000

const memo = new Map<string, Promise<ChosenFormat | null>>()
/** Forget memoized chooseChaos results (tests). */
export function resetChooseChaosMemo(): void {
  memo.clear()
}

/**
 * Best (month, cutoff) for a format from its candidate months. Memoized per format and candidate
 * months for the lifetime of the process (sets and popular share the downloads); failures are not.
 */
export function chooseChaos(fmt: VgcFormat): Promise<ChosenFormat | null> {
  const key = `${fmt.id}:${[...fmt.months.slice(0, 4), ...(fmt.extraMonths ?? [])].join(',')}`
  let p = memo.get(key)
  if (!p) {
    p = chooseChaosUncached(fmt)
    memo.set(key, p)
    p.catch(() => memo.delete(key))
  }
  return p
}

async function chooseChaosUncached(fmt: VgcFormat): Promise<ChosenFormat | null> {
  let best: ChosenFormat | null = null
  const months = [...fmt.months.slice(0, 4), ...(fmt.extraMonths ?? [])]
  for (const month of [...new Set(months)]) {
    for (const cutoff of CUTOFFS) {
      const url = `${STATS_BASE}/${month}/chaos/${fmt.id}-${cutoff}.json`
      const chaos = await cachedJson<Chaos>(url, `smogon/${month}/${fmt.id}-${cutoff}.json`)
      if (!chaos) continue
      if (Object.keys(chaos.data).length < 20) continue
      const cand: ChosenFormat = {
        format: fmt.id,
        month,
        cutoff,
        battles: chaos.info['number of battles'] ?? 0,
        url,
        chaos,
      }
      if (!best || cand.battles > best.battles) best = cand
      break // first usable cutoff for this month
    }
    if (best && best.battles >= 5000) break
  }
  return best
}

export interface SetsLayers {
  /** formats in priority order: chosen chaos files, or previous sets kept for an auto format */
  layers: (ChosenFormat | KeptFormat)[]
  /** auto formats skipped for the sets because of too few battles (MIN_AUTO_SETS_BATTLES) */
  thin: { format: string; month: string; battles: number }[]
  /** auto formats without (enough) data this run (none usable / fetch error / thin / discovery failed) whose previous sets are kept */
  keptIds: string[]
}

/**
 * Chaos file of every format for the common sets. Explicit formats: a fetch error propagates (the
 * caller keeps the whole committed gen). Auto formats: an error only affects that format; a chosen
 * file below MIN_AUTO_SETS_BATTLES is skipped; a format without data keeps the sets of `previous`
 * (generated sets of the last build) that came from it; so does a thin one. `unresolved` auto
 * formats (discovery failed, no months known) are not fetched, only kept when previous sets exist.
 */
export async function chooseSetsLayers(
  genId: string,
  formats: readonly VgcFormat[],
  auto: ReadonlySet<string>,
  previous: SetsFile,
  choose: (f: VgcFormat) => Promise<ChosenFormat | null> = chooseChaos,
  unresolved: ReadonlySet<string> = new Set(),
): Promise<SetsLayers> {
  const out: SetsLayers = { layers: [], thin: [], keptIds: [] }
  const keepPrevious = (id: string): boolean => {
    if (!Object.values(previous).some((l) => l[0]?.format === id)) return false
    out.keptIds.push(id)
    out.layers.push({ kept: true, format: id, sets: previous })
    return true
  }
  for (const f of formats) {
    const isAuto = auto.has(f.id)
    if (isAuto && unresolved.has(f.id)) {
      if (keepPrevious(f.id))
        console.warn(`  [${genId}] ${f.id}: usage discovery unavailable; previous sets kept`)
      continue
    }
    let c: ChosenFormat | null = null
    let failure: string | undefined
    try {
      c = await choose(f)
    } catch (e) {
      // one auto format failing (e.g. a transient 5xx) must not discard the whole gen's usage
      if (!isAuto) throw e
      failure = e instanceof Error ? e.message : String(e)
    }
    if (c && isAuto && c.battles < MIN_AUTO_SETS_BATTLES) {
      const kept = keepPrevious(f.id)
      console.warn(
        `  [${genId}] ${f.id} ${c.month}: ${c.battles} battles < ${MIN_AUTO_SETS_BATTLES}; ${kept ? 'previous sets kept' : 'not used for sets'}`,
      )
      out.thin.push({ format: c.format, month: c.month, battles: c.battles })
    } else if (c) out.layers.push(c)
    else {
      console.warn(
        `  [${genId}] ${failure ? `usage fetch failed for ${f.id} (${failure})` : `no usable stats for ${f.id}`}`,
      )
      if (isAuto) keepPrevious(f.id)
    }
  }
  return out
}

function top(map: Record<string, number> | undefined, n: number): [string, number][] {
  return Object.entries(map ?? {})
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n)
}

const STAT_KEYS: (keyof EvSpread)[] = ['hp', 'atk', 'def', 'spa', 'spd', 'spe']

function parseSpread(key: string): { nature: string; evs: EvSpread } | null {
  const [nature, evStr] = key.split(':')
  if (!nature || !evStr) return null
  const parts = evStr.split('/').map(Number)
  if (parts.length !== 6 || parts.some((n) => !Number.isFinite(n))) return null
  const evs = {} as EvSpread
  STAT_KEYS.forEach((k, i) => (evs[k] = parts[i]!))
  return { nature, evs }
}

const round1 = (n: number) => Math.round(n * 10) / 10

/** A format whose data could not be refreshed: its sets of the previous build are kept as they are. */
export interface KeptFormat {
  kept: true
  format: string
  sets: SetsFile
}

export function buildSets(raw: RawGen, formats: (ChosenFormat | KeptFormat)[]): SetsFile {
  const out: SetsFile = {}
  for (const f of formats) {
    if ('kept' in f) {
      for (const [sid, list] of Object.entries(f.sets))
        if (!out[sid] && list[0]?.format === f.format) out[sid] = list
      continue
    }
    for (const [name, sp] of Object.entries(f.chaos.data)) {
      const sid = raw.resolve.species(name)
      if (!sid || out[sid]) continue // earlier (higher priority) format wins per species
      const spreads = top(sp.Spreads, 40)
      if (!spreads.length) continue
      const spreadTotal = Object.values(sp.Spreads ?? {}).reduce((a, b) => a + b, 0)
      if (spreadTotal <= 0) continue
      // distinct top-3 spreads (skip unparsable / "Other")
      const picked: { nature: string; evs: EvSpread; w: number }[] = []
      for (const [key, w] of spreads) {
        const p = parseSpread(key)
        if (p && picked.length < 3) picked.push({ ...p, w })
      }
      const items = top(sp.Items, 10).filter(([n]) => raw.resolve.items(n))
      const abilities = top(sp.Abilities, 5).filter(([n]) => raw.resolve.abilities(n))
      const abilTotal = Object.values(sp.Abilities ?? {}).reduce((a, b) => a + b, 0)
      const itemTotal = Object.values(sp.Items ?? {}).reduce((a, b) => a + b, 0)
      const moves = top(sp.Moves, 12)
        .map(([n]) => raw.resolve.moves(n))
        .filter((m): m is string => !!m)
        .slice(0, 4)
      const tera = top(sp['Tera Types'], 1)[0]
      if (!moves.length || !items.length || !abilities.length) continue
      const sets: CommonSet[] = picked.map((p, i) => {
        // i-th most used item/ability when it holds >= 10% share, else the most used one.
        const itemPick = items[i] && items[i][1] / itemTotal >= 0.1 ? items[i] : items[0]!
        const abilPick =
          abilities[i] && abilities[i][1] / abilTotal >= 0.1 ? abilities[i] : abilities[0]!
        const set: CommonSet = {
          ability: raw.resolve.abilities(abilPick![0])!,
          item: raw.resolve.items(itemPick[0])!,
          nature: p.nature,
          evs: p.evs,
          moves,
          usagePct: round1((p.w / spreadTotal) * 100),
          source: 'smogon.com/stats chaos',
          format: f.format,
          month: f.month,
        }
        if (typeof sp.usage === 'number') set.speciesUsagePct = round1(sp.usage * 100)
        if (tera?.[0] && tera[0] !== 'nothing')
          set.teraType = tera[0][0]!.toUpperCase() + tera[0].slice(1)
        return set
      })
      if (sets.length) out[sid] = sets
    }
  }
  return out
}

export async function listStatsMonths(): Promise<string[]> {
  const html = await cachedText(`${STATS_BASE}/`, 'smogon/index.html', 12 * 3600_000)
  const months = [...(html ?? '').matchAll(/href="(20\d\d-\d\d)\/"/g)].map((m) => m[1]!)
  return [...new Set(months)].sort().reverse()
}
