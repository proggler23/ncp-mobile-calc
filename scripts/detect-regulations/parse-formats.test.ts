// @vitest-environment node
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  effectiveBanlist,
  findRegulations,
  nearMissWarnings,
  parseFormats,
  REG_NAME,
  unknownRulesetEntries,
} from './parse-formats'
import type { FormatEntry } from './parse-formats'

const fixture = (name: string) =>
  readFileSync(path.join(import.meta.dirname, '__fixtures__', `${name}.formats.ts`), 'utf8')

const M_C_BANS = [
  'Cobalion',
  'Cryogonal',
  'Dondozo',
  'Flamigo',
  'Flygon',
  'Grafaiai',
  'Greninja-Bond',
  'Grumpig',
  'Heatran',
  'Kecleon',
  'Latias',
  'Latios',
  'Porygon-Z',
  'Regice',
  'Regidrago',
  'Regieleki',
  'Regigigas',
  'Regirock',
  'Registeel',
  'Seviper',
  'Tatsugiri',
  'Terrakion',
  'Virizion',
  'Zangoose',
  'Adrenaline Orb',
  'Assault Vest',
  'Choice Band',
  'Choice Specs',
  'Flame Orb',
  'Heatranite',
  'Latiasite',
  'Latiosite',
  'Mirror Herb',
  'Tatsugirinite',
  'Toxic Orb',
  'Weakness Policy',
]

describe('parseFormats on the edge-case fixture', () => {
  const entries = parseFormats(fixture('parser-edge'))
  const names = entries.map((e) => e.name)

  it('skips the commented-out export header and the block-commented entry', () => {
    expect(names).not.toContain('[Gen 9 Champions] VGC 2026 Reg M-Z')
    expect(names).not.toContain('[Gen 9 Champions] VGC 2026 Reg M-Y')
    expect(names.every((n) => !n.includes('M-Z') && !n.includes('M-Y'))).toBe(true)
  })

  it('returns the named entries in file order and skips section headers', () => {
    expect(names).toEqual([
      '[Gen 9 Champions] VGC 2026 Reg M-C',
      '[Gen 9 Champions] VGC 2026 Reg M-C (Bo3)',
      '[Gen 9 Champions] BSS Reg M-D',
      '[Gen 9 Champions] VGC 2026 Reg M-D',
    ])
  })

  it('parses banlists exactly (strings with spaces, hyphens, quotes, and a comment inside the array)', () => {
    const mc = entries.find((e) => e.name === '[Gen 9 Champions] VGC 2026 Reg M-C')!
    expect(mc.banlist).toEqual(M_C_BANS)
    expect(mc.banlist).toHaveLength(36)
    expect(mc.mod).toBe('champions')
    expect(mc.ruleset).toEqual(['Standard GBU Mod', 'Flat Rules', 'VGC Timer'])
    expect(mc.searchShow).toBe(false)
    expect(mc.bad).toBeUndefined()
  })

  it('handles template literals, nested braces and brackets inside strings and methods', () => {
    const mc = entries.find((e) => e.name === '[Gen 9 Champions] VGC 2026 Reg M-C')!
    expect(mc.bad).toBeUndefined() // desc template, onValidateTeam body and onBegin() parsed
    const bo3 = entries.find((e) => e.name.endsWith('(Bo3)'))!
    expect(bo3.bad).toBeUndefined()
    expect(bo3.ruleset).toEqual(['[Gen 9 Champions] VGC 2026 Reg M-C'])
  })

  it('does not evaluate the file: top-level side effect and method bodies never run', () => {
    parseFormats(fixture('parser-edge'))
    expect(
      (globalThis as Record<string, unknown>).__DETECT_REGULATIONS_FIXTURE_EVALUATED__,
    ).toBeUndefined()
  })

  it('selects only the two exact VGC regulation formats', () => {
    const regs = findRegulations(entries)
    expect(regs.map((r) => r.format)).toEqual([
      '[Gen 9 Champions] VGC 2026 Reg M-C',
      '[Gen 9 Champions] VGC 2026 Reg M-D',
    ])
    expect(regs.map((r) => r.id)).toEqual(['regmc', 'regmd'])
    expect(regs[0]!.label).toEqual({ en: 'Reg M-C', de: 'Reg. M-C' })
    expect(regs[1]!.label).toEqual({ en: 'Reg M-D', de: 'Reg. M-D' })
    expect(regs[0]!.year).toBe(2026)
    expect(regs[1]!.banlist).toEqual([])
  })
})

describe('parseFormats on the m-d fixture', () => {
  const regs = findRegulations(parseFormats(fixture('m-d')))
  it('finds M-A..M-D in year/letter order and excludes the Bo3 variant', () => {
    expect(regs.map((r) => r.id)).toEqual(['regma', 'regmb', 'regmc', 'regmd'])
    expect(regs.some((r) => r.format.includes('(Bo3)'))).toBe(false)
  })
  it('M-C has exactly the 24 species and 12 items; M-D has none', () => {
    expect(regs.find((r) => r.id === 'regmc')!.banlist).toEqual(M_C_BANS)
    expect(regs.find((r) => r.id === 'regmd')!.banlist).toEqual([])
  })
})

describe('REG_NAME', () => {
  it('matches only the exact Champions VGC regulation name shape', () => {
    expect(REG_NAME.test('[Gen 9 Champions] VGC 2026 Reg M-D')).toBe(true)
    expect(REG_NAME.test('[Gen 9 Champions] VGC 2026 Reg M-D (Bo3)')).toBe(false)
    expect(REG_NAME.test('[Gen 9 Champions] BSS Reg M-D')).toBe(false)
    expect(REG_NAME.test('[Gen 9 Champions] VGC 2026 Reg m-d')).toBe(false)
    expect(REG_NAME.test('[Gen 9] VGC 2026 Reg M-D')).toBe(false)
  })
})

describe('parseFormats fail-closed behaviour', () => {
  it('throws when there is no export const Formats array', () => {
    expect(() => parseFormats('const Formats = []')).toThrow(
      '"export const Formats" array not found',
    )
  })
  it('throws when the only declaration is commented out', () => {
    expect(() =>
      parseFormats('// export const Formats = []\n/* export const Formats = [] */'),
    ).toThrow('not found')
  })
  it('throws on an unexpected token in the Formats array', () => {
    expect(() => parseFormats('export const Formats = [42]')).toThrow('unexpected token')
  })
  it('throws on an unterminated string', () => {
    expect(() => parseFormats("export const Formats = [{ name: 'abc }]")).toThrow('unterminated')
  })
  it('throws on duplicate format names', () => {
    const t = `export const Formats = [
      { name: "[Gen 9 Champions] VGC 2026 Reg M-D", ruleset: [] },
      { name: "[Gen 9 Champions] VGC 2026 Reg M-D", ruleset: [] },
    ]`
    expect(() => findRegulations(parseFormats(t))).toThrow('duplicate format')
  })
  it('throws for a non-string array element in a regulation banlist', () => {
    const t = `export const Formats = [
      { name: "[Gen 9 Champions] VGC 2026 Reg M-D", ruleset: [], banlist: [Cobalion] },
    ]`
    expect(() => findRegulations(parseFormats(t))).toThrow('banlist')
  })
  it('ignores a broken banlist on a non-regulation format (only regulations are fatal)', () => {
    const t = `export const Formats = [
      { name: "[Gen 9 Champions] BSS Reg M-D", ruleset: [], banlist: [Cobalion] },
    ]`
    expect(findRegulations(parseFormats(t))).toEqual([])
  })
  it('throws when a regulation name is not a plain string literal', () => {
    const t =
      'export const Formats = [\n  { name: `[Gen 9 Champions] VGC 2026 Reg M-Q`, ruleset: [] },\n]'
    expect(() => findRegulations(parseFormats(t))).toThrow()
  })
})

describe('effectiveBanlist', () => {
  const mk = (
    name: string,
    banlist: string[] = [],
    ruleset: string[] = [],
    unbanlist: string[] = [],
  ): FormatEntry => ({ name, ruleset, banlist, unbanlist })
  it('merges the banlist of a ruleset entry that is a format of the file', () => {
    const byName = new Map([
      ['A', mk('A', ['x'], ['Shared'])],
      ['Shared', mk('Shared', ['y'])],
    ])
    expect(effectiveBanlist('A', byName)).toEqual(['x', 'y'])
  })
  it('treats plain rules that are not formats as no-ops', () => {
    const byName = new Map([['A', mk('A', ['x'], ['Flat Rules', 'VGC Timer'])]])
    expect(effectiveBanlist('A', byName)).toEqual(['x'])
  })
  it('terminates on cyclic rulesets', () => {
    const byName = new Map([
      ['A', mk('A', ['x'], ['B'])],
      ['B', mk('B', ['y'], ['A'])],
    ])
    expect(effectiveBanlist('A', byName)).toEqual(['x', 'y'])
  })
  it('returns [] for an unknown format', () => {
    expect(effectiveBanlist('Nope', new Map())).toEqual([])
  })
})

describe('effectiveBanlist: unbanlist precedence', () => {
  const mk = (
    name: string,
    banlist: string[],
    ruleset: string[] = [],
    unbanlist: string[] = [],
  ): FormatEntry => ({ name, ruleset, banlist, unbanlist })
  it('own unbanlist lifts own and inherited bans (compared by normalized id)', () => {
    const byName = new Map([
      ['A', mk('A', ['x', 'Porygon-Z'], ['S'], ['y', 'porygonz'])],
      ['S', mk('S', ['y', 'z'])],
    ])
    expect(effectiveBanlist('A', byName)).toEqual(['x', 'z'])
  })
  it("a referenced format's unbanlist only applies inside that format", () => {
    const byName = new Map([
      ['A', mk('A', ['x'], ['S'])],
      ['S', mk('S', ['x', 'y'], [], ['x'])],
    ])
    expect(effectiveBanlist('A', byName)).toEqual(['x', 'y'])
  })
  it('parses unbanlist from text', () => {
    const [e] = parseFormats(
      "export const Formats = [{ name: 'A', banlist: ['x'], unbanlist: ['x'] }]",
    )
    expect(e!.unbanlist).toEqual(['x'])
  })
})

describe('unknownRulesetEntries / near-miss names', () => {
  const mk = (name: string, ruleset: string[]): FormatEntry => ({ name, ruleset, banlist: [] })
  it('flags prefixed tokens and unknown rules, accepts known plain rules and formats', () => {
    const byName = new Map([
      ['A', mk('A', ['Flat Rules', 'Best of = 3', '-Foo', '*Bar', '!Baz', '+Qux', 'Odd', 'B'])],
      ['B', mk('B', ['Another Odd'])],
    ])
    expect(unknownRulesetEntries('A', byName)).toEqual([
      '-Foo',
      '*Bar',
      '!Baz',
      '+Qux',
      'Odd',
      'Another Odd',
    ])
  })
  it('warns for near-miss names but not for Bo3 variants, BSS or exact names', () => {
    const names = [
      '[Gen 9 Champions] VGC 2026 Reg M-D',
      '[Gen 9 Champions] VGC 2026 Reg M-D (Bo3)',
      '[Gen 9 Champions] BSS Reg M-D',
      '[Gen 9 Champions] VGC 2026 Regulation M-E',
      '[Gen 9 Champions] VGC 2026 Reg M-DD',
    ]
    expect(nearMissWarnings(names.map((n) => mk(n, [])))).toEqual([
      expect.stringContaining('Regulation M-E'),
      expect.stringContaining('Reg M-DD'),
    ])
  })
})

describe('scanner robustness', () => {
  const wrap = (body: string) =>
    `export const Formats = [\n{\n name: '[Gen 9 Champions] VGC 2026 Reg M-D',\n ${body}\n banlist: ['x'],\n},\n]`
  it('handles regex literals in method bodies (slashes, quotes, braces in classes)', () => {
    for (const re of ['/\\/\\//', "/'/", '/[}]/', '/[/]}/g', '/"/']) {
      const [e] = parseFormats(
        wrap(`onValidateTeam(t) { if (${re}.test(t)) { return 1 } return 2 },`),
      )
      expect(e!.banlist, re).toEqual(['x'])
    }
  })
  it('handles division and regex after return / assignment', () => {
    const [e] = parseFormats(wrap('f() { const a = 4 / 2 / 1; return /}/.test("}") },'))
    expect(e!.banlist).toEqual(['x'])
  })
  it('a regex-looking slash sequence does not hide the following entries', () => {
    const t = `export const Formats = [
      { name: '[Gen 9 Champions] VGC 2026 Reg M-C', f() { return /\\/\\// }, banlist: ['a'] },
      { name: '[Gen 9 Champions] VGC 2026 Reg M-D', banlist: ['b'] },
    ]`
    expect(parseFormats(t).map((e) => e.name)).toHaveLength(2)
  })
  it('decodes \\u, \\x and simple escapes in strings', () => {
    const [e] = parseFormats(
      "export const Formats = [{ name: 'A', banlist: ['Flab\\u00e9b\\u00E9', 'a\\x41b', 'q\\u{1F600}', 'tab\\there', 'it\\'s'] }]",
    )
    expect(e!.banlist).toEqual(['Flab\u00e9b\u00e9', 'aAb', 'q\u{1F600}', 'tab\there', "it's"])
  })
  it('rejects a malformed escape', () => {
    expect(() =>
      parseFormats("export const Formats = [{ name: 'A', banlist: ['\\u12'] }]"),
    ).toThrow('bad')
  })
  it('decodes an escaped format name so it is still recognized', () => {
    const [e] = parseFormats(
      "export const Formats = [{ name: '[Gen 9 Champions] VGC 2026 Reg M\\x2dD', banlist: [] }]",
    )
    expect(e!.name).toBe('[Gen 9 Champions] VGC 2026 Reg M-D')
  })
  it('ignores commented-out declarations and comment-like text in other parts of the file', () => {
    const t = `const re = /\\/\\//g // trailing
/* export const Formats = [] */
export const Formats = [ { name: 'A' } ]`
    expect(parseFormats(t).map((e) => e.name)).toEqual(['A'])
  })
  it('throws when the VGC name-literal count differs from the parsed entry count', () => {
    // a template-literal name is not parsed as an entry, but is counted as a literal
    const t = `export const Formats = [
      { name: '[Gen 9 Champions] VGC 2026 Reg M-D', banlist: [] },
      { name: \`[Gen 9 Champions] VGC Special\`, ruleset: [] },
    ]`
    expect(() => parseFormats(t)).toThrow('cross-check failed')
  })
})
