// @vitest-environment node
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

const HERE = import.meta.dirname
const REPO = path.resolve(HERE, '../..')
const CLI = path.join(HERE, 'index.ts')
const FIXTURES = path.join(HERE, '__fixtures__')
const SHA = 'abcdef1234567890abcdef1234567890abcdef12'
/** Committed minimal copies of the three edited files (independent of the live repo state). */
const FIXTURE_ROOT = path.join(FIXTURES, 'root')

/** Tracked files the detector edits; copied into a temp root for write-mode runs. */
const EDITED = [
  'scripts/build-data/config.ts',
  'scripts/build-data/regulations/manual.json',
  'src/state/genRegulations.ts',
]

const temps: string[] = []
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true })
})

/**
 * A temp copy of the three fixture files (same relative layout as the repo). The repo's .prettierrc
 * is copied too: manual.json is prettier-checked against the config found from its own location.
 */
function makeRoot(opts: { prettierrc?: boolean } = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'detect-regs-'))
  temps.push(dir)
  for (const rel of EDITED) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    copyFileSync(path.join(FIXTURE_ROOT, rel), path.join(dir, rel))
  }
  if (opts.prettierrc !== false)
    copyFileSync(path.join(REPO, '.prettierrc'), path.join(dir, '.prettierrc'))
  return dir
}

const snapshot = (root: string) =>
  Object.fromEntries(EDITED.map((rel) => [rel, readFileSync(path.join(root, rel), 'utf8')]))

function cli(args: string[]) {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], {
    cwd: REPO,
    encoding: 'utf8',
    timeout: 120_000,
  })
  return { code: r.status, stdout: r.stdout, stderr: r.stderr }
}

const formats = (name: string) => path.join(FIXTURES, `${name}.formats.ts`)
/** Args for a run against a temp root (never the real repo). */
const runArgs = (root: string, fixture: string, extra: string[] = []) => [
  '--root',
  root,
  '--formats-file',
  formats(fixture),
  '--ref',
  SHA,
  ...extra,
]

describe('detect-regulations CLI: dry run', () => {
  it('never writes, prints parseable JSON on stdout, and exits 0', () => {
    const root = makeRoot()
    const before = snapshot(root)
    const r = cli(runArgs(root, 'm-d', ['--dry-run']))
    expect(r.code).toBe(0)
    expect(snapshot(root)).toEqual(before)
    expect(r.stderr).not.toContain('added:')

    const report = JSON.parse(r.stdout) as Record<string, unknown>
    expect(Object.keys(report)).toEqual([
      'showdownSha',
      'dryRun',
      'currentRegulations',
      'newRegulations',
      'unresolved',
      'warnings',
    ])
    expect(report.showdownSha).toBe(SHA)
    expect(report.dryRun).toBe(true)
    expect(report.currentRegulations).toEqual(['regmc', 'regmb', 'regma'])
    expect(report.unresolved).toEqual([])
    expect(report.warnings).toEqual([])
    const [md] = report.newRegulations as Record<string, unknown>[]
    expect(report.newRegulations).toHaveLength(1)
    expect(Object.keys(md!)).toEqual([
      'id',
      'label',
      'format',
      'base',
      'baseFormat',
      'addSpecies',
      'addItems',
      'removeSpecies',
      'removeItems',
      'unresolved',
      'learnsetsRestated',
      'manualEntry',
    ])
    expect(md).toMatchObject({ id: 'regmd', base: 'regmc', removeSpecies: [], removeItems: [] })
    expect((md!.addSpecies as unknown[]).length).toBe(24)
    expect((md!.addItems as unknown[]).length).toBe(12)
    expect(md!.manualEntry).toMatchObject({
      base: 'regmc',
      verified: false,
      source: `smogon/pokemon-showdown ${SHA} config/formats.ts (auto-detected)`,
    })
  })

  it('--report writes the same JSON as stdout, and still changes nothing', () => {
    const root = makeRoot()
    const before = snapshot(root)
    const reportPath = path.join(root, 'report.json')
    const r = cli(runArgs(root, 'm-d', ['--dry-run', '--report', reportPath]))
    expect(r.code).toBe(0)
    expect(readFileSync(reportPath, 'utf8')).toBe(r.stdout)
    expect(snapshot(root)).toEqual(before)
  })

  it('dry run validates the anchors: a broken anchor fails (exit 1) and nothing is written', () => {
    const root = makeRoot()
    const genPath = path.join(root, EDITED[2]!)
    writeFileSync(genPath, readFileSync(genPath, 'utf8').replace('  champions: [', '  champs: ['))
    const before = snapshot(root)
    const r = cli(runArgs(root, 'm-d', ['--dry-run']))
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('anchor not found: genRegulations.ts')
    expect(snapshot(root)).toEqual(before)
  })

  it('reports warnings (ruleset entries, near-miss names) in the report and still exits 0', () => {
    const root = makeRoot()
    const r = cli(runArgs(root, 'warnings', ['--dry-run']))
    expect(r.code).toBe(0)
    const report = JSON.parse(r.stdout) as { warnings: string[]; newRegulations: unknown[] }
    expect(report.newRegulations).toHaveLength(1)
    expect(report.warnings).toEqual(
      expect.arrayContaining([
        expect.stringContaining('ruleset entries not understood: -Cobalion, Mystery Rule'),
        expect.stringContaining('looks like a regulation but is not recognized'),
      ]),
    )
  })

  it('says "no new regulations" on stderr and exits 0 when nothing is new', () => {
    const root = makeRoot()
    const before = snapshot(root)
    const r = cli(runArgs(root, 'no-new', ['--dry-run']))
    expect(r.code).toBe(0)
    expect(r.stderr).toContain('no new regulations')
    const report = JSON.parse(r.stdout) as { newRegulations: unknown[]; unresolved: unknown[] }
    expect(report.newRegulations).toEqual([])
    expect(report.unresolved).toEqual([])
    expect(snapshot(root)).toEqual(before)
  })
})

describe('detect-regulations CLI: unresolved banlist entries', () => {
  it('exits 1 without --allow-unresolved and writes nothing', () => {
    const root = makeRoot()
    const before = snapshot(root)
    const r = cli(runArgs(root, 'unknown-entry'))
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('unresolved banlist entries')
    expect(r.stderr).toContain('regmd: Fakemon Unknownus (fakemonunknownus)')
    const report = JSON.parse(r.stdout) as { unresolved: string[] }
    expect(report.unresolved).toEqual(['regmd: Fakemon Unknownus (fakemonunknownus)'])
    expect(snapshot(root)).toEqual(before)
  })

  it('with --allow-unresolved proceeds, writes, and keeps the unresolved entry out of the manual lists', () => {
    const root = makeRoot()
    const r = cli(runArgs(root, 'unknown-entry', ['--allow-unresolved']))
    expect(r.code).toBe(0)
    const manual = JSON.parse(readFileSync(path.join(root, EDITED[1]!), 'utf8')) as {
      gens: { champions: { regmd: { addSpecies: string[]; addItems: string[] } } }
    }
    expect(manual.gens.champions.regmd.addSpecies).toHaveLength(24)
    expect(manual.gens.champions.regmd.addSpecies).not.toContain('fakemonunknownus')
    expect(manual.gens.champions.regmd.addItems).toHaveLength(12)
    expect(readFileSync(path.join(root, EDITED[0]!), 'utf8')).toContain("id: 'regmd'")
  })
})

describe('detect-regulations CLI: write mode on temp copies', () => {
  it('adds regmd to config.ts (top, default), genRegulations.ts (top), and manual.json', () => {
    const root = makeRoot()
    const r = cli(runArgs(root, 'm-d'))
    expect(r.code).toBe(0)
    expect(r.stderr).toContain('added: regmd')

    const config = readFileSync(path.join(root, EDITED[0]!), 'utf8')
    const champ = config.slice(config.indexOf("id: 'champions',"))
    const regs = champ.slice(champ.indexOf('regulations: ['), champ.indexOf('    vgc: ['))
    expect(regs.indexOf("id: 'regmd'")).toBeLessThan(regs.indexOf("id: 'regmc'"))
    expect(regs).toContain(
      "{\n        id: 'regmd',\n        label: { en: 'Reg M-D', de: 'Reg. M-D' },\n        format: '[Gen 9 Champions] VGC 2026 Reg M-D',\n        default: true,\n      },",
    )
    expect(regs.split('default: true').length - 1).toBe(1)
    expect(regs.indexOf('default: true')).toBeLessThan(regs.indexOf("id: 'regmc'"))
    // regmc lost its default and keeps its usage
    const regmc = regs.slice(regs.indexOf("id: 'regmc'"), regs.indexOf("id: 'regmb'"))
    expect(regmc).not.toContain('default: true')
    expect(regmc).toContain('usage:')

    const gen = readFileSync(path.join(root, EDITED[2]!), 'utf8')
    expect(gen).toContain(
      "  champions: [\n    { id: 'regmd', en: 'Reg M-D', de: 'Reg. M-D' },\n    { id: 'regmc', en: 'Reg M-C', de: 'Reg. M-C' },",
    )

    const manual = readFileSync(path.join(root, EDITED[1]!), 'utf8')
    const parsed = JSON.parse(manual) as {
      gens: { champions: Record<string, Record<string, unknown>> }
    }
    expect(Object.keys(parsed.gens.champions)).toEqual(['regmd', 'regmc'])
    expect(Object.keys(parsed.gens.champions.regmd!)).toEqual([
      'base',
      'verified',
      'source',
      'note',
      'addSpecies',
      'addItems',
      'learnsets',
    ])
    expect(parsed.gens.champions.regmd).toMatchObject({ base: 'regmc', verified: false })
    expect(parsed.gens.champions.regmd).not.toHaveProperty('usage')
  })

  it('writes manual.json in the repo prettier style (same output as prettier with the repo config)', async () => {
    const root = makeRoot()
    expect(cli(runArgs(root, 'm-d')).code).toBe(0)
    const written = readFileSync(path.join(root, EDITED[1]!), 'utf8')
    const prettier = await import('prettier')
    const opts = {
      ...(await prettier.resolveConfig(path.join(REPO, EDITED[1]!))),
      parser: 'json' as const,
    }
    expect(await prettier.format(written, opts)).toBe(written)
  })

  it('chains M-D and M-E: both go to the top, newest default, base of M-E is M-D', () => {
    const root = makeRoot()
    expect(cli(runArgs(root, 'm-d-e')).code).toBe(0)
    const manual = JSON.parse(readFileSync(path.join(root, EDITED[1]!), 'utf8')) as {
      gens: {
        champions: Record<
          string,
          { base: string; removeSpecies?: string[]; removeItems?: string[] }
        >
      }
    }
    expect(Object.keys(manual.gens.champions)).toEqual(['regme', 'regmd', 'regmc'])
    expect(manual.gens.champions.regme!.base).toBe('regmd')
    expect(manual.gens.champions.regme!.removeSpecies).toEqual(['dondozo', 'tatsugiri'])
    expect(manual.gens.champions.regme!.removeItems).toEqual(['adrenalineorb'])
    expect(manual.gens.champions.regmd!.base).toBe('regmc')
    const gen = readFileSync(path.join(root, EDITED[2]!), 'utf8')
    expect(gen).toContain(
      "  champions: [\n    { id: 'regme', en: 'Reg M-E', de: 'Reg. M-E' },\n    { id: 'regmd', en: 'Reg M-D', de: 'Reg. M-D' },",
    )
  })

  it('a missing anchor throws and writes nothing (all three files stay byte-identical)', () => {
    const root = makeRoot()
    const configPath = path.join(root, EDITED[0]!)
    writeFileSync(
      configPath,
      readFileSync(configPath, 'utf8').replace("id: 'champions',", "id: 'champs',"),
    )
    const before = snapshot(root)
    const r = cli(runArgs(root, 'm-d'))
    expect(r.code).toBe(1)
    expect(r.stderr).toContain("detect-regulations: anchor not found: config.ts: id: 'champions'")
    expect(snapshot(root)).toEqual(before)
  })
})

describe('detect-regulations CLI: --root without the repo prettier config', () => {
  // manual.json is prettier-checked with the config resolved from its own path; when a --root copy
  // has no .prettierrc, editManual falls back to the repo's own config (so the repo-style file is
  // accepted and rewritten in the repo style). This test pins that fallback.
  it('still writes a --root copy that has no .prettierrc', () => {
    const root = makeRoot({ prettierrc: false })
    const r = cli(runArgs(root, 'm-d'))
    expect(r.stderr).not.toContain('not prettier-clean')
    expect(r.code).toBe(0)
  })
})

describe('detect-regulations CLI: argument and input errors', () => {
  it('rejects a non-SHA --ref without any network access or writes', () => {
    const root = makeRoot()
    const before = snapshot(root)
    const r = cli(['--root', root, '--formats-file', formats('m-d'), '--ref', 'main'])
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('--ref must be a full 40-character')
    expect(snapshot(root)).toEqual(before)
  })

  it('reports a missing --formats-file as an error (exit 1)', () => {
    const root = makeRoot()
    const r = cli(['--root', root, '--formats-file', path.join(root, 'missing.ts')])
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('detect-regulations:')
    expect(existsSync(path.join(root, 'missing.ts'))).toBe(false)
  })
})

describe('detect-regulations CLI: idempotence (second run after applying M-D)', () => {
  it('reads the regulations already present in --root config.ts (currentRegulations includes regmd)', () => {
    const root = makeRoot()
    expect(cli(runArgs(root, 'm-d')).code).toBe(0)
    const r = cli(runArgs(root, 'm-d', ['--dry-run']))
    expect((JSON.parse(r.stdout) as { currentRegulations: string[] }).currentRegulations).toEqual([
      'regmd',
      'regmc',
      'regmb',
      'regma',
    ])
  })

  it('a second run reports no new regulations and leaves every file byte-identical', () => {
    const root = makeRoot()
    expect(cli(runArgs(root, 'm-d')).code).toBe(0)
    const afterFirst = snapshot(root)
    const r = cli(runArgs(root, 'm-d'))
    expect(r.stderr).toContain('no new regulations')
    expect(r.code).toBe(0)
    expect(snapshot(root)).toEqual(afterFirst)
  })
})

describe('fixture root guard', () => {
  // The fixtures under __fixtures__/root must keep the anchors of the real files, otherwise the
  // CLI tests above would silently test a shape the real repo no longer has. No specific ids asserted.
  it('the real files still match the anchors the detector edits (and so do the fixtures)', async () => {
    const { readConfigRegulations, editConfig, editGenRegulations } = await import('./apply')
    const report = {
      id: 'regzz',
      label: { en: 'Reg Z-Z', de: 'Reg. Z-Z' },
      format: '[Gen 9 Champions] VGC 2026 Reg Z-Z',
      base: 'regzy',
    } as never
    for (const root of [REPO, FIXTURE_ROOT]) {
      const config = readFileSync(path.join(root, EDITED[0]!), 'utf8')
      expect(readConfigRegulations(config).length).toBeGreaterThan(0)
      expect(() => editConfig(config, report)).not.toThrow()
      const gen = readFileSync(path.join(root, EDITED[2]!), 'utf8')
      expect(() => editGenRegulations(gen, report)).not.toThrow()
      const manual = JSON.parse(readFileSync(path.join(root, EDITED[1]!), 'utf8')) as {
        gens: { champions: Record<string, unknown> }
      }
      expect(Object.keys(manual.gens.champions).length).toBeGreaterThan(0)
    }
  })
})
