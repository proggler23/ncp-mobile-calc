/** Picker / display helpers on top of the bridge maps and Showdown data. */
import type { Lang, SpeciesRecord } from '../data/types'
import { normalizeSearch } from '../data'
import { entityNames, getBridge, isNatDexOnly, isNcpOnly, isPrimary, type Bridge } from './maps'
import type { DataGenId, EntityKind } from './types'
import { hiddenPowerTypeOfMove } from './hidden-power'
import { legalityProblems, legalPool, type LegalityProblems } from './regulations'
import { own } from '../own'

/** Display name of an entity; falls back to the NCP English name (and English for `de`). */
export function displayName(gen: DataGenId, kind: EntityKind, id: string, lang: Lang): string {
  const names = entityNames(getBridge(gen), kind, id)
  if (!names) return id
  return lang === 'de' ? (names.de ?? names.en) : names.en
}

export function speciesDisplayName(gen: DataGenId, id: string, lang: Lang): string {
  return displayName(gen, 'species', id, lang)
}

/** Showdown species record (base/forme info) of a species id, if known. */
export function speciesRecord(gen: DataGenId, id: string): SpeciesRecord | undefined {
  return getBridge(gen).records.species.get(id) as SpeciesRecord | undefined
}

export interface EngineSpecies {
  /** Showdown id (for NCP-only species: the normalized NCP name). */
  id: string
  /** The NCP dex key the engine uses. */
  ncpName: string
  en: string
  /** Equals `en` when no German name is known (`deMissing`). */
  de: string
  deMissing: boolean
  /** Normalized names (en, de, NCP) for search. */
  search: string[]
  natDexOnly: boolean
  /** No Showdown record matched: only NCP knows this entity. */
  ncpOnly: boolean
  num: number | undefined
}

/**
 * Species the engine knows (one row per NCP dex entry; Showdown-only cosmetic aliases and
 * Gigantamax ids are not listed but still resolve in `toEngineInput`). Sorted by dex number.
 */
export function engineSpeciesList(
  gen: DataGenId,
  opts: { includeNatDexOnly?: boolean; regulation?: string } = {},
): EngineSpecies[] {
  const b = getBridge(gen)
  const legal = opts.regulation ? legalPool(gen, opts.regulation) : undefined
  const nums = new Map(b.data.species.map((r) => [r.id, r.num]))
  const out: EngineSpecies[] = []
  for (const e of b.map.species) {
    if (!isPrimary(e)) continue
    if (opts.includeNatDexOnly === false && isNatDexOnly(e)) continue
    if (legal && !legal.species.has(e[0])) continue
    const names = entityNames(b, 'species', e[0]) ?? { en: e[1], de: undefined }
    const de = names.de ?? names.en
    out.push({
      id: e[0],
      ncpName: e[1],
      en: names.en,
      de,
      deMissing: names.de === undefined,
      search: [...new Set([normalizeSearch(names.en), normalizeSearch(de), normalizeSearch(e[1])])],
      natDexOnly: isNatDexOnly(e),
      ncpOnly: isNcpOnly(e),
      num: nums.get(e[0]),
    })
  }
  return out.sort((x, y) => (x.num ?? 99999) - (y.num ?? 99999) || x.en.localeCompare(y.en))
}

export interface MovePool {
  moveIds: string[]
  /**
   * False when the learnset cannot be trusted: Z-A (learnsets are inherited from SV), or the
   * species has no learnset in this generation's data (e.g. National Dex-only species). Then
   * `moveIds` lists learnset hits first and every other engine move after them.
   */
  learnsetReliable: boolean
}

const NOT_SKETCHABLE = new Set(['struggle', 'chatter'])
const sketchCache = new Map<DataGenId, string[]>()
/** Every move in some learnset of the generation, except those Sketch cannot copy. */
function sketchable(gen: DataGenId): string[] {
  let out = sketchCache.get(gen)
  if (!out) {
    const all = new Set(Object.values(getBridge(gen).data.learnsets).flat())
    out = [...all].filter((id) => !NOT_SKETCHABLE.has(id)).sort()
    sketchCache.set(gen, out)
  }
  return out
}

function engineMoveIds(b: Bridge, natDex: boolean): string[] {
  return b.map.moves.filter((e) => isPrimary(e) && (natDex || !isNatDexOnly(e))).map((e) => e[0])
}

/**
 * Moves a species can use in this generation: its learnset intersected with the moves the engine
 * knows (typed Hidden Power ids are added when the species learns Hidden Power). `natDex` defaults
 * to whether the species itself is National Dex-only. With a `regulation`, the learnset gets the
 * regulation's changes applied and is intersected with the regulation's moves.
 */
export function movesForSpecies(
  gen: DataGenId,
  speciesId: string,
  opts: { natDex?: boolean; regulation?: string } = {},
): MovePool {
  const b = getBridge(gen)
  const entry = b.kinds.species.byId.get(speciesId)
  const natDex = opts.natDex ?? (entry !== undefined && isNatDexOnly(entry))
  const reg = opts.regulation ? legalPool(gen, opts.regulation) : undefined
  const known = engineMoveIds(b, natDex).filter((id) => !reg?.moves || reg.moves.has(id))
  const knownSet = new Set(known)

  const rec = b.data.species.find((r) => r.id === speciesId)
  let learnset =
    own(b.data.learnsets, speciesId) ?? (rec?.base ? own(b.data.learnsets, rec.base) : undefined)
  // Smeargle: Sketch copies any move that some species of the generation can use (NCP's sets use
  // e.g. Follow Me, Decorate); the moves Sketch cannot copy stay out. Before the regulation's
  // learnset changes, so their removals still apply.
  if (learnset?.includes('sketch')) learnset = [...new Set([...learnset, ...sketchable(gen)])]
  const delta = reg?.record.learnsets
  if (delta) {
    const pick = (d: Record<string, string[]> | undefined) =>
      own(d ?? {}, speciesId) ?? (rec?.base ? own(d ?? {}, rec.base) : undefined)
    const added = pick(delta.add)
    // A regulation can give a species without a dex learnset (newer than the pinned Showdown
    // package) its whole movepool through `add`.
    if (learnset || added) {
      const remove = new Set(pick(delta.remove))
      learnset = [...new Set([...(learnset ?? []), ...(added ?? [])])].filter(
        (id) => !remove.has(id),
      )
    }
  }
  const hits: string[] = []
  if (learnset) {
    for (const id of learnset) if (knownSet.has(id)) hits.push(id)
    if (learnset.includes('hiddenpower')) {
      for (const e of b.map.moves) {
        if (hiddenPowerTypeOfMove(e[1]) && knownSet.has(e[0])) hits.push(e[0])
      }
    }
  }
  const reliable = gen !== 'za' && learnset !== undefined
  if (reliable) return { moveIds: hits, learnsetReliable: true }
  const rest = known.filter((id) => !hits.includes(id))
  return { moveIds: [...hits, ...rest], learnsetReliable: false }
}

/** Is `moveId` usable by `speciesId` in `regulation` (learnset + regulation changes)? */
export function isMoveLegal(
  gen: DataGenId,
  regulation: string,
  speciesId: string,
  moveId: string,
): boolean {
  if (!legalPool(gen, regulation)) return true
  return movesForSpecies(gen, speciesId, { regulation }).moveIds.includes(moveId)
}

/** What of a build is not legal in `regulation` (undefined: all legal or "No filter"). */
export function buildProblems(
  gen: DataGenId,
  regulation: string,
  set: { speciesId: string; itemId?: string; moveIds: readonly string[] },
): LegalityProblems | undefined {
  return legalityProblems(gen, regulation, set, (sp, mv) => isMoveLegal(gen, regulation, sp, mv))
}
