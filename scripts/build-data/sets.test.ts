// @vitest-environment node
// chooseChaos with fetch stubbed. ./fetch is replaced by a cache-less stand-in (no disk cache, no
// 250 ms politeDelay per request; fetch.test.ts covers the real cache). No network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MIN_AUTO_SETS_BATTLES,
  buildSets,
  chooseChaos,
  chooseSetsLayers,
  resetChooseChaosMemo,
} from './sets'
import type { Chaos, ChosenFormat, KeptFormat } from './sets'
import type { RawGen } from './dex-sources'
import type { CommonSet } from '../../src/data/types'

vi.mock('./fetch', () => ({
  cachedText: async (url: string) => {
    const res = await fetch(url)
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`)
    return res.text()
  },
  cachedJson: async (url: string) => {
    const res = await fetch(url)
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`)
    return JSON.parse(await res.text())
  },
}))

const MONTHS = ['1990-01', '1990-02', '1990-03', '1990-04', '1990-05']
const CUTOFFS = [1760, 1630, 1500, 0]
const TAG = 'vt'
let created = 0
const newId = () => `gen9${TAG}x${created++}`
const url = (month: string, id: string, cutoff: number) =>
  `https://www.smogon.com/stats/${month}/chaos/${id}-${cutoff}.json`

type Reply = { status: number; body?: unknown }
let routes: Map<string, Reply>
let fetchMock: ReturnType<typeof vi.fn>

const species = (n: number) =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [`Mon${i}`, { 'Raw count': 1 }]))
const chaos = (battles: number, nSpecies = 25): Chaos => ({
  info: { metagame: 'x', cutoff: 0, 'number of battles': battles },
  data: species(nSpecies),
})
const ok = (body: unknown): Reply => ({ status: 200, body })
const notFound: Reply = { status: 404 }

beforeEach(() => {
  resetChooseChaosMemo()
  routes = new Map()
  fetchMock = vi.fn(async (u: string) => {
    const r = routes.get(u) ?? notFound
    return new Response(r.body === undefined ? '' : JSON.stringify(r.body), { status: r.status })
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const fmt = (months: string[], extraMonths?: string[]) => ({
  id: newId(),
  months,
  ...(extraMonths ? { extraMonths } : {}),
})

const requestedUrls = () => fetchMock.mock.calls.map((c) => c[0] as string)

describe('chooseChaos', () => {
  it('404 at cutoff 1760 falls through to 1630 for the same month', async () => {
    const f = fmt([MONTHS[0]!])
    routes.set(url(MONTHS[0]!, f.id, 1760), notFound)
    routes.set(url(MONTHS[0]!, f.id, 1630), ok(chaos(3000)))
    const r = await chooseChaos(f)
    expect(r).toMatchObject({ format: f.id, month: MONTHS[0], cutoff: 1630, battles: 3000 })
    expect(r!.url).toBe(url(MONTHS[0]!, f.id, 1630))
    expect(requestedUrls()).toEqual([url(MONTHS[0]!, f.id, 1760), url(MONTHS[0]!, f.id, 1630)])
  })

  it('skips a cutoff with fewer than 20 species, accepts exactly 20', async () => {
    const short = fmt([MONTHS[0]!])
    routes.set(url(MONTHS[0]!, short.id, 1760), ok(chaos(9000, 19)))
    routes.set(url(MONTHS[0]!, short.id, 1630), ok(chaos(500, 20)))
    expect(await chooseChaos(short)).toMatchObject({ cutoff: 1630, battles: 500 })

    const exact = fmt([MONTHS[0]!])
    routes.set(url(MONTHS[0]!, exact.id, 1760), ok(chaos(700, 20)))
    expect(await chooseChaos(exact)).toMatchObject({ cutoff: 1760, battles: 700 })
  })

  it('picks the month with the most battles across months (all below 5000)', async () => {
    const f = fmt(MONTHS.slice(0, 3))
    routes.set(url(MONTHS[0]!, f.id, 1760), ok(chaos(3000)))
    routes.set(url(MONTHS[1]!, f.id, 1760), ok(chaos(4500)))
    routes.set(url(MONTHS[2]!, f.id, 1760), ok(chaos(4000)))
    const r = await chooseChaos(f)
    expect(r).toMatchObject({ month: MONTHS[1], battles: 4500, cutoff: 1760 })
    expect(requestedUrls()).toContain(url(MONTHS[2]!, f.id, 1760))
  })

  it('considers only the first four candidate months', async () => {
    const f = fmt(MONTHS) // five candidates
    for (const m of MONTHS) routes.set(url(m, f.id, 1760), ok(chaos(100)))
    routes.set(url(MONTHS[4]!, f.id, 1760), ok(chaos(999999)))
    const r = await chooseChaos(f)
    expect(r!.month).not.toBe(MONTHS[4])
    expect(requestedUrls().some((u) => u.includes(`/${MONTHS[4]}/`))).toBe(false)
  })

  it('early exit: a month with >= 5000 battles stops the search (later months never fetched)', async () => {
    const f = fmt(MONTHS.slice(0, 3))
    routes.set(url(MONTHS[0]!, f.id, 1760), ok(chaos(6000)))
    routes.set(url(MONTHS[1]!, f.id, 1760), ok(chaos(90000)))
    const r = await chooseChaos(f)
    expect(r).toMatchObject({ month: MONTHS[0], battles: 6000 })
    expect(requestedUrls().some((u) => u.includes(`/${MONTHS[1]}/`))).toBe(false)
  })

  it('early exit also at exactly 5000 battles', async () => {
    const f = fmt(MONTHS.slice(0, 2))
    routes.set(url(MONTHS[0]!, f.id, 1760), ok(chaos(5000)))
    routes.set(url(MONTHS[1]!, f.id, 1760), ok(chaos(8000)))
    expect(await chooseChaos(f)).toMatchObject({ month: MONTHS[0], battles: 5000 })
    expect(requestedUrls().some((u) => u.includes(`/${MONTHS[1]}/`))).toBe(false)
  })

  it('within a month only the first usable cutoff is taken (no lower cutoff fetched)', async () => {
    const f = fmt([MONTHS[0]!])
    routes.set(url(MONTHS[0]!, f.id, 1760), ok(chaos(300)))
    routes.set(url(MONTHS[0]!, f.id, 1630), ok(chaos(800)))
    expect(await chooseChaos(f)).toMatchObject({ cutoff: 1760, battles: 300 })
    expect(requestedUrls()).toEqual([url(MONTHS[0]!, f.id, 1760)])
  })

  it('a missing number of battles counts as 0 but the stats are still usable', async () => {
    const f = fmt([MONTHS[0]!])
    const noInfo = { data: species(25), info: {} } as unknown as Chaos
    routes.set(url(MONTHS[0]!, f.id, 1760), ok(noInfo))
    expect(await chooseChaos(f)).toMatchObject({ cutoff: 1760, battles: 0 })
  })

  it('returns null when every month and cutoff is 404', async () => {
    const f = fmt(MONTHS.slice(0, 2))
    expect(await chooseChaos(f)).toBeNull()
    expect(requestedUrls()).toHaveLength(2 * CUTOFFS.length)
  })

  it('returns null when every usable candidate has fewer than 20 species', async () => {
    const f = fmt([MONTHS[0]!])
    for (const c of CUTOFFS) routes.set(url(MONTHS[0]!, f.id, c), ok(chaos(9000, 5)))
    expect(await chooseChaos(f)).toBeNull()
  })

  it('a server error (5xx) throws instead of being treated as missing', async () => {
    const f = fmt([MONTHS[0]!])
    routes.set(url(MONTHS[0]!, f.id, 1760), { status: 503 })
    await expect(chooseChaos(f)).rejects.toThrow('503')
  })
})

describe('chooseChaos candidate months of auto formats', () => {
  it('extraMonths are tried after the first four months (committed month outside the window)', async () => {
    const f = fmt(MONTHS.slice(0, 4), [MONTHS[4]!])
    for (const m of MONTHS.slice(0, 4)) routes.set(url(m, f.id, 1760), notFound)
    routes.set(url(MONTHS[4]!, f.id, 1760), ok(chaos(2500)))
    expect(await chooseChaos(f)).toMatchObject({ month: MONTHS[4], battles: 2500 })
  })

  it('a month listed in both months and extraMonths is requested once', async () => {
    const f = fmt([MONTHS[0]!], [MONTHS[0]!])
    await chooseChaos(f)
    expect(requestedUrls().filter((u) => u.includes(`/${MONTHS[0]}/`))).toHaveLength(CUTOFFS.length)
  })
})

describe('chooseChaos memo', () => {
  it('the same format and months are fetched once; a second call returns the same result', async () => {
    const f = fmt([MONTHS[0]!])
    routes.set(url(MONTHS[0]!, f.id, 1760), ok(chaos(300)))
    const a = await chooseChaos(f)
    const calls = fetchMock.mock.calls.length
    const b = await chooseChaos({ ...f })
    expect(b).toBe(a)
    expect(fetchMock.mock.calls.length).toBe(calls)
  })

  it('different months are different keys', async () => {
    const f = fmt([MONTHS[0]!])
    await chooseChaos(f)
    const calls = fetchMock.mock.calls.length
    await chooseChaos({ id: f.id, months: [MONTHS[1]!] })
    expect(fetchMock.mock.calls.length).toBeGreaterThan(calls)
  })

  it('failures are not memoized', async () => {
    const f = fmt([MONTHS[0]!])
    routes.set(url(MONTHS[0]!, f.id, 1760), { status: 503 })
    await expect(chooseChaos(f)).rejects.toThrow('503')
    routes.set(url(MONTHS[0]!, f.id, 1760), ok(chaos(300)))
    expect(await chooseChaos(f)).toMatchObject({ battles: 300 })
  })

  it('resetChooseChaosMemo forces a fresh fetch', async () => {
    const f = fmt([MONTHS[0]!])
    routes.set(url(MONTHS[0]!, f.id, 1760), ok(chaos(300)))
    await chooseChaos(f)
    routes.set(url(MONTHS[0]!, f.id, 1760), ok(chaos(900)))
    resetChooseChaosMemo()
    expect(await chooseChaos(f)).toMatchObject({ battles: 900 })
  })
})

describe('MIN_AUTO_SETS_BATTLES', () => {
  it('is 1000', () => {
    expect(MIN_AUTO_SETS_BATTLES).toBe(1000)
  })
})

describe('buildSets with kept formats', () => {
  const raw = {
    resolve: {
      species: (n: string) => n.toLowerCase(),
      items: (n: string) => n.toLowerCase(),
      abilities: (n: string) => n.toLowerCase(),
      moves: (n: string) => n.toLowerCase(),
    },
  } as unknown as RawGen
  const sp = {
    Abilities: { a: 10 },
    Items: { i: 10 },
    Moves: { m: 10 },
    Spreads: { 'Adamant:0/0/0/0/0/0': 10 },
  }
  const chosen = (format: string, names: string[]): ChosenFormat => ({
    format,
    month: '2026-11',
    cutoff: 1760,
    battles: 5000,
    url: 'u',
    chaos: {
      info: { metagame: 'x', cutoff: 1760, 'number of battles': 5000 },
      data: Object.fromEntries(names.map((n) => [n, sp])),
    },
  })
  const prevSet = (format: string, month: string) =>
    ({ format, month, nature: 'Old' }) as unknown as CommonSet

  it('kept sets of the format keep their position in the priority order', () => {
    const kept: KeptFormat = {
      kept: true,
      format: 'md',
      sets: { a: [prevSet('md', '2026-03')], b: [prevSet('mc', '2026-02')] },
    }
    const out = buildSets(raw, [kept, chosen('mc', ['a', 'b', 'c'])])
    expect(out.a![0]!.format).toBe('md') // kept md beats the lower-priority mc
    expect(out.a![0]!.month).toBe('2026-03')
    expect(out.b![0]!.format).toBe('mc') // previous set of another format is not kept
    expect(out.c![0]!.format).toBe('mc')
  })

  it('a species already supplied by a higher-priority format is not overridden by kept sets', () => {
    const kept: KeptFormat = { kept: true, format: 'md', sets: { a: [prevSet('md', '2026-03')] } }
    const out = buildSets(raw, [chosen('mx', ['a']), kept])
    expect(out.a![0]!.format).toBe('mx')
  })
})

describe('chooseSetsLayers', () => {
  const chosenOf = (format: string, battles: number): ChosenFormat => ({
    format,
    month: '2026-11',
    cutoff: 1760,
    battles,
    url: 'u',
    chaos: { info: { metagame: 'x', cutoff: 1760, 'number of battles': battles }, data: {} },
  })
  const prevSets = {
    a: [{ format: 'md', month: '2026-03' } as unknown as CommonSet],
  }
  const f = (id: string) => ({ id, months: ['2026-11'] })
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('auto format below the minimum is skipped and recorded, explicit one is not subject to it', async () => {
    const r = await chooseSetsLayers(
      'champions',
      [f('md'), f('mc')],
      new Set(['md']),
      {},
      async (x) => chosenOf(x.id, 999),
    )
    expect(r.thin).toEqual([{ format: 'md', month: '2026-11', battles: 999 }])
    expect(r.layers.map((l) => l.format)).toEqual(['mc'])
    expect(r.keptIds).toEqual([])
  })

  it('exactly the minimum is accepted', async () => {
    const r = await chooseSetsLayers('c', [f('md')], new Set(['md']), {}, async (x) =>
      chosenOf(x.id, MIN_AUTO_SETS_BATTLES),
    )
    expect(r.thin).toEqual([])
    expect(r.layers.map((l) => l.format)).toEqual(['md'])
  })

  it('auto format fetch error: that format is dropped (kept from previous sets), others stay', async () => {
    const r = await chooseSetsLayers(
      'c',
      [f('md'), f('mc')],
      new Set(['md']),
      prevSets,
      async (x) => {
        if (x.id === 'md') throw new Error('GET -> 503')
        return chosenOf(x.id, 5000)
      },
    )
    expect(r.layers.map((l) => ('kept' in l ? `kept:${l.format}` : l.format))).toEqual([
      'kept:md',
      'mc',
    ])
    expect(r.keptIds).toEqual(['md'])
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('503'))
  })

  it('auto format without data and without previous sets: dropped, nothing kept', async () => {
    const r = await chooseSetsLayers('c', [f('md')], new Set(['md']), {}, async () => null)
    expect(r.layers).toEqual([])
    expect(r.keptIds).toEqual([])
  })

  it('discovery error: previous auto sets are kept before the explicit formats', async () => {
    const choose = vi.fn(async (x: { id: string }) => chosenOf(x.id, 5000))
    const r = await chooseSetsLayers(
      'champions',
      [{ id: 'md', months: [] }, f('mc')],
      new Set(['md']),
      prevSets,
      choose,
      new Set(['md']),
    )
    expect(r.layers.map((l) => l.format)).toEqual(['md', 'mc'])
    expect('kept' in r.layers[0]!).toBe(true)
    expect(r.keptIds).toEqual(['md'])
    expect(choose).toHaveBeenCalledTimes(1)
    expect(choose).not.toHaveBeenCalledWith(expect.objectContaining({ id: 'md' }))
  })

  it('discovery error without previous auto sets: only the explicit formats', async () => {
    const r = await chooseSetsLayers(
      'champions',
      [{ id: 'md', months: [] }, f('mc')],
      new Set(['md']),
      {},
      async (x) => chosenOf(x.id, 5000),
      new Set(['md']),
    )
    expect(r.layers.map((l) => l.format)).toEqual(['mc'])
    expect(r.keptIds).toEqual([])
  })

  it('thin auto format with previous sets: kept and recorded as thin', async () => {
    const r = await chooseSetsLayers(
      'c',
      [f('md'), f('mc')],
      new Set(['md']),
      prevSets,
      async (x) => chosenOf(x.id, 10),
    )
    expect(r.layers.map((l) => l.format)).toEqual(['md', 'mc'])
    expect('kept' in r.layers[0]!).toBe(true)
    expect(r.keptIds).toEqual(['md'])
    expect(r.thin).toEqual([{ format: 'md', month: '2026-11', battles: 10 }])
  })

  it('thin auto format without previous sets: skipped and recorded as thin', async () => {
    const r = await chooseSetsLayers('c', [f('md')], new Set(['md']), {}, async (x) =>
      chosenOf(x.id, 10),
    )
    expect(r.layers).toEqual([])
    expect(r.keptIds).toEqual([])
    expect(r.thin).toHaveLength(1)
  })

  it('explicit format fetch error propagates', async () => {
    await expect(
      chooseSetsLayers('c', [f('mc')], new Set(), {}, async () => {
        throw new Error('503')
      }),
    ).rejects.toThrow('503')
  })
})
