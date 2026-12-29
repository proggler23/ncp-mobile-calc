/**
 * Upstream parity gate (see parity.ts). In CI this fails on any difference to the original NCP
 * calculator that parity-accepted.json does not explain.
 *
 * With NCP_PARITY_RESULT=<file> (the weekly gate, `check:data`) it never fails; it writes a gate
 * result instead: unexplained differences are an anomaly (the refresh becomes a PR for review),
 * stale accepted entries a note.
 *
 * NCP_PARITY_WRITE=1 rewrites parity-accepted.json with the current differences (reasons kept, new
 * ones "TODO", which the reason test rejects until explained).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { movesForSpecies } from '../../src/bridge'
import { GEN_META } from '../../src/bridge/gens'
import type { BridgeMapFile, DataGenId } from '../../src/bridge/types'
import type { DexFile, RegulationsFile } from '../../src/data/types'
import { NO_REGULATION } from '../../src/data/types'
import { prepareLib } from '../../src/state/lib'
import { loadNcpData } from '../build-bridge/ncp-tables'
import { makeResult } from '../check-data/gates'
import {
  compareWithAccepted,
  describe as describeDiff,
  parseSetdex,
  setDiffs,
  valueDiffs,
  type AcceptedFile,
  type Diff,
} from './parity'

const ROOT = path.resolve(import.meta.dirname, '../..')
const json = <T>(rel: string): T => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8')) as T
const ACCEPTED = 'scripts/ncp-sync/parity-accepted.json'
/** NCP's curated set lists that are compared with our movepools. */
const SETS: Partial<Record<DataGenId, { file: string; variable: string }>> = {
  sv: { file: 'setdex_ncp-g9.js', variable: 'SETDEX_GEN9' },
  champions: { file: 'setdex_ncp-g10.js', variable: 'SETDEX_GEN10' },
}
const GENS = Object.values(GEN_META)

const RESULT = process.env.NCP_PARITY_RESULT

describe('upstream parity (NCP)', () => {
  const diffs: Diff[] = []

  beforeAll(async () => {
    for (const m of GENS) {
      const bridge = json<BridgeMapFile>(`src/bridge/generated/${m.id}.json`)
      const dex = json<DexFile>(`src/data/generated/${m.id}/dex.json`)
      const ncp = loadNcpData(m.engineGen)
      const nd = m.hasNatDex ? loadNcpData(m.engineGen, true) : undefined
      diffs.push(...valueDiffs(m.id, m.engineGen, bridge, dex, ncp, nd))
      const s = SETS[m.id]
      if (!s) continue
      await prepareLib(m.id)
      const regs = json<RegulationsFile>(`src/data/generated/${m.id}/regulations.json`)
      const ids = [NO_REGULATION, ...regs.regulations.map((r) => r.id)]
      // any regulation: a set may be from an older one
      const pool = (sp: string) =>
        new Set(ids.flatMap((regulation) => movesForSpecies(m.id, sp, { regulation }).moveIds))
      const text = readFileSync(path.join(ROOT, 'vendor/ncp/script_res', s.file), 'utf8')
      diffs.push(...setDiffs(m.id, parseSetdex(text, s.variable), bridge, pool))
    }
  }, 300_000)

  it('has no unexplained differences (parity-accepted.json)', () => {
    const accepted = json<AcceptedFile>(ACCEPTED)
    if (process.env.NCP_PARITY_WRITE) {
      // maintenance: record the current differences, keeping reasons; new ones need a reason
      const next: AcceptedFile = {}
      for (const d of [...diffs].sort((a, b) => a.key.localeCompare(b.key)))
        next[d.key] = { ncp: d.ncp, ours: d.ours, reason: accepted[d.key]?.reason ?? 'TODO' }
      writeFileSync(path.join(ROOT, ACCEPTED), JSON.stringify(next, null, 2) + '\n')
      return
    }
    const { unexplained, stale } = compareWithAccepted(diffs, accepted)
    if (RESULT) {
      const shown = unexplained.slice(0, 30).map(describeDiff)
      const result = makeResult({
        reasons: unexplained.length
          ? [
              {
                level: 'anomaly',
                code: 'ncp-parity',
                message:
                  `${unexplained.length} difference(s) to the original NCP calculator: ` +
                  `${shown.join('; ')}${unexplained.length > 30 ? '; ...' : ''}. Fix the data / ` +
                  `bridge, or explain them in ${ACCEPTED} (docs/MAINTENANCE.md, "Upstream parity").`,
              },
            ]
          : [],
        notes: stale.length
          ? [
              `Upstream parity: accepted differences that no longer occur (remove them from ${ACCEPTED}): ${stale.join(', ')}`,
            ]
          : [],
        checks: [{ name: 'upstream-parity', status: unexplained.length ? 'anomaly' : 'pass' }],
        metrics: { parity: { differences: diffs.length, unexplained: unexplained.length } },
      })
      mkdirSync(path.dirname(path.resolve(RESULT)), { recursive: true })
      writeFileSync(path.resolve(RESULT), JSON.stringify(result, null, 2) + '\n')
      return
    }
    expect(unexplained.map(describeDiff), 'not explained by parity-accepted.json').toEqual([])
    expect(stale, 'accepted differences that no longer occur').toEqual([])
  })

  it('every accepted difference has a reason', () => {
    for (const [k, a] of Object.entries(json<AcceptedFile>(ACCEPTED)))
      expect(a.reason === 'TODO' ? '' : a.reason.trim(), k).not.toBe('')
  })
})
