// @vitest-environment node
// Offline: fetch is stubbed; the disk cache of fetch.ts is replaced by a cache-less stand-in so the
// stats index is never read from / written to .cache/build-data (fetch.test.ts covers the cache).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GENS } from './config'
import type { RegConfig } from './config'

vi.mock('./fetch', () => ({
  cachedText: async (url: string) => {
    const res = await fetch(url)
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`)
    return res.text()
  },
  cachedJson: async () => {
    throw new Error('cachedJson is not used by usage-discovery tests')
  },
}))

type UD = typeof import('./usage-discovery')

const INDEX_URL = 'https://www.smogon.com/stats/'
// Apache autoindex shape: month dirs (unordered, one duplicate), DLC dirs, non-month entries.
const INDEX_HTML = `<!DOCTYPE HTML>
<html><head><title>Index of /stats</title></head>
<body><h1>Index of /stats</h1>
<pre><img src="/icons/blank.gif" alt="Icon "> <a href="?C=N;O=D">Name</a>  <a href="?C=M;O=A">Last modified</a>
<img src="/icons/back.gif" alt="[PARENTDIR]"> <a href="/">Parent Directory</a>
<img src="/icons/folder.gif" alt="[DIR]"> <a href="2026-10/">2026-10/</a>        2026-10-02 10:00  -
<img src="/icons/folder.gif" alt="[DIR]"> <a href="2023-12-DLC2/">2023-12-DLC2/</a> 2023-12-20 10:00  -
<img src="/icons/folder.gif" alt="[DIR]"> <a href="2026-11/">2026-11/</a>        2026-11-02 10:00  -
<img src="/icons/folder.gif" alt="[DIR]"> <a href="2020-06-DLC1/">2020-06-DLC1/</a> 2020-06-10 10:00  -
<img src="/icons/folder.gif" alt="[DIR]"> <a href="2026-09/">2026-09/</a>        2026-09-02 10:00  -
<img src="/icons/folder.gif" alt="[DIR]"> <a href="lead/">lead/</a>              2026-01-01 10:00  -
<img src="/icons/text.gif" alt="[TXT]"> <a href="README.txt">README.txt</a>      2026-01-01 10:00  1k
<img src="/icons/folder.gif" alt="[DIR]"> <a href="2026-10/">2026-10/</a>        2026-10-02 10:00  -
<img src="/icons/folder.gif" alt="[DIR]"> <a href="2026-08/">2026-08/</a>        2026-08-02 10:00  -
<img src="/icons/folder.gif" alt="[DIR]"> <a href="2025-12/">2025-12/</a>        2025-12-02 10:00  -
<img src="/icons/folder.gif" alt="[DIR]"> <a href="2026-07/">2026-07/</a>        2026-07-02 10:00  -
<img src="/icons/folder.gif" alt="[DIR]"> <a href="2025-01/">2025-01/</a>        2025-01-02 10:00  -
</pre></body></html>`
const LISTED_MONTHS = ['2026-11', '2026-10', '2026-09', '2026-08', '2026-07', '2025-12', '2025-01']

const indexResponse = () => new Response(INDEX_HTML, { status: 200 })

let ud: UD
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(async () => {
  // discoverMonths memoizes the index per process: a fresh module per test
  vi.resetModules()
  ud = await import('./usage-discovery')
  fetchMock = vi.fn(async () => indexResponse())
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const reg = (id: string, format?: string, usage?: RegConfig['usage']): RegConfig => ({
  id,
  label: { en: id, de: id },
  ...(format ? { format } : {}),
  ...(usage ? { usage } : {}),
})

const championsRegs = GENS.find((g) => g.id === 'champions')!.regulations!

describe('smogonIdFromFormat', () => {
  it('derives the stats id from a Champions format name', () => {
    expect(ud.smogonIdFromFormat('[Gen 9 Champions] VGC 2026 Reg M-D')).toBe(
      'gen9championsvgc2026regmd',
    )
  })

  it('strips a trailing (BoN) suffix, case-insensitively', () => {
    expect(ud.smogonIdFromFormat('[Gen 9 Champions] VGC 2026 Reg M-D (Bo3)')).toBe(
      'gen9championsvgc2026regmd',
    )
    expect(ud.smogonIdFromFormat('[Gen 9 Champions] VGC 2026 Reg M-D (bo1)')).toBe(
      'gen9championsvgc2026regmd',
    )
  })

  it('sv regulations keep their explicit usage (never auto), even where the derived id would differ', () => {
    const svRegs = GENS.find((g) => g.id === 'sv')!.regulations!
    for (const r of svRegs) {
      expect(r.usage, r.id).toBeDefined()
      expect(ud.isAuto(r), r.id).toBe(false)
    }
    // Legacy Reg C/D Smogon ids ("regulationc") are not what the format name derives: explicit usage is required.
    const legacy = svRegs.filter((r) => ['regc', 'regd'].includes(r.id))
    expect(legacy).toHaveLength(2)
    for (const r of legacy) expect(ud.smogonIdFromFormat(r.format!), r.id).not.toBe(r.usage!.id)
    expect(ud.smogonIdFromFormat('[Gen 9] VGC 2023 Reg C')).toBe('gen9vgc2023regc')
  })
})

describe('isAuto / autoUsage', () => {
  it('is true only for Reg M-D among all committed regulations', () => {
    const auto = GENS.flatMap((g) =>
      (g.regulations ?? []).filter((r) => ud.isAuto(r)).map((r) => `${g.id}/${r.id}`),
    )
    expect(auto).toEqual(['champions/regmd'])
  })

  it('is false for every committed regulation that has explicit usage', () => {
    for (const g of GENS)
      for (const r of g.regulations ?? [])
        if (r.usage) expect(ud.isAuto(r), `${g.id}/${r.id}`).toBe(false)
  })

  it('is false without format and without usage, true with a format only', () => {
    expect(ud.isAuto(reg('x'))).toBe(false)
    expect(ud.isAuto(reg('x', '[Gen 9] VGC 2026 Reg X'))).toBe(true)
    expect(ud.isAuto(reg('x', '[Gen 9] VGC 2026 Reg X', { id: 'a', months: [] }))).toBe(false)
  })

  it('autoUsage derives id and months of the regulation, undefined without format', () => {
    const md = championsRegs.find((r) => r.id === 'regmd')!
    expect(ud.autoUsage(md, ['2026-11', '2026-10'])).toEqual({
      id: 'gen9championsvgc2026regmd',
      months: ['2026-11', '2026-10'],
    })
    expect(ud.autoUsage(reg('x'), ['2026-11'])).toBeUndefined()
  })

  it('autoUsage adds the months of the previous data that left the window as extraMonths', () => {
    const md = reg('md', '[Gen 9 Champions] VGC 2026 Reg M-D')
    const window = ['2026-11', '2026-10', '2026-09', '2026-08']
    const prev = new Map([['gen9championsvgc2026regmd', ['2026-09', '2026-05', '2026-03']]])
    expect(ud.autoUsage(md, window, prev)).toEqual({
      id: 'gen9championsvgc2026regmd',
      months: window,
      extraMonths: ['2026-05', '2026-03'],
    })
    // previous months inside the window, or of other formats: no extraMonths
    expect(ud.autoUsage(md, window, new Map([['gen9championsvgc2026regmd', ['2026-10']]]))).toEqual(
      {
        id: 'gen9championsvgc2026regmd',
        months: window,
      },
    )
    expect(ud.autoUsage(md, window, new Map([['other', ['2026-01']]]))).not.toHaveProperty(
      'extraMonths',
    )
  })
})

describe('previousMonthsOf', () => {
  const set = (format: string, month: string) =>
    ({ format, month }) as unknown as import('../../src/data/types').CommonSet
  it('collects months per format from popular entries and non-curated sets, newest first', () => {
    const popular = {
      source: 'smogon',
      regs: { md: { format: 'fmt-d', month: '2026-05', cutoff: 1760, battles: 1, species: {} } },
    } as unknown as import('../../src/data/types').PopularFile
    const sets = {
      a: [set('fmt-d', '2026-04'), set('curated', '2026-01')],
      b: [set('fmt-d', '2026-05'), set('fmt-c', '2026-02')],
    }
    const m = ud.previousMonthsOf(popular, sets)
    expect(m.get('fmt-d')).toEqual(['2026-05', '2026-04'])
    expect(m.get('fmt-c')).toEqual(['2026-02'])
    expect(m.has('curated')).toBe(false)
    expect(ud.previousMonthsOf().size).toBe(0)
  })
})

describe('usesUsageStats', () => {
  it('is true with vgc formats or auto regulations, false with neither', () => {
    const auto = [reg('a', '[Gen 9 Champions] VGC 2026 Reg A')]
    expect(ud.usesUsageStats({ regulations: auto, vgc: [] })).toBe(true)
    expect(ud.usesUsageStats({ regulations: [], vgc: [{ id: 'x', months: [] }] })).toBe(true)
    expect(
      ud.usesUsageStats({ regulations: [reg('b', undefined, { id: 'x', months: [] })], vgc: [] }),
    ).toBe(false)
    expect(ud.usesUsageStats({ vgc: [] })).toBe(false)
  })
})

describe('candidateMonths', () => {
  it('returns unique YYYY-MM months newest first, capped at 4 by default', () => {
    const listing = [
      '2026-08',
      '2026-11',
      '2026-10',
      '2026-11',
      '2020-06-DLC1',
      '2023-12-DLC2',
      'lead',
      '2026-09',
      '2025-01',
    ]
    expect(ud.candidateMonths(listing)).toEqual(['2026-11', '2026-10', '2026-09', '2026-08'])
  })

  it('honours an explicit cap and handles empty input', () => {
    expect(ud.candidateMonths(['2026-01', '2026-02', '2026-03'], 2)).toEqual(['2026-03', '2026-02'])
    expect(ud.candidateMonths([])).toEqual([])
    expect(ud.candidateMonths(['2020-06-DLC1', 'README.txt'])).toEqual([])
  })
})

describe('stats index (listStatsMonths / discoverMonths)', () => {
  it('parses the Apache autoindex into deduplicated months, newest first', async () => {
    const { listStatsMonths } = await import('./sets')
    expect(await listStatsMonths()).toEqual(LISTED_MONTHS)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]![0]).toBe(INDEX_URL)
  })

  it('discoverMonths returns the 4 newest months and fetches the index once per process', async () => {
    expect(await ud.discoverMonths()).toEqual(['2026-11', '2026-10', '2026-09', '2026-08'])
    expect(await ud.discoverMonths()).toEqual(['2026-11', '2026-10', '2026-09', '2026-08'])
    // concurrent callers share the same lookup
    await Promise.all([ud.discoverMonths(), ud.discoverMonths()])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('rejects when the index lists no months, and retries on the next call', async () => {
    fetchMock.mockImplementationOnce(async () => new Response('<html></html>', { status: 200 }))
    await expect(ud.discoverMonths()).rejects.toThrow('no months')
    expect(await ud.discoverMonths()).toHaveLength(4)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('rejects on a 404 index (no months) and on a 5xx index', async () => {
    fetchMock.mockImplementationOnce(async () => new Response('', { status: 404 }))
    await expect(ud.discoverMonths()).rejects.toThrow('no months')
    fetchMock.mockImplementationOnce(async () => new Response('', { status: 503 }))
    await expect(ud.discoverMonths()).rejects.toThrow('503')
  })

  it('rejects on a network error and retries after it was reported', async () => {
    fetchMock.mockImplementationOnce(async () => {
      throw new TypeError('fetch failed')
    })
    await expect(ud.discoverMonths()).rejects.toThrow('fetch failed')
    expect(await ud.discoverMonths()).toHaveLength(4)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('effectiveUsage', () => {
  it('explicit usage wins and never consults discovery', async () => {
    const months = vi.fn(async () => ['2026-11'])
    const explicit = reg('r', '[Gen 9 Champions] VGC 2026 Reg X', {
      id: 'gen9championsvgc2026regx',
      months: ['2026-10'],
    })
    expect(await ud.effectiveUsage(explicit, months)).toEqual({
      usage: { id: 'gen9championsvgc2026regx', months: ['2026-10'] },
      source: 'config',
    })
    expect(months).not.toHaveBeenCalled()
  })

  it('auto usage derives id and discovered months', async () => {
    const md = championsRegs.find((r) => r.id === 'regmd')!
    expect(await ud.effectiveUsage(md, async () => ['2026-11', '2026-10'])).toEqual({
      usage: { id: 'gen9championsvgc2026regmd', months: ['2026-11', '2026-10'] },
      source: 'auto',
    })
  })

  it('neither usage nor format: undefined, discovery not consulted', async () => {
    const months = vi.fn(async () => ['2026-11'])
    expect(await ud.effectiveUsage(reg('bare'), months)).toBeUndefined()
    expect(months).not.toHaveBeenCalled()
  })

  it('propagates a discovery failure', async () => {
    const md = championsRegs.find((r) => r.id === 'regmd')!
    await expect(
      ud.effectiveUsage(md, async () => {
        throw new Error('index down')
      }),
    ).rejects.toThrow('index down')
  })
})

describe('effectiveVgc', () => {
  const months = async () => ['2026-11', '2026-10']

  it('lists auto formats first (config order), then cfg.vgc, dedupes by id', async () => {
    const cfg = {
      regulations: [
        reg('a', '[Gen 9 Champions] VGC 2026 Reg A'),
        reg('b', '[Gen 9 Champions] VGC 2026 Reg B', {
          id: 'gen9championsvgc2026regb',
          months: ['2026-01'],
        }),
        reg('c', '[Gen 9 Champions] VGC 2026 Reg C'),
      ],
      vgc: [
        { id: 'gen9championsvgc2026regb', months: ['2026-08'] },
        { id: 'gen9championsvgc2026rega', months: ['2026-05'] },
      ],
    }
    const r = await ud.effectiveVgc(cfg, months)
    expect(r.formats).toEqual([
      { id: 'gen9championsvgc2026rega', months: ['2026-11', '2026-10'] },
      { id: 'gen9championsvgc2026regc', months: ['2026-11', '2026-10'] },
      { id: 'gen9championsvgc2026regb', months: ['2026-08'] },
    ])
    expect(r).not.toHaveProperty('discoveryError')
    expect([...r.auto]).toEqual(['gen9championsvgc2026rega', 'gen9championsvgc2026regc'])
  })

  it('passes previous months through to the auto formats', async () => {
    const cfg = { regulations: [reg('a', '[Gen 9 Champions] VGC 2026 Reg A')], vgc: [] }
    const prev = new Map([['gen9championsvgc2026rega', ['2026-03']]])
    const r = await ud.effectiveVgc(cfg, months, prev)
    expect(r.formats[0]!.extraMonths).toEqual(['2026-03'])
  })

  it('a discovered format that is also in cfg.vgc keeps the discovered entry (first wins)', async () => {
    const cfg = {
      regulations: [reg('a', '[Gen 9 Champions] VGC 2026 Reg A')],
      vgc: [{ id: 'gen9championsvgc2026rega', months: ['2026-05'] }],
    }
    const r = await ud.effectiveVgc(cfg, async () => ['2026-11'])
    expect(r.formats).toEqual([{ id: 'gen9championsvgc2026rega', months: ['2026-11'] }])
  })

  it('discovery failure: auto ids kept as auto + unresolved (no months), discoveryError set, index asked once', async () => {
    const months = vi.fn(async () => {
      throw new Error('index down')
    })
    const cfg = {
      regulations: [
        reg('a', '[Gen 9 Champions] VGC 2026 Reg A'),
        reg('c', '[Gen 9 Champions] VGC 2026 Reg C'),
      ],
      vgc: [{ id: 'gen9championsvgc2026regmc', months: ['2026-10'] }],
    }
    const r = await ud.effectiveVgc(cfg, months)
    expect(r.formats).toEqual([
      { id: 'gen9championsvgc2026rega', months: [] },
      { id: 'gen9championsvgc2026regc', months: [] },
      { id: 'gen9championsvgc2026regmc', months: ['2026-10'] },
    ])
    expect([...r.auto]).toEqual(['gen9championsvgc2026rega', 'gen9championsvgc2026regc'])
    expect([...r.unresolved]).toEqual(['gen9championsvgc2026rega', 'gen9championsvgc2026regc'])
    expect(r.discoveryError).toBe('index down')
    expect(months).toHaveBeenCalledTimes(1)
    expect(console.warn).toHaveBeenCalled()
  })

  it('explicit-usage regulations add nothing themselves (their formats live in cfg.vgc)', async () => {
    const cfg = {
      regulations: [reg('b', '[Gen 9 Champions] VGC 2026 Reg B', { id: 'x', months: ['2026-08'] })],
      vgc: [],
    }
    const months = vi.fn(async () => ['2026-11'])
    expect(await ud.effectiveVgc(cfg, months)).toEqual({
      formats: [],
      auto: new Set(),
      unresolved: new Set(),
    })
    expect(months).not.toHaveBeenCalled()
  })

  it('gens without auto regulations never call discovery (no index fetch)', async () => {
    const withoutAuto = GENS.filter((g) => !(g.regulations ?? []).some((r) => ud.isAuto(r)))
    expect(withoutAuto.length).toBeGreaterThan(0)
    for (const g of withoutAuto) {
      const r = await ud.effectiveVgc(g)
      expect(r.formats.map((f) => f.id)).toEqual(g.vgc.map((f) => f.id))
      expect(r).not.toHaveProperty('discoveryError')
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('champions with the stats index available: Reg M-D first, then the explicit formats', async () => {
    const champions = GENS.find((g) => g.id === 'champions')!
    const r = await ud.effectiveVgc(champions)
    expect(r.formats.map((f) => f.id)).toEqual([
      'gen9championsvgc2026regmd',
      ...champions.vgc.map((f) => f.id),
    ])
    expect(r.formats[0]!.months).toEqual(['2026-11', '2026-10', '2026-09', '2026-08'])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('offline (fetch throws like scripts/check-data/block-network.cjs): auto ids unresolved + explicit formats + discoveryError, no crash', async () => {
    fetchMock.mockImplementation(async () => {
      throw new Error('build:offline - network access blocked (www.smogon.com)')
    })
    const champions = GENS.find((g) => g.id === 'champions')!
    const r = await ud.effectiveVgc(champions)
    const ids = r.formats.map((f) => f.id)
    expect(ids.slice(ids.length - champions.vgc.length)).toEqual(champions.vgc.map((f) => f.id))
    expect([...r.unresolved].length).toBeGreaterThan(0)
    expect(r.discoveryError).toContain('network access blocked')
    await expect(ud.discoverMonths()).rejects.toThrow('network access blocked')
  })
})

describe('errorMessage', () => {
  it('returns the message of an Error and stringifies anything else', () => {
    expect(ud.errorMessage(new Error('boom'))).toBe('boom')
    expect(ud.errorMessage('plain')).toBe('plain')
    expect(ud.errorMessage(42)).toBe('42')
  })
})
