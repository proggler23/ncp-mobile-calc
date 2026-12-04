// @vitest-environment node
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { detect, toID } from './detect'
import type { Classify, CurrentReg } from './detect'
import { findRegulations, parseFormats } from './parse-formats'
import type { FoundRegulation } from './parse-formats'

const HERE = import.meta.dirname
const fixture = (name: string) =>
  readFileSync(path.join(HERE, '__fixtures__', `${name}.formats.ts`), 'utf8')
const found = (name: string) => findRegulations(parseFormats(fixture(name)))

/** The champions manual entries of the committed fixture copy (independent of the live repo). */
const committedManual = (
  JSON.parse(
    readFileSync(
      path.join(HERE, '__fixtures__/root/scripts/build-data/regulations/manual.json'),
      'utf8',
    ),
  ) as { gens: { champions: Record<string, { learnsets?: unknown }> } }
).gens.champions as Record<string, { learnsets?: never }>

const SPECIES = [
  'cobalion',
  'cryogonal',
  'dondozo',
  'flamigo',
  'flygon',
  'grafaiai',
  'greninjabond',
  'grumpig',
  'heatran',
  'kecleon',
  'latias',
  'latios',
  'porygonz',
  'regice',
  'regidrago',
  'regieleki',
  'regigigas',
  'regirock',
  'registeel',
  'seviper',
  'tatsugiri',
  'terrakion',
  'virizion',
  'zangoose',
]
const ITEMS = [
  'adrenalineorb',
  'assaultvest',
  'choiceband',
  'choicespecs',
  'flameorb',
  'heatranite',
  'latiasite',
  'latiosite',
  'mirrorherb',
  'tatsugirinite',
  'toxicorb',
  'weaknesspolicy',
]
const classify: Classify = (id) =>
  SPECIES.includes(id) ? 'species' : ITEMS.includes(id) ? 'item' : 'unknown'

const CURRENT: CurrentReg[] = [
  { id: 'regmc', format: '[Gen 9 Champions] VGC 2026 Reg M-C' },
  { id: 'regmb', format: '[Gen 9 Champions] VGC 2026 Reg M-B' },
  { id: 'regma', format: '[Gen 9 Champions] VGC 2026 Reg M-A' },
]
const SHA = 'abcdef1234'
const runFull = (f: FoundRegulation[], extra: Partial<Parameters<typeof detect>[0]> = {}) =>
  detect({ found: f, current: CURRENT, manual: committedManual, classify, sha: SHA, ...extra })
const run = (f: FoundRegulation[], extra: Partial<Parameters<typeof detect>[0]> = {}) =>
  runFull(f, extra).reports

describe('detect: M-D relative to M-C', () => {
  const [report] = run(found('m-d').filter((f) => f.id !== 'regma' && f.id !== 'regmb'))
  // Note: base is the first CURRENT entry (regmc); regma/regmb are known and never reported.

  it('reports exactly one new regulation based on regmc', () => {
    expect(run(found('m-d'))).toHaveLength(1)
    expect(report).toBeDefined()
    expect(report!.id).toBe('regmd')
    expect(report!.base).toBe('regmc')
    expect(report!.baseFormat).toBe('[Gen 9 Champions] VGC 2026 Reg M-C')
    expect(report!.format).toBe('[Gen 9 Champions] VGC 2026 Reg M-D')
    expect(report!.label).toEqual({ en: 'Reg M-D', de: 'Reg. M-D' })
  })

  it('lifts the 24 species and 12 items of the M-C banlist (sorted)', () => {
    const r = run(found('m-d'))[0]!
    expect(r.addSpecies).toEqual([...SPECIES].sort())
    expect(r.addSpecies).toHaveLength(24)
    expect(r.addItems).toEqual([...ITEMS].sort())
    expect(r.addItems).toHaveLength(12)
    expect(r.removeSpecies).toEqual([])
    expect(r.removeItems).toEqual([])
    expect(r.unresolved).toEqual([])
  })

  it('restates the learnsets of regmc and keeps the manual entry shape', () => {
    const r = run(found('m-d'))[0]!
    expect(r.learnsetsRestated).toEqual(committedManual.regmc!.learnsets)
    expect(r.manual).toEqual({
      base: 'regmc',
      verified: false,
      source: `smogon/pokemon-showdown ${SHA} config/formats.ts (auto-detected)`,
      note: expect.stringContaining(
        'Auto-generated: [Gen 9 Champions] VGC 2026 Reg M-D vs [Gen 9 Champions] VGC 2026 Reg M-C',
      ),
      addSpecies: [...SPECIES].sort(),
      addItems: [...ITEMS].sort(),
      learnsets: committedManual.regmc!.learnsets,
    })
    expect(Object.keys(r.manual)).toEqual([
      'base',
      'verified',
      'source',
      'note',
      'addSpecies',
      'addItems',
      'learnsets',
    ])
    expect(r.manual).not.toHaveProperty('usage')
    expect(r.manual).not.toHaveProperty('removeSpecies')
    expect(r.manual).not.toHaveProperty('removeItems')
    expect(r.manual.note).toContain('lifts 24 species and 12 item bans')
  })

  it('does not alias the base learnsets (the report owns its copy)', () => {
    const r = run(found('m-d'))[0]!
    expect(r.manual.learnsets).not.toBe(committedManual.regmc!.learnsets)
    expect(r.manual.learnsets).toEqual(committedManual.regmc!.learnsets)
  })

  it('omits learnsets when the base has none in the manual', () => {
    const r = run(found('m-d'), { manual: {} })[0]!
    expect(r.learnsetsRestated).toBeNull()
    expect(r.manual).not.toHaveProperty('learnsets')
  })

  it('classifies ids with toID (lowercase, no punctuation)', () => {
    const seen: string[] = []
    run(found('m-d'), {
      classify: (id) => {
        seen.push(id)
        return classify(id)
      },
    })
    expect(seen).toContain('greninjabond')
    expect(seen).toContain('porygonz')
    expect(seen).toContain('weaknesspolicy')
    expect(toID('Greninja-Bond')).toBe('greninjabond')
    expect(toID('Porygon-Z')).toBe('porygonz')
  })

  it('returns nothing when every regulation in the file is already known', () => {
    expect(run(found('no-new'))).toEqual([])
  })
})

describe('detect: added bans relative to the base', () => {
  it('turns bans that the base does not have into removeSpecies / removeItems', () => {
    const [m] = run(found('m-d-e'))
    expect(m!.id).toBe('regmd')
    // M-E is chained, so the second report is M-E; this one is for M-D.
    const reports = run(found('m-d-e'))
    const me = reports.find((r) => r.id === 'regme')!
    expect(me.removeSpecies).toEqual(['dondozo', 'tatsugiri'])
    expect(me.removeItems).toEqual(['adrenalineorb'])
    expect(me.addSpecies).toEqual([])
    expect(me.addItems).toEqual([])
    expect(me.manual.removeSpecies).toEqual(['dondozo', 'tatsugiri'])
    expect(me.manual.removeItems).toEqual(['adrenalineorb'])
    expect(me.manual.note).toContain('adds 2 species and 1 item bans')
  })
})

describe('detect: several new regulations chain in letter order', () => {
  const reports = run(found('m-d-e'))
  it('reports M-D then M-E, each based on the previous one', () => {
    expect(reports.map((r) => r.id)).toEqual(['regmd', 'regme'])
    expect(reports[0]!.base).toBe('regmc')
    expect(reports[1]!.base).toBe('regmd')
    expect(reports[1]!.baseFormat).toBe('[Gen 9 Champions] VGC 2026 Reg M-D')
  })
  it('M-E inherits the restated learnsets of M-D (the chain carries them)', () => {
    expect(reports[1]!.learnsetsRestated).toEqual(committedManual.regmc!.learnsets)
  })
  it('chains correctly when the formats file lists M-E before M-D (findRegulations sorts)', () => {
    const entries = parseFormats(fixture('m-d-e')).reverse()
    expect(run(findRegulations(entries)).map((r) => r.id)).toEqual(['regmd', 'regme'])
  })
})

describe('detect: unknown banlist entries', () => {
  it('reports entries the classifier does not know as unresolved (not written to add lists)', () => {
    const [r] = run(found('unknown-entry'))
    expect(r!.unresolved).toEqual(['Fakemon Unknownus (fakemonunknownus)'])
    expect(r!.addSpecies).toHaveLength(24)
    expect(r!.addItems).toHaveLength(12)
    expect(r!.manual.addSpecies).not.toContain('fakemonunknownus')
  })
  it('classifies ambiguous ids as unresolved as well', () => {
    const [r] = run(found('m-d'), {
      classify: (id) => (id === 'cobalion' ? 'unknown' : classify(id)),
    })
    expect(r!.unresolved).toEqual(['Cobalion (cobalion)'])
    expect(r!.addSpecies).not.toContain('cobalion')
  })
})

describe('detect: rulesets and shared formats', () => {
  it('merges the banlist of a ruleset format and ignores plain rules', () => {
    const [r] = run(found('ruleset'))
    // Dondozo and Choice Band come from the shared format named in M-D's ruleset,
    // Cryogonal is M-D's own ban, Cobalion is only lifted when M-D does not ban it.
    expect(r!.addSpecies).toEqual(['cobalion'])
    expect(r!.addItems).toEqual(['adrenalineorb'])
    expect(r!.addSpecies).not.toContain('dondozo')
    expect(r!.addItems).not.toContain('choiceband')
    expect(r!.unresolved).toEqual([])
    expect(r!.removeSpecies).toEqual([])
  })
})

describe('detect: errors', () => {
  it('throws when the base regulation is missing from the formats file', () => {
    const onlyD = found('m-d').filter((f) => f.id === 'regmd')
    expect(() => run(onlyD)).toThrow(
      'base regulation regmc ([Gen 9 Champions] VGC 2026 Reg M-C) not found',
    )
  })
  it('throws when config lists no champions regulation but new ones exist', () => {
    expect(() => run(found('m-d'), { current: [] })).toThrow('no champions regulation (no base)')
  })
  it('returns [] when there are no formats and no config regulations', () => {
    expect(run([], { current: [] })).toEqual([])
  })
  it('throws on two formats mapping to the same regulation id', () => {
    const dup = [...found('m-d'), { ...found('m-d').find((f) => f.id === 'regmd')! }]
    expect(() => run(dup)).toThrow('two formats map to regulation id regmd')
  })
})

describe('detect: only regulations newer than the current newest are new', () => {
  const old = (id: string): FoundRegulation => ({
    id,
    label: { en: id, de: id },
    format: `[Gen 9 Champions] VGC 2025 Reg ${id}`,
    year: 2025,
    banlist: [],
    warnings: [],
  })
  it('ignores an older regulation missing from config.ts and warns about it', () => {
    const { reports, warnings } = runFull([...found('m-d'), old('regzz')])
    expect(reports.map((r) => r.id)).toEqual(['regmd'])
    expect(warnings).toEqual([expect.stringContaining('ignored regzz')])
  })
  it('a regulation sorting between known ones is ignored too', () => {
    const { reports, warnings } = runFull(found('m-d'), {
      current: CURRENT.filter((c) => c.id !== 'regmb'),
    })
    expect(reports.map((r) => r.id)).toEqual(['regmd'])
    expect(warnings).toEqual([expect.stringContaining('ignored regmb')])
  })
})

describe('detect: unbanlist and ruleset warnings', () => {
  const entries = (extra: string) =>
    parseFormats(`export const Formats = [
  { name: '[Gen 9 Champions] VGC 2026 Reg M-C', banlist: ['Cobalion', 'Choice Band'] },
  { name: '[Gen 9 Champions] VGC 2026 Reg M-D', ${extra} },
]`)
  const cur = [{ id: 'regmc' }]
  const go = (extra: string) =>
    detect({ found: findRegulations(entries(extra)), current: cur, manual: {}, classify, sha: SHA })

  it('an unbanlist entry that lifts a still-banned id does not count as a ban', () => {
    // M-D bans Cobalion (own banlist) but unbans it again: effective M-D banlist = {Choice Band}
    const { reports } = go("banlist: ['Cobalion', 'Choice Band'], unbanlist: ['Cobalion']")
    expect(reports[0]!.addSpecies).toEqual(['cobalion'])
    expect(reports[0]!.addItems).toEqual([])
  })
  it('warns about rule-level bans and unknown rules, but still reports the regulation', () => {
    const { reports, warnings } = go(
      "ruleset: ['Flat Rules', '-Cobalion', '+Foo', 'Mystery'], banlist: []",
    )
    expect(reports).toHaveLength(1)
    expect(warnings).toEqual([
      '[Gen 9 Champions] VGC 2026 Reg M-D: ruleset entries not understood: -Cobalion, +Foo, Mystery',
    ])
  })
  it('known plain rules and Best of = N do not warn', () => {
    const { warnings } = go(
      "ruleset: ['Flat Rules', 'VGC Timer', 'Open Team Sheets', 'Force Open Team Sheets', 'Best of = 3'], banlist: []",
    )
    expect(warnings).toEqual([])
  })
  it('warns when an implausible number of bans is lifted', () => {
    const many = Array.from({ length: 101 }, (_, i) => `Mon${i}`)
    const text = `export const Formats = [
      { name: '[Gen 9 Champions] VGC 2026 Reg M-C', banlist: [${many.map((m) => `'${m}'`).join(',')}] },
      { name: '[Gen 9 Champions] VGC 2026 Reg M-D' },
    ]`
    const { warnings } = detect({
      found: findRegulations(parseFormats(text)),
      current: cur,
      manual: {},
      classify: () => 'species',
      sha: SHA,
    })
    expect(warnings).toEqual([expect.stringContaining('implausibly many')])
  })
})
