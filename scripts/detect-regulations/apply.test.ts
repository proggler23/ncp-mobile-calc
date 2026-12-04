// @vitest-environment node
import { readFileSync } from 'node:fs'
import path from 'node:path'
import prettier from 'prettier'
import { describe, expect, it } from 'vitest'
import { editConfig, editGenRegulations, editManual } from './apply'
import { detect } from './detect'
import type { Classify, CurrentReg, RegulationReport } from './detect'
import { findRegulations, parseFormats } from './parse-formats'

const HERE = import.meta.dirname
// Committed fixture copies of the edited files (independent of the live repo state)
const ROOT = path.join(HERE, '__fixtures__/root')
const read = (p: string) => readFileSync(path.join(ROOT, p), 'utf8')
const fixture = (name: string) =>
  readFileSync(path.join(HERE, '__fixtures__', `${name}.formats.ts`), 'utf8')

const CONFIG = read('scripts/build-data/config.ts')
const GEN_REG = read('src/state/genRegulations.ts')
const MANUAL = read('scripts/build-data/regulations/manual.json')
const MANUAL_FILE = path.join(ROOT, 'scripts/build-data/regulations/manual.json')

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
const reportsFor = (name: string): RegulationReport[] =>
  detect({
    found: findRegulations(parseFormats(fixture(name))),
    current: CURRENT,
    manual: (JSON.parse(MANUAL) as { gens: { champions: Record<string, never> } }).gens.champions,
    classify,
    sha: 'abcdef1',
  }).reports

/** The champions regulations array text (config.ts lists the sv array first). */
const championsBlock = (text: string) => {
  const start = text.indexOf('    regulations: [', text.indexOf("id: 'champions',"))
  return text.slice(start, text.indexOf('\n    ],\n', start))
}

const [MD] = reportsFor('m-d')
const MDE = reportsFor('m-d-e')

const CONFIG_ENTRY_MD =
  "      {\n        id: 'regmd',\n        label: { en: 'Reg M-D', de: 'Reg. M-D' },\n        format: '[Gen 9 Champions] VGC 2026 Reg M-D',\n        default: true,\n      },\n"

describe('editConfig on the fixture config.ts', () => {
  it('inserts regmd at the top of champions.regulations, moves default:true, and drops usage', () => {
    const out = editConfig(CONFIG, MD!)
    const expected = CONFIG.replace(
      "    regulations: [\n      // Reg M-C is not in pokemon-showdown 0.11.11: hand-maintained (regulations/manual.json)\n      {\n        id: 'regmc',",
      '    regulations: [\n' +
        CONFIG_ENTRY_MD +
        "      // Reg M-C is not in pokemon-showdown 0.11.11: hand-maintained (regulations/manual.json)\n      {\n        id: 'regmc',",
    ).replace(
      "        format: '[Gen 9 Champions] VGC 2026 Reg M-C',\n        default: true,\n",
      "        format: '[Gen 9 Champions] VGC 2026 Reg M-C',\n",
    )
    expect(out).toBe(expected)
  })

  it('leaves exactly one default:true in the champions block and none in the regmc entry', () => {
    const out = editConfig(CONFIG, MD!)
    const block = championsBlock(out)
    expect(block.split('default: true').length - 1).toBe(1)
    expect(block.indexOf("id: 'regmd'")).toBeLessThan(block.indexOf("id: 'regmc'"))
    const mdEntry = block.slice(block.indexOf("id: 'regmd'"), block.indexOf("id: 'regmc'"))
    expect(mdEntry).not.toContain('usage')
    expect(block.slice(block.indexOf("id: 'regmc'"), block.indexOf("id: 'regmb'"))).toContain(
      'usage',
    )
  })

  it('chains two new regulations: the newest (regme) is the default and regmd loses it', () => {
    const [d, e] = MDE
    let out = editConfig(CONFIG, d!)
    out = editConfig(out, e!)
    const block = championsBlock(out)
    expect(block.indexOf("id: 'regme'")).toBeLessThan(block.indexOf("id: 'regmd'"))
    expect(block.indexOf("id: 'regmd'")).toBeLessThan(block.indexOf("id: 'regmc'"))
    const entries = block
      .split("        id: '")
      .slice(1)
      .map((s) => s.slice(0, s.indexOf("'")))
    expect(entries).toEqual(['regme', 'regmd', 'regmc', 'regmb', 'regma'])
    expect(block.split('default: true').length - 1).toBe(1)
    expect(block.indexOf('default: true')).toBeLessThan(block.indexOf("id: 'regmd'"))
  })

  it('refuses unexpected ids and formats (no quote injection into config.ts)', () => {
    expect(() => editConfig(CONFIG, { ...MD!, id: "regm'd" })).toThrow(
      'refusing to write unexpected regulation',
    )
    expect(() =>
      editConfig(CONFIG, { ...MD!, format: "[Gen 9 Champions] VGC 2026 Reg M-D', x: '" }),
    ).toThrow('refusing to write unexpected regulation')
  })

  it('throws when an anchor is missing (no partial result)', () => {
    expect(() =>
      editConfig(
        CONFIG.replace('    regulations: [\n      // Reg M-C', '    regs: [\n      // Reg M-C'),
        MD!,
      ),
    ).toThrow('anchor not found: config.ts: champions regulations: [')
    expect(() => editConfig(CONFIG.replace("id: 'champions',", "id: 'other',"), MD!)).toThrow(
      "anchor not found: config.ts: id: 'champions'",
    )
  })

  it('throws when the default marker count is not exactly one', () => {
    const twice = CONFIG.replace(
      "        id: 'regmb',",
      "        default: true,\n        id: 'regmb',",
    )
    expect(() => editConfig(twice, MD!)).toThrow('expected exactly one default: true')
  })
})

describe('editGenRegulations on the fixture genRegulations.ts', () => {
  it('inserts the regmd option at the top of champions', () => {
    const out = editGenRegulations(GEN_REG, MD!)
    expect(out).toBe(
      GEN_REG.replace(
        "  champions: [\n    { id: 'regmc'",
        "  champions: [\n    { id: 'regmd', en: 'Reg M-D', de: 'Reg. M-D' },\n    { id: 'regmc'",
      ),
    )
  })
  it('throws when the champions anchor is missing', () => {
    expect(() => editGenRegulations(GEN_REG.replace('  champions: [', '  champs: ['), MD!)).toThrow(
      'anchor not found: genRegulations.ts: champions: [',
    )
  })
})

describe('editManual on the fixture manual.json', () => {
  it('adds the regmd entry first with the expected key order and keeps everything else', async () => {
    const out = await editManual(MANUAL, [MD!], MANUAL_FILE)
    const before = JSON.parse(MANUAL) as {
      _doc: string
      gens: { champions: Record<string, unknown> }
    }
    const after = JSON.parse(out) as typeof before
    expect(Object.keys(after)).toEqual(['_doc', 'gens'])
    expect(after._doc).toBe(before._doc)
    expect(Object.keys(after.gens.champions)).toEqual(['regmd', 'regmc'])
    expect(Object.keys(after.gens.champions.regmd as object)).toEqual([
      'base',
      'verified',
      'source',
      'note',
      'addSpecies',
      'addItems',
      'learnsets',
    ])
    expect(after.gens.champions.regmc).toEqual(before.gens.champions.regmc)
    expect(after.gens.champions.regmd).toMatchObject({ base: 'regmc', verified: false })
    expect(after.gens.champions.regmd).not.toHaveProperty('usage')
  })

  it('output is prettier-clean with the repo config', async () => {
    const out = await editManual(MANUAL, [MD!], MANUAL_FILE)
    const opts = { ...(await prettier.resolveConfig(MANUAL_FILE)), parser: 'json' as const }
    expect(await prettier.format(out, opts)).toBe(out)
  })

  it('orders several new regulations newest first', async () => {
    const out = await editManual(MANUAL, MDE, MANUAL_FILE)
    const after = JSON.parse(out) as { gens: { champions: Record<string, unknown> } }
    expect(Object.keys(after.gens.champions)).toEqual(['regme', 'regmd', 'regmc'])
  })

  it('refuses when the id already exists in manual.json', async () => {
    const withMd = await editManual(MANUAL, [MD!], MANUAL_FILE)
    await expect(editManual(withMd, [MD!], MANUAL_FILE)).rejects.toThrow(
      'manual.json already has regmd',
    )
  })

  it('refuses a manual.json that is not prettier-clean (and does not rewrite it)', async () => {
    const compact = JSON.stringify(JSON.parse(MANUAL))
    await expect(editManual(compact, [MD!], MANUAL_FILE)).rejects.toThrow('not prettier-clean')
  })

  it('throws when gens.champions is missing', async () => {
    const noChamp = JSON.stringify({ _doc: 'x', gens: {} }, null, 2) + '\n'
    const formatted = await prettier.format(noChamp, { parser: 'json' })
    await expect(editManual(formatted, [MD!], MANUAL_FILE)).rejects.toThrow(
      'gens.champions not found',
    )
  })
})
