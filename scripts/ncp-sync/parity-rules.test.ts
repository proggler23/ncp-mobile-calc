// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { BridgeMapFile } from '../../src/bridge/types'
import type { DexFile } from '../../src/data/types'
import type { GenData } from '../../src/engine/sandbox/loader'
import { compareWithAccepted, parseSetdex, setDiffs, valueDiffs } from './parity'

const bridge = (species: [string, string, number][], moves: [string, string, number][]) =>
  ({
    gen: 'sv',
    engineGen: 9,
    hasNatDex: false,
    species,
    moves,
    items: [],
    abilities: [],
  }) as BridgeMapFile
const dex = (species: object[], moves: object[]) => ({ species, moves }) as unknown as DexFile
const ncp = (pokedex: object, moves: object) => ({ pokedex, moves }) as unknown as GenData
const bs = (hp: number, at: number, df: number, sa: number, sd: number, sp: number) => ({
  hp,
  at,
  df,
  sa,
  sd,
  sp,
})

describe('valueDiffs', () => {
  it('reports type, stat and move differences, skipping placeholders and NCP-only entries', () => {
    const d = valueDiffs(
      'sv',
      9,
      bridge(
        [
          ['heatran', 'Heatran', 0],
          ['meowsticfmega', 'Meowstic', 16],
          ['ghost', 'Ghost', 2],
        ],
        [
          ['slash', 'Slash', 0],
          ['lowkick', 'Low Kick', 0],
          ['hiddenpower', 'Hidden Power', 0],
        ],
      ),
      dex(
        [
          { id: 'heatran', types: ['Fire', 'Steel'], bs: [91, 90, 106, 130, 106, 77] },
          {
            id: 'meowsticfmega',
            types: ['Psychic'],
            bs: [74, 48, 76, 143, 101, 124],
            base: 'meowsticf',
          },
        ],
        [
          { id: 'slash', type: 'Normal', category: 'Physical', bp: 70 },
          { id: 'lowkick', type: 'Fighting', category: 'Physical', bp: 0 },
          { id: 'hiddenpower', type: 'Water', category: 'Special', bp: 60 },
        ],
      ),
      ncp(
        {
          Heatran: { t1: 'Fire', t2: 'Steel', bs: bs(91, 90, 106, 130, 106, 77) },
          Meowstic: { t1: 'Psychic', bs: bs(74, 48, 76, 83, 81, 104) },
        },
        {
          Slash: { type: 'Normal', category: 'Physical', bp: 80 },
          'Low Kick': { type: 'Fighting', category: 'Physical', bp: 1 },
          'Hidden Power': { type: 'Normal', category: 'Special', bp: 60 },
        },
      ),
    )
    expect(d.map((x) => x.key)).toEqual(['sv:species:meowsticfmega:stats', 'sv:move:slash:bp'])
  })

  it('knows the generation rules: gen 1 Special, pre-gen-4 categories, re-typed formes', () => {
    const d1 = valueDiffs(
      'rby',
      1,
      bridge([['mew', 'Mew', 0]], [['bite', 'Bite', 0]]),
      dex(
        [{ id: 'mew', types: ['Psychic'], bs: [100, 100, 100, 100, 90, 100] }],
        [{ id: 'bite', type: 'Normal', category: 'Physical', bp: 60 }],
      ),
      ncp(
        { Mew: { t1: 'Psychic', bs: { ...bs(100, 100, 100, 1, 1, 100), sl: 100 } } },
        { Bite: { type: 'Normal', category: 'Special', bp: 60 } },
      ),
    )
    expect(d1).toEqual([])
    const arceus = valueDiffs(
      'sv',
      9,
      bridge([['arceusfire', 'Arceus', 16]], []),
      dex(
        [{ id: 'arceusfire', types: ['Fire'], bs: [120, 120, 120, 120, 120, 120], base: 'arceus' }],
        [],
      ),
      ncp({ Arceus: { t1: 'Normal', bs: bs(120, 120, 120, 120, 120, 120) } }, {}),
    )
    expect(arceus).toEqual([])
  })
})

describe('valueDiffs: abilities', () => {
  const b = (species: [string, string, number][]) => ({
    ...bridge(species, []),
    abilities: [
      ['specialorder', 'Special Order', 0],
      ['commander', 'Commander', 0],
      ['asoneglastrier', 'As One', 0],
      ['asonespectrier', 'As One', 16],
    ] as [string, string, number][],
  })
  const tats = { types: ['Dragon', 'Water'], bs: [68, 65, 90, 135, 125, 92] }
  const ncpTats = { t1: 'Dragon', t2: 'Water', bs: bs(68, 65, 90, 135, 125, 92) }
  it("reports when NCP's default ability is not one we offer", () => {
    const d = valueDiffs(
      'champions',
      10,
      b([['tatsugiricurlymega', 'Mega Tatsugiri', 0]]),
      dex([{ id: 'tatsugiricurlymega', ...tats, abilities: ['commander'] }], []),
      ncp({ 'Mega Tatsugiri': { ...ncpTats, ab: 'Special Order' } }, {}),
    )
    expect(d).toEqual([
      {
        key: 'champions:species:tatsugiricurlymega:ability',
        ncp: 'Mega Tatsugiri: Special Order',
        ours: 'commander',
      },
    ])
  })
  it('accepts any of our variants of one NCP ability, and skips folded formes', () => {
    const d = valueDiffs(
      'sv',
      9,
      b([
        ['calyrexice', 'Calyrex-Ice Rider', 0],
        ['tatsugiridroopymega', 'Mega Tatsugiri', 16],
      ]),
      dex(
        [
          {
            id: 'calyrexice',
            types: ['Psychic', 'Ice'],
            bs: [1, 1, 1, 1, 1, 1],
            abilities: ['asoneglastrier'],
          },
          { id: 'tatsugiridroopymega', ...tats, abilities: ['commander'] },
        ],
        [],
      ),
      ncp(
        {
          'Calyrex-Ice Rider': { t1: 'Psychic', t2: 'Ice', bs: bs(1, 1, 1, 1, 1, 1), ab: 'As One' },
          'Mega Tatsugiri': { ...ncpTats, ab: 'Special Order' },
        },
        {},
      ),
    )
    expect(d).toEqual([])
  })
})

describe('setDiffs / parseSetdex', () => {
  const sets = parseSetdex(
    'var SETDEX_X = { "Heatran": { "a": { "moves": ["Magma Storm", "Eruption", ""] } }, "Ghost": { "b": {} } };',
    'SETDEX_X',
  )
  it('lists moves the app does not offer, and species it does not have', () => {
    const b = bridge(
      [
        ['heatran', 'Heatran', 0],
        ['ghost', 'Ghost', 8],
      ],
      [
        ['magmastorm', 'Magma Storm', 0],
        ['eruption', 'Eruption', 0],
      ],
    )
    const d = setDiffs('x', sets, b, () => new Set(['magmastorm']))
    expect(d).toEqual([
      { key: 'x:set:Ghost', ncp: '1 set(s)', ours: 'species not in the app' },
      { key: 'x:set:Heatran', ncp: 'Eruption', ours: 'not selectable' },
    ])
  })
  it('does not run anything but the data', () => {
    expect(() => parseSetdex('var A = 1;', 'SETDEX_X')).toThrow()
  })
})

describe('compareWithAccepted', () => {
  const diff = { key: 'k', ncp: 'a', ours: 'b' }
  it('accepts known differences, re-flags changed ones, reports stale entries', () => {
    expect(compareWithAccepted([diff], { k: { ncp: 'a', ours: 'b', reason: 'r' } })).toEqual({
      unexplained: [],
      stale: [],
    })
    expect(
      compareWithAccepted([diff], { k: { ncp: 'a', ours: 'c', reason: 'r' } }).unexplained,
    ).toHaveLength(1)
    expect(compareWithAccepted([], { k: { ncp: 'a', ours: 'b', reason: 'r' } }).stale).toEqual([
      'k',
    ])
  })
})
