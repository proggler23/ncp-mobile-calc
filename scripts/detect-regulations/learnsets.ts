/**
 * Champions learnsets of the newest regulation, taken from Showdown master.
 *
 * Our Champions dex (learnsets.json) comes from the pinned pokemon-showdown npm package, which
 * lags behind the game (it knows Reg M-B). Newer regulations change movepools (new species,
 * signature moves, balance updates). Showdown master's `data/mods/champions/learnsets.ts` always
 * describes the CURRENT regulation, so its difference to the dex learnsets is exactly the
 * `learnsets` delta of the newest regulation in regulations/manual.json.
 *
 * Pure module (parsing and diffing); network and file edits live in learnsets-cli.ts.
 */
import type { LearnsetDelta } from '../../src/data/types'

const ID = /^[a-z0-9]+$/

export interface ShowdownLearnsets {
  /** species id -> move ids (species with an empty entry `{}` use their base species) */
  learnsets: Record<string, string[]>
  /** species whose entry says `inherit: true` (moves are merged with the parent mod: add only) */
  inherit: string[]
}

/**
 * Line-based strict parser of `data/mods/champions/learnsets.ts` (text only, never evaluated).
 * Throws on any line it does not understand, so a format change cannot silently drop data.
 */
export function parseShowdownLearnsets(text: string): ShowdownLearnsets {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const fail = (i: number, why: string): never => {
    throw new Error(`learnsets.ts line ${i + 1}: ${why}: ${JSON.stringify(lines[i]?.slice(0, 80))}`)
  }
  const start = lines.findIndex((l) => /^export const Learnsets\b.*= \{$/.test(l))
  if (start < 0) fail(0, 'no "export const Learnsets = {" header')
  const learnsets: Record<string, string[]> = {}
  const inherit: string[] = []
  let species: string | undefined
  let inLearnset = false
  let closed = false
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i]!
    if (closed) {
      if (l.trim() !== '') fail(i, 'content after the closing "};"')
      continue
    }
    if (l.trim() === '' || /^\s*\/\//.test(l)) continue
    let m: RegExpExecArray | null
    if (!species) {
      if (l === '};') closed = true
      else if ((m = /^\t([a-z0-9]+): \{\},?$/.exec(l))) learnsets[m[1]!] ??= []
      else if ((m = /^\t([a-z0-9]+): \{$/.exec(l))) species = m[1]!
      else fail(i, 'expected a species entry')
    } else if (!inLearnset) {
      if (/^\t\},?$/.test(l)) species = undefined
      else if (l === '\t\tlearnset: {') {
        inLearnset = true
        learnsets[species] = []
      } else if (l === '\t\tinherit: true,') inherit.push(species)
      else if (/^\t\t[a-zA-Z]+: /.test(l)) fail(i, `unknown species field in ${species}`)
      else fail(i, `unexpected line in ${species}`)
    } else {
      if (/^\t\t\},?$/.test(l)) inLearnset = false
      else if ((m = /^\t\t\t([a-z0-9]+): \[[^\]]*\],?$/.exec(l))) learnsets[species]!.push(m[1]!)
      else fail(i, `unexpected learnset line in ${species}`)
    }
  }
  if (!closed) fail(lines.length - 1, 'missing closing "};"')
  const n = Object.values(learnsets).filter((l) => l.length).length
  if (n < 100)
    throw new Error(`learnsets.ts: only ${n} species with moves, refusing (format change?)`)
  for (const [sp, l] of Object.entries(learnsets)) learnsets[sp] = [...new Set(l)].sort()
  return { learnsets, inherit }
}

export interface DexForDelta {
  /** our dex learnsets (src/data/generated/champions/learnsets.json) */
  learnsets: Record<string, string[]>
  /** species id -> base species id (formes), from dex.json */
  base: Record<string, string>
}

const own = <T>(o: Record<string, T>, k: string): T | undefined =>
  Object.hasOwn(o, k) ? o[k] : undefined

/** Learnset of a species with the base-species fallback the app uses (src/bridge/catalog.ts). */
function withBase(l: Record<string, string[]>, base: Record<string, string>, sp: string) {
  const mine = own(l, sp)
  if (mine?.length) return mine
  const b = own(base, sp)
  return b ? own(l, b) : mine
}

export interface DeltaResult {
  delta: LearnsetDelta
  /** species of the regulation that Showdown has no learnset for (left unchanged) */
  missing: string[]
}

/**
 * Learnset changes that turn the dex learnsets into Showdown's, for the species legal in the
 * regulation. Only moves the engine can calculate (`knownMoves`) are added, only moves Showdown no
 * longer lists are removed; species marked `inherit` only get additions.
 */
export function computeDelta(
  dex: DexForDelta,
  showdown: ShowdownLearnsets,
  species: readonly string[],
  knownMoves: ReadonlySet<string>,
): DeltaResult {
  const add: Record<string, string[]> = {}
  const remove: Record<string, string[]> = {}
  const missing: string[] = []
  const inherit = new Set(showdown.inherit)
  for (const sp of [...species].sort()) {
    const target = withBase(showdown.learnsets, dex.base, sp)
    if (!target?.length) {
      missing.push(sp)
      continue
    }
    const have = new Set(withBase(dex.learnsets, dex.base, sp) ?? [])
    const listed = new Set(target.filter((m) => ID.test(m)))
    // add only what the engine can calculate; remove only what Showdown no longer lists
    const a = [...listed].filter((m) => knownMoves.has(m) && !have.has(m)).sort()
    const r = inherit.has(sp) ? [] : [...have].filter((m) => !listed.has(m)).sort()
    if (a.length) add[sp] = a
    if (r.length) remove[sp] = r
  }
  return { delta: { add, remove }, missing }
}

/** Canonical form (sorted keys and lists, empty lists dropped) for comparisons and writing. */
export function normalizeDelta(d: LearnsetDelta | undefined): LearnsetDelta {
  const norm = (o: Record<string, string[]> | undefined) =>
    Object.fromEntries(
      Object.entries(o ?? {})
        .filter(([, l]) => l.length)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, l]) => [k, [...new Set(l)].sort()]),
    )
  return { add: norm(d?.add), remove: norm(d?.remove) }
}

export interface DeltaDiff {
  /** "+species:move" (to add) / "-species:move" (to remove) changes vs the current delta */
  changes: string[]
}

/** Effective learnset differences between two deltas (what applying `next` would change). */
export function diffDeltas(
  dex: DexForDelta,
  current: LearnsetDelta | undefined,
  next: LearnsetDelta,
): DeltaDiff {
  const apply = (d: LearnsetDelta | undefined, sp: string) => {
    const s = new Set(withBase(dex.learnsets, dex.base, sp) ?? [])
    const pick = (o: Record<string, string[]> | undefined) =>
      own(o ?? {}, sp) ?? (own(dex.base, sp) ? own(o ?? {}, dex.base[sp]!) : undefined) ?? []
    for (const m of pick(d?.add)) s.add(m)
    for (const m of pick(d?.remove)) s.delete(m)
    return s
  }
  const species = new Set(
    [current, next].flatMap((d) => [...Object.keys(d?.add ?? {}), ...Object.keys(d?.remove ?? {})]),
  )
  const changes: string[] = []
  for (const sp of [...species].sort()) {
    const a = apply(current, sp)
    const b = apply(next, sp)
    for (const m of [...b].filter((x) => !a.has(x)).sort()) changes.push(`+${sp}:${m}`)
    for (const m of [...a].filter((x) => !b.has(x)).sort()) changes.push(`-${sp}:${m}`)
  }
  return { changes }
}
