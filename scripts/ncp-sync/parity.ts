/**
 * Upstream parity: compares what our app shows and offers with the original NCP calculator.
 *
 * - values: types, base stats and NCP's default ability of every species, type / category / base power of every move
 *   that the bridge maps to an NCP entry (our dex is built from Showdown, NCP has its own data;
 *   the damage engine always uses NCP's, so a difference means our UI disagrees with the result,
 *   or a bridge mapping points to the wrong NCP entry);
 * - sets: every move of NCP's curated sets (setdex_ncp-g*.js) must be selectable for that species
 *   in our app (NCP itself offers every move to every species, so its sets are the only upstream
 *   statement about movepools).
 *
 * Known, explained differences live in parity-accepted.json (key -> values + reason). A new or
 * changed difference is an anomaly; an accepted entry that no longer occurs is reported as stale.
 */
import vm from 'node:vm'
import {
  FLAG_FOREIGN,
  FLAG_NATDEX_ONLY,
  FLAG_NCP_ONLY,
  FLAG_ALIAS,
  FLAG_GMAX,
  type BridgeMapFile,
} from '../../src/bridge/types'
import type { DexFile } from '../../src/data/types'
import type { GenData } from '../../src/engine/sandbox/loader'

/** One difference: `gen:kind:id:field` -> what NCP and we have. */
export interface Diff {
  key: string
  ncp: string
  ours: string
}
export interface Accepted {
  ncp: string
  ours: string
  reason: string
}
export type AcceptedFile = Record<string, Accepted>

const skip = (flags: number) => (flags & (FLAG_FOREIGN | FLAG_NCP_ONLY)) !== 0

/** Values of all mapped species and moves of one generation. */
export function valueDiffs(
  gen: string,
  engineGen: number,
  bridge: BridgeMapFile,
  dex: DexFile,
  ncp: GenData,
  ncpNatDex?: GenData,
): Diff[] {
  const out: Diff[] = []
  const table = (flags: number) => (flags & FLAG_NATDEX_ONLY && ncpNatDex ? ncpNatDex : ncp)
  const species = new Map(dex.species.map((s) => [s.id, s]))
  // NCP ability name -> our ids (As One has one per rider; engines without abilities: empty)
  const abilityIds = new Map<string, Set<string>>()
  for (const [aid, name, f] of bridge.abilities)
    if (!skip(f)) (abilityIds.get(name) ?? abilityIds.set(name, new Set()).get(name)!).add(aid)
  for (const [id, name, flags] of bridge.species) {
    const o = species.get(id)
    const n = table(flags).pokedex[name]
    if (skip(flags) || !o || !n) continue
    const types = [n.t1, n.t2].filter(Boolean).join('/')
    // folded formes (Arceus-Fire, ...): the adapter passes our types to the engine
    if (!(flags & FLAG_ALIAS) && types !== o.types.join('/'))
      out.push({
        key: `${gen}:species:${id}:types`,
        ncp: `${name}: ${types}`,
        ours: o.types.join('/'),
      })
    const b = n.bs
    // Gen 1 has one Special stat (`sl`)
    const g1 = engineGen === 1
    const ncpStats = [b.hp, b.at, b.df, g1 ? b.sl : b.sa, g1 ? b.sl : b.sd, b.sp] as number[]
    // Gen 1: one Special stat (our dex mirrors it into SpA and SpD)
    const pick = (bs: number[]) => (engineGen === 1 ? [...bs.slice(0, 4), bs[5]] : bs).join('/')
    if (pick(ncpStats) !== pick(o.bs))
      out.push({
        key: `${gen}:species:${id}:stats`,
        ncp: `${name}: ${pick(ncpStats)}`,
        ours: pick(o.bs),
      })
    // NCP's default ability must be one we offer (folded formes take NCP's entry of the base)
    const ab = n.ab && abilityIds.size && !(flags & FLAG_ALIAS) ? n.ab : undefined
    const mine = ab ? [...o.abilities, o.hiddenAbility ?? ''].filter(Boolean) : []
    if (ab && !mine.some((a) => abilityIds.get(ab)?.has(a)))
      out.push({
        key: `${gen}:species:${id}:ability`,
        ncp: `${name}: ${ab}`,
        ours: mine.join('/'),
      })
  }
  const moves = new Map(dex.moves.map((m) => [m.id, m]))
  for (const [id, name, flags] of bridge.moves) {
    const o = moves.get(id)
    const n = table(flags).moves[name]
    // generic Hidden Power: NCP keeps it typeless, the typed variants are separate entries
    if (skip(flags) || !o || !n || id === 'hiddenpower') continue
    if (n.type !== o.type)
      out.push({ key: `${gen}:move:${id}:type`, ncp: `${name}: ${n.type}`, ours: o.type })
    // Z / Max moves: NCP takes the category from the base move; before gen 4 the type decides
    if (engineGen >= 4 && n.category && n.category !== o.category)
      out.push({
        key: `${gen}:move:${id}:category`,
        ncp: `${name}: ${n.category}`,
        ours: o.category,
      })
    // NCP 0 / 1: variable or fixed damage (Low Kick, Seismic Toss) or Z / Max moves whose power
    // comes from the base move. Ours 0 / 1 with a real NCP power is reported (accept variable
    // moves like Return explicitly)
    const bp = n.bp ?? 0
    if (bp > 1 && bp !== o.bp)
      out.push({ key: `${gen}:move:${id}:bp`, ncp: `${name}: ${bp}`, ours: String(o.bp) })
  }
  return out
}

interface NcpSet {
  moves?: string[]
}

/** NCP's curated sets: `SETDEX_<NAME>` = species -> set name -> set. */
export function parseSetdex(
  text: string,
  variable: string,
): Record<string, Record<string, NcpSet>> {
  const ctx: { out?: unknown } = {}
  vm.createContext(ctx)
  vm.runInContext(`${text}\n;out = ${variable};`, ctx, { timeout: 5000 })
  if (!ctx.out || typeof ctx.out !== 'object') throw new Error(`${variable} not found`)
  return ctx.out as Record<string, Record<string, NcpSet>>
}

/** NCP name -> our id (the primary entry, not an alias / G-Max fold). */
function primaryIds(entries: BridgeMapFile['species']): Map<string, string> {
  const out = new Map<string, string>()
  for (const [id, name, flags] of entries)
    if (!skip(flags) && !(flags & (FLAG_ALIAS | FLAG_GMAX)) && !out.has(name)) out.set(name, id)
  return out
}

/**
 * Moves of NCP's sets our app does not offer for the species. `movepool(speciesId)` returns every
 * move id the app offers for it (any regulation).
 */
export function setDiffs(
  gen: string,
  sets: Record<string, Record<string, NcpSet>>,
  bridge: BridgeMapFile,
  movepool: (speciesId: string) => Set<string>,
): Diff[] {
  const species = primaryIds(bridge.species)
  const moves = primaryIds(bridge.moves)
  const missing = new Map<string, Set<string>>()
  const out: Diff[] = []
  for (const [name, byName] of Object.entries(sets)) {
    const id = species.get(name)
    if (!id) {
      out.push({
        key: `${gen}:set:${name}`,
        ncp: `${Object.keys(byName).length} set(s)`,
        ours: 'species not in the app',
      })
      continue
    }
    const pool = movepool(id)
    for (const set of Object.values(byName))
      for (const m of set.moves ?? []) {
        if (!m || m === '(No Move)') continue
        const mid = moves.get(m)
        if (!mid || !pool.has(mid))
          (missing.get(name) ?? missing.set(name, new Set()).get(name)!).add(m)
      }
  }
  for (const [name, ms] of missing)
    out.push({ key: `${gen}:set:${name}`, ncp: [...ms].sort().join(', '), ours: 'not selectable' })
  return out
}

export interface Comparison {
  /** differences that are not accepted, or whose values changed */
  unexplained: (Diff & { accepted?: Accepted })[]
  /** accepted entries that no longer occur */
  stale: string[]
}

export function compareWithAccepted(diffs: Diff[], accepted: AcceptedFile): Comparison {
  const seen = new Set<string>()
  const unexplained: Comparison['unexplained'] = []
  for (const d of diffs) {
    seen.add(d.key)
    const a = accepted[d.key]
    if (!a || a.ncp !== d.ncp || a.ours !== d.ours) unexplained.push(a ? { ...d, accepted: a } : d)
  }
  const stale = Object.keys(accepted).filter((k) => !seen.has(k))
  return { unexplained, stale }
}

export const describe = (d: Comparison['unexplained'][number]) =>
  `${d.key}: NCP ${d.ncp} / ours ${d.ours}${d.accepted ? ` (accepted was NCP ${d.accepted.ncp} / ours ${d.accepted.ours})` : ''}`
