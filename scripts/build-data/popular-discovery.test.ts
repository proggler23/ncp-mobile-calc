// @vitest-environment node
// buildPopular with usage auto-discovery: `choose` and `months` are injected, so no network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PopularFile } from '../../src/data/types'
import type { RegConfig } from './config'
import type { RawGen } from './dex-sources'
import { buildPopular } from './popular'
import type { ChosenFormat } from './sets'

const known = (ids: string[]) => (n: string) => {
  const id = n.toLowerCase().replace(/[^a-z0-9]/g, '')
  return ids.includes(id) ? id : undefined
}
const raw = {
  resolve: {
    species: known(['incineroar']),
    moves: known(['fakeout']),
    items: known(['sitrusberry']),
    abilities: known(['intimidate']),
  },
} as unknown as RawGen

const chosen = (format: string): ChosenFormat => ({
  format,
  month: '2026-11',
  cutoff: 1760,
  battles: 1000,
  url: 'u',
  chaos: {
    info: { metagame: 'x', cutoff: 1760, 'number of battles': 1000 },
    data: {
      Incineroar: {
        Abilities: { Intimidate: 10 },
        Items: { 'Sitrus Berry': 10 },
        Moves: { 'Fake Out': 10 },
        Spreads: { 'Impish:32/0/16/0/18/0': 10 },
      },
    },
  },
})

const explicitMc: RegConfig = {
  id: 'regmc',
  label: { en: 'M-C', de: 'M-C' },
  format: '[Gen 9 Champions] VGC 2026 Reg M-C',
  usage: { id: 'gen9championsvgc2026regmc', months: ['2026-10'] },
}
const autoMd: RegConfig = {
  id: 'regmd',
  label: { en: 'M-D', de: 'M-D' },
  format: '[Gen 9 Champions] VGC 2026 Reg M-D',
}
const committed = {
  format: 'gen9championsvgc2026regmd',
  month: '2026-09',
  cutoff: 1760,
  battles: 5,
  species: { incineroar: { moves: [], items: [], abilities: [], natures: [] } },
}
const previous = (regs: Record<string, typeof committed>): PopularFile => ({
  source: 'smogon',
  regs,
})

const discovered = () => vi.fn(async () => ['2026-11', '2026-10'])
const failing = () =>
  vi.fn(async () => {
    throw new Error('index down')
  })
const usable = () => vi.fn(async (f: { id: string }) => chosen(f.id))

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('buildPopular with usage discovery', () => {
  it('auto regulation with stats: entry built, usageSource auto, choose gets the derived usage', async () => {
    const choose = usable()
    const r = await buildPopular(raw, [explicitMc, autoMd], undefined, choose, discovered())
    expect(Object.keys(r.file!.regs)).toEqual(['regmc', 'regmd'])
    expect(r.file!.regs.regmd!.format).toBe('gen9championsvgc2026regmd')
    expect(r.usageSource).toEqual({ regmc: 'config', regmd: 'auto' })
    expect(choose).toHaveBeenCalledWith({
      id: 'gen9championsvgc2026regmd',
      months: ['2026-11', '2026-10'],
    })
    expect(r.pending).toEqual([])
    expect(r.unchecked).toEqual([])
    expect(r.missing).toEqual([])
    expect(r).not.toHaveProperty('discoveryError')
  })

  it('explicit regulation is unaffected by a discovery failure (discovery never consulted for it)', async () => {
    const months = failing()
    const r = await buildPopular(raw, [explicitMc], undefined, usable(), months)
    expect(months).not.toHaveBeenCalled()
    expect(r.file!.regs.regmc!.format).toBe('gen9championsvgc2026regmc')
    expect(r.usageSource).toEqual({ regmc: 'config' })
    expect(r).not.toHaveProperty('discoveryError')
  })

  it('discovery failure without committed data: auto reg is unchecked (not pending, not missing)', async () => {
    const r = await buildPopular(raw, [explicitMc, autoMd], undefined, usable(), failing())
    expect(Object.keys(r.file!.regs)).toEqual(['regmc'])
    expect(r.unchecked).toEqual(['regmd'])
    expect(r.pending).toEqual([])
    expect(r.missing).toEqual([])
    expect(r.kept).toEqual([])
    expect(r.discoveryError).toBe('index down')
    expect(r.usageSource).toEqual({ regmc: 'config', regmd: 'auto' })
  })

  it('discovery failure with a committed entry: the committed entry is kept', async () => {
    const prev = previous({ regmd: committed })
    const r = await buildPopular(raw, [autoMd], prev, usable(), failing())
    expect(r.file!.regs.regmd).toBe(prev.regs.regmd)
    expect(r.kept).toEqual(['regmd'])
    expect(r.unchecked).toEqual([])
    expect(r.discoveryError).toBe('index down')
    expect(r.usageSource).toEqual({ regmd: 'auto' })
  })

  it('auto regulation with no Smogon stats yet: pending, no throw, no file written', async () => {
    const r = await buildPopular(raw, [autoMd], undefined, async () => null, discovered())
    expect(r.pending).toEqual(['regmd'])
    expect(r.missing).toEqual([])
    expect(r.kept).toEqual([])
    expect(r.file).toBeUndefined()
    expect(r.usageSource).toEqual({ regmd: 'auto' })
    expect(r).not.toHaveProperty('discoveryError')
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('no Smogon stats yet'))
  })

  it('auto regulation without stats but with a committed entry: kept, not pending', async () => {
    const prev = previous({ regmd: committed })
    const r = await buildPopular(raw, [autoMd], prev, async () => null, discovered())
    expect(r.kept).toEqual(['regmd'])
    expect(r.pending).toEqual([])
    expect(r.file!.regs.regmd).toBe(prev.regs.regmd)
  })

  it('a download error (choose throws) for an auto regulation is failed, not pending or missing', async () => {
    const r = await buildPopular(
      raw,
      [autoMd],
      undefined,
      async () => {
        throw new Error('GET https://www.smogon.com/stats/x -> 503')
      },
      discovered(),
    )
    expect(r.failed).toEqual([{ id: 'regmd', reason: 'GET https://www.smogon.com/stats/x -> 503' }])
    expect(r.missing).toEqual([])
    expect(r.pending).toEqual([])
    expect(r.file).toBeUndefined()
    expect(r.usageSource).toEqual({ regmd: 'auto' })
  })

  it('an explicit regulation whose download throws stays missing (never failed)', async () => {
    const r = await buildPopular(raw, [explicitMc], undefined, async () => {
      throw new Error('503')
    })
    expect(r.missing).toEqual(['regmc'])
    expect(r.failed).toEqual([])
  })

  it('kept entries keep their usageSource (auto and config)', async () => {
    const prev = previous({
      regmd: committed,
      regmc: { ...committed, format: 'gen9championsvgc2026regmc' },
    })
    const r = await buildPopular(raw, [explicitMc, autoMd], prev, async () => null, discovered())
    expect(r.kept).toEqual(['regmc', 'regmd'])
    expect(r.usageSource).toEqual({ regmc: 'config', regmd: 'auto' })
  })

  it('the month of the committed entry stays a candidate (outside the discovery window)', async () => {
    const choose = usable()
    const prev = previous({ regmd: { ...committed, month: '2026-03' } })
    await buildPopular(raw, [autoMd], prev, choose, discovered())
    expect(choose).toHaveBeenCalledWith({
      id: 'gen9championsvgc2026regmd',
      months: ['2026-11', '2026-10'],
      extraMonths: ['2026-03'],
    })
  })

  it('previous sets months are passed on as extra candidates', async () => {
    const choose = usable()
    const extra = new Map([['gen9championsvgc2026regmd', ['2026-02']]])
    await buildPopular(raw, [autoMd], undefined, choose, discovered(), extra)
    expect(choose).toHaveBeenCalledWith(expect.objectContaining({ extraMonths: ['2026-02'] }))
  })

  it('a download error for an auto regulation keeps the committed entry', async () => {
    const prev = previous({ regmd: committed })
    const r = await buildPopular(
      raw,
      [autoMd],
      prev,
      async () => {
        throw new Error('GET -> 503')
      },
      discovered(),
    )
    expect(r.kept).toEqual(['regmd'])
    expect(r.missing).toEqual([])
  })

  it('an explicit regulation without usable stats stays missing (never pending)', async () => {
    const r = await buildPopular(raw, [explicitMc], undefined, async () => null)
    expect(r.missing).toEqual(['regmc'])
    expect(r.pending).toEqual([])
    expect(r.unchecked).toEqual([])
  })

  it('an explicit regulation without usable stats keeps its committed entry', async () => {
    const prev = previous({ regmc: { ...committed, format: 'gen9championsvgc2026regmc' } })
    const r = await buildPopular(raw, [explicitMc], prev, async () => null)
    expect(r.kept).toEqual(['regmc'])
    expect(r.missing).toEqual([])
  })

  it('a regulation with neither usage nor format is skipped entirely', async () => {
    const bare: RegConfig = { id: 'bare', label: { en: 'b', de: 'b' } }
    const months = discovered()
    const r = await buildPopular(raw, [bare], undefined, usable(), months)
    expect(months).not.toHaveBeenCalled()
    expect(r.file).toBeUndefined()
    expect(r.usageSource).toEqual({})
    expect(r.pending).toEqual([])
    expect(r.unchecked).toEqual([])
    expect(r.missing).toEqual([])
  })

  it('every auto regulation is listed as unchecked when discovery fails for all of them', async () => {
    const autoMb: RegConfig = {
      ...autoMd,
      id: 'regmb',
      format: '[Gen 9 Champions] VGC 2026 Reg M-B',
    }
    const r = await buildPopular(raw, [autoMd, autoMb], undefined, usable(), failing())
    expect(r.unchecked).toEqual(['regmd', 'regmb'])
    expect(r.file).toBeUndefined()
  })
})
