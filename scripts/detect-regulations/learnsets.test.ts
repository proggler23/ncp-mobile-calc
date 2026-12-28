import { describe, expect, it } from 'vitest'
import { computeDelta, diffDeltas, normalizeDelta, parseShowdownLearnsets } from './learnsets'
import type { DexForDelta } from './learnsets'

/** A learnsets.ts in Showdown's layout; `filler` species keep the size check happy. */
function file(body: string, filler = 100): string {
  const pad = Array.from(
    { length: filler },
    (_, i) => `\tfiller${i}: {\n\t\tlearnset: {\n\t\t\tprotect: ["9M"],\n\t\t},\n\t},`,
  )
  return [
    "export const Learnsets: import('../../../sim/dex-species').ModdedLearnsetDataTable = {",
    body,
    ...pad,
    '};',
    '',
  ].join('\n')
}

describe('parseShowdownLearnsets', () => {
  it('reads learnsets, empty forme entries and inherit flags', () => {
    const r = parseShowdownLearnsets(
      file(
        [
          '\theatran: {',
          '\t\tlearnset: {',
          '\t\t\tmagmastorm: ["9M"],',
          '\t\t\teruption: ["9M", "9L1"],',
          '\t\t},',
          '\t},',
          '\tgreninjabond: {},',
          '\tfloetteeternal: {',
          '\t\tinherit: true,',
          '\t\tlearnset: {',
          '\t\t\tmoonblast: ["9M"],',
          '\t\t},',
          '\t},',
        ].join('\n'),
      ),
    )
    expect(r.learnsets.heatran).toEqual(['eruption', 'magmastorm'])
    expect(r.learnsets.greninjabond).toEqual([])
    expect(r.learnsets.floetteeternal).toEqual(['moonblast'])
    expect(r.inherit).toEqual(['floetteeternal'])
  })

  it('accepts CRLF line endings', () => {
    const r = parseShowdownLearnsets(file('\tx: {},').replace(/\n/g, '\r\n'))
    expect(r.learnsets.filler0).toEqual(['protect'])
  })

  it('refuses lines it does not understand instead of dropping data', () => {
    expect(() =>
      parseShowdownLearnsets(
        file('\theatran: {\n\t\teventData: [],\n\t\tlearnset: {\n\t\t},\n\t},'),
      ),
    ).toThrow(/unknown species field/)
    expect(() =>
      parseShowdownLearnsets(file('\theatran: {\n\t\tlearnset: {\n\t\t\tMagma: 1,\n\t\t},\n\t},')),
    ).toThrow(/unexpected learnset line/)
    expect(() => parseShowdownLearnsets('const x = 1')).toThrow(/header/)
    expect(() => parseShowdownLearnsets(file('', 0).replace('};', ''))).toThrow(/closing/)
  })

  it('refuses a suspiciously small file', () => {
    expect(() => parseShowdownLearnsets(file('', 5))).toThrow(/only 5 species/)
  })
})

describe('computeDelta / diffDeltas', () => {
  const dex: DexForDelta = {
    learnsets: {
      heatran: ['earthpower', 'flamethrower'],
      absol: ['nightslash'],
      dondozo: ['yawn'],
    },
    base: { absolmega: 'absol' },
  }
  const showdown = {
    learnsets: {
      heatran: ['earthpower', 'flamethrower', 'magmastorm', 'notcalculable'],
      absol: ['nightslash', 'psychup'],
      dondozo: ['orderup'],
      kecleon: ['fakeout'],
      floetteeternal: ['moonblast'],
    },
    inherit: ['floetteeternal'],
  }
  const known = new Set([
    'earthpower',
    'flamethrower',
    'magmastorm',
    'psychup',
    'orderup',
    'fakeout',
    'moonblast',
    'nightslash',
    'yawn',
  ])

  it('adds calculable moves, removes dropped ones, uses base formes, skips unknown species', () => {
    const { delta, missing } = computeDelta(
      dex,
      showdown,
      ['heatran', 'absol', 'absolmega', 'dondozo', 'kecleon', 'floetteeternal', 'ghost'],
      known,
    )
    expect(normalizeDelta(delta)).toEqual({
      add: {
        absol: ['psychup'],
        absolmega: ['psychup'],
        dondozo: ['orderup'],
        floetteeternal: ['moonblast'],
        heatran: ['magmastorm'],
        kecleon: ['fakeout'],
      },
      remove: { dondozo: ['yawn'] },
    })
    expect(missing).toEqual(['ghost'])
  })

  it('inherit species only get additions', () => {
    const d = computeDelta(
      { learnsets: { floetteeternal: ['dazzlinggleam'] }, base: {} },
      showdown,
      ['floetteeternal'],
      known,
    )
    expect(normalizeDelta(d.delta)).toEqual({ add: { floetteeternal: ['moonblast'] }, remove: {} })
  })

  it('reports effective changes only (redundant entries do not count as drift)', () => {
    const next = normalizeDelta(computeDelta(dex, showdown, ['heatran', 'dondozo'], known).delta)
    expect(diffDeltas(dex, next, next).changes).toEqual([])
    // the same effective learnset expressed with a redundant addition
    const redundant = {
      add: { ...next.add, heatran: ['earthpower', 'magmastorm'] },
      remove: next.remove,
    }
    expect(diffDeltas(dex, redundant, next).changes).toEqual([])
    expect(diffDeltas(dex, undefined, next).changes).toEqual([
      '+dondozo:orderup',
      '-dondozo:yawn',
      '+heatran:magmastorm',
    ])
  })
})
