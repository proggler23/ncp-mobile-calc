// @vitest-environment node
// The usage-discovery notes and gates of check-data/index.ts. The CLI runs main() on import and
// has no exported helpers, so it is exercised as a process on a temporary copy of the repo (git
// initialised, so the HEAD baseline exists). Only sources.json and popular.json of the copy are
// edited, and restored from git between scenarios. The repo itself is not touched; no network.
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const ROOT = path.resolve(import.meta.dirname, '../..')
const TSX = path.join(ROOT, 'node_modules/tsx/dist/cli.mjs')
const SCENARIO_TIMEOUT = 180_000

let tmp: string
let outDir: string

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: tmp, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' })

type Json = {
  gens?: Record<string, Record<string, unknown>>
  regs?: Record<string, Record<string, unknown>>
}
const editJson = (rel: string, edit: (j: Json) => void) => {
  const file = path.join(tmp, rel)
  const j = JSON.parse(readFileSync(file, 'utf8')) as Json
  edit(j)
  writeFileSync(file, JSON.stringify(j, null, 2) + '\n')
}

interface Result {
  status: 'pass' | 'anomaly' | 'fail'
  reasons: { level: string; code: string; message: string }[]
  notes: string[]
}

/** Runs the check-data CLI on the copy (no bridge build, no full repo checks). */
function runGate(): { exitCode: number | null; result: Result; stderr: string } {
  rmSync(outDir, { recursive: true, force: true })
  const r = spawnSync(
    process.execPath,
    [TSX, 'scripts/check-data/index.ts', '--no-bridge', '--out', outDir],
    { cwd: tmp, encoding: 'utf8', timeout: SCENARIO_TIMEOUT - 10_000, maxBuffer: 1 << 28 },
  )
  const result = JSON.parse(readFileSync(path.join(outDir, 'result.json'), 'utf8')) as Result
  return { exitCode: r.status, result, stderr: r.stderr ?? '' }
}

beforeAll(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), 'ncp-usage-notes-'))
  outDir = path.join(tmp, 'out')
  cpSync(path.join(ROOT, 'scripts'), path.join(tmp, 'scripts'), { recursive: true })
  cpSync(path.join(ROOT, 'src'), path.join(tmp, 'src'), { recursive: true })
  cpSync(path.join(ROOT, 'package.json'), path.join(tmp, 'package.json'))
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(tmp, 'node_modules'), 'dir')
  writeFileSync(path.join(tmp, '.gitignore'), 'node_modules\n.cache\nout\n')
  git('init', '-q')
  git('add', '-A')
  git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'base')
}, 120_000)

afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true })
})

// Slow on purpose (~30 s): every scenario runs the real gate (schema validation of every gen,
// git baseline comparison) in a child process; kept in the suite because it is the only test
// of the check-data CLI's notes and gates. The scenarios do not depend on the committed data
// beyond the regulations of config.ts: they set their own preconditions.
// Scenarios share one copy: every test restores the copy from HEAD before editing it.
const restore = () => git('checkout', '--', '.')

describe('check-data usage notes (auto-discovery)', () => {
  it(
    'Reg M-D (auto, no popular entry, not unchecked) gives the pending note and passes the gate',
    () => {
      restore()
      // own precondition: independent of whether the committed data already has Reg M-D
      editJson('src/data/generated/champions/popular.json', (j) => {
        delete j.regs!.regmd
      })
      editJson('src/data/generated/sources.json', (j) => {
        j.gens!.champions!.popularPending = ['regmd']
        delete j.gens!.champions!.popularUnchecked
        delete j.gens!.champions!.popularFailed
      })
      const { exitCode, result } = runGate()
      expect(result.notes).toContain('champions/regmd: no Smogon usage stats yet (auto-discovery)')
      expect(result.notes.some((n) => n.includes('usage not checked'))).toBe(false)
      expect(result.notes.some((n) => n.includes('Usage discovery unavailable'))).toBe(false)
      expect(result.reasons.filter((r) => r.code === 'schema')).toEqual([])
      expect(result.status).not.toBe('fail')
      expect(exitCode).not.toBe(1)
    },
    SCENARIO_TIMEOUT,
  )

  it(
    'unchecked auto regulation (discovery failed, no committed entry) gives the unchecked note, not the pending one',
    () => {
      restore()
      editJson('src/data/generated/sources.json', (j) => {
        j.gens!.champions!.popularUnchecked = ['regmd']
      })
      const { result } = runGate()
      expect(result.notes).toContain('champions/regmd: usage not checked (discovery unavailable)')
      expect(result.notes.some((n) => n.includes('no Smogon usage stats yet'))).toBe(false)
      expect(result.status).not.toBe('fail')
    },
    SCENARIO_TIMEOUT,
  )

  it(
    'an auto regulation whose usage fetch failed gets the failed note, not the pending one',
    () => {
      restore()
      editJson('src/data/generated/champions/popular.json', (j) => {
        delete j.regs!.regmd
      })
      editJson('src/data/generated/sources.json', (j) => {
        j.gens!.champions!.popularFailed = [{ id: 'regmd', reason: 'GET x -> 503' }]
      })
      const { result } = runGate()
      expect(result.notes).toContain('champions/regmd: usage fetch failed (GET x -> 503)')
      expect(result.notes.some((n) => n.includes('no Smogon usage stats yet'))).toBe(false)
      expect(result.status).not.toBe('fail')
    },
    SCENARIO_TIMEOUT,
  )

  it(
    'setsThin entries produce a note without failing',
    () => {
      restore()
      editJson('src/data/generated/sources.json', (j) => {
        j.gens!.champions!.setsThin = [
          { format: 'gen9championsvgc2026regmd', month: '2026-11', battles: 40 },
        ]
      })
      const { result } = runGate()
      expect(result.notes).toContain(
        'champions/gen9championsvgc2026regmd: only 40 battles in 2026-11; not used for common sets (auto-discovery minimum)',
      )
      expect(result.status).not.toBe('fail')
    },
    SCENARIO_TIMEOUT,
  )

  it(
    'discovery error of a gen produces the "auto formats skipped" note without failing',
    () => {
      restore()
      editJson('src/data/generated/sources.json', (j) => {
        j.gens!.champions!.usageDiscoveryError = 'index down'
      })
      const { result } = runGate()
      expect(result.notes).toContain(
        'Usage discovery unavailable for champions; auto formats skipped (index down).',
      )
      expect(result.status).not.toBe('fail')
    },
    SCENARIO_TIMEOUT,
  )

  it(
    'an auto regulation that now has popular data gets no pending or unchecked note',
    () => {
      restore()
      editJson('src/data/generated/champions/popular.json', (j) => {
        j.regs!.regmd = { ...j.regs!.regmc, format: 'gen9championsvgc2026regmd' }
      })
      const { result } = runGate()
      expect(result.notes.some((n) => n.startsWith('champions/regmd:'))).toBe(false)
      expect(result.status).not.toBe('fail')
    },
    SCENARIO_TIMEOUT,
  )

  it(
    'an explicit usage regulation without a popular entry still fails the gate (schema)',
    () => {
      restore()
      editJson('src/data/generated/champions/popular.json', (j) => {
        delete j.regs!.regmc
      })
      const { exitCode, result } = runGate()
      expect(result.status).toBe('fail')
      expect(exitCode).toBe(1)
      expect(result.reasons).toContainEqual(
        expect.objectContaining({
          level: 'fail',
          code: 'schema',
          message: expect.stringContaining('regulation "regmc" (config.ts usage) is missing'),
        }),
      )
    },
    SCENARIO_TIMEOUT,
  )

  it(
    'popular data that disappears vs the committed snapshot fails the gate (popular-missing)',
    () => {
      restore()
      editJson('src/data/generated/champions/popular.json', (j) => {
        delete j.regs!.regmb
      })
      const { exitCode, result } = runGate()
      expect(result.status).toBe('fail')
      expect(exitCode).toBe(1)
      expect(result.reasons).toContainEqual(
        expect.objectContaining({
          level: 'fail',
          code: 'popular-missing',
          message: 'champions/regmb: popular data disappeared',
        }),
      )
    },
    SCENARIO_TIMEOUT,
  )

  it('the copy used by these tests was restored (sanity: fixtures are the committed ones)', () => {
    restore()
    expect(existsSync(path.join(tmp, 'src/data/generated/champions/popular.json'))).toBe(true)
    const pop = JSON.parse(
      readFileSync(path.join(tmp, 'src/data/generated/champions/popular.json'), 'utf8'),
    )
    expect(Object.keys(pop.regs)).toEqual(expect.arrayContaining(['regma', 'regmb', 'regmc']))
  })
})
