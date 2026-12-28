/**
 * Champions learnsets of the newest regulation from Showdown master (see learnsets.ts).
 *
 *   npm run sync:learnsets                       write the delta into regulations/manual.json
 *   npm run sync:learnsets -- --check            only compare; writes a gate result (anomaly on
 *                                                drift), for `check:data -- --merge`
 *   --ref <40-hex sha>   read data/mods/champions/learnsets.ts at this Showdown commit
 *                        (default: the latest commit that touched it)
 *   --file <path>        read a local copy instead (--ref then only labels it)
 *   --regulation <id>    regulation to write (default: the newest champions one in config.ts)
 *   --result <path>      gate result file (default .cache/learnsets/result.json)
 *
 * The delta is relative to the dex learnsets in src/data/generated/champions, so after writing run
 * `npm run build:data` (it may pull new moves into the dex) and then `--check` again: it must
 * report no drift. Network failures in --check are a note, never an error.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import prettier from 'prettier'
import { makeResult } from '../check-data/gates'
import type { Reason } from '../check-data/gates'
import { readConfigRegulations } from './apply'
import { CHAMPIONS_LEARNSETS_PATH, loadShowdownFile } from './fetch'
import { computeDelta, diffDeltas, normalizeDelta, parseShowdownLearnsets } from './learnsets'
import type { DexForDelta } from './learnsets'
import type { LearnsetDelta } from '../../src/data/types'

const ROOT = path.resolve(import.meta.dirname, '../..')
const MANUAL = path.join(ROOT, 'scripts/build-data/regulations/manual.json')
const GEN_DIR = path.join(ROOT, 'src/data/generated/champions')
const argv = process.argv.slice(2)
const flag = (n: string) => argv.includes(n)
const opt = (n: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined)
const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T

interface ManualJson {
  gens: Record<string, Record<string, { learnsets?: LearnsetDelta; learnsetsSource?: string }>>
}

function loadDex(): DexForDelta {
  const dex = readJson<{ species: { id: string; base?: string }[] }>(path.join(GEN_DIR, 'dex.json'))
  return {
    learnsets: readJson<Record<string, string[]>>(path.join(GEN_DIR, 'learnsets.json')),
    base: Object.fromEntries(dex.species.filter((s) => s.base).map((s) => [s.id, s.base!])),
  }
}

function regulationSpecies(id: string): string[] {
  const regs = readJson<{ regulations: { id: string; species: string[] }[] }>(
    path.join(GEN_DIR, 'regulations.json'),
  )
  const r = regs.regulations.find((x) => x.id === id)
  if (!r) throw new Error(`regulation ${id} is not in champions/regulations.json (run build:data)`)
  return r.species
}

function engineMoves(): Set<string> {
  const b = readJson<{ moves: [string, ...unknown[]][] }>(
    path.join(ROOT, 'src/bridge/generated/champions.json'),
  )
  return new Set(b.moves.map((e) => e[0]))
}

function writeResult(file: string, reasons: Reason[], notes: string[], metrics: object) {
  const result = makeResult({ reasons, notes, checks: [], metrics: { learnsets: metrics } })
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(result, null, 2) + '\n')
  console.log(`learnsets: ${result.status}`)
  for (const r of reasons) console.log(`  - ${r.level} ${r.code}: ${r.message}`)
  for (const n of notes) console.log(`  . ${n}`)
}

async function main() {
  const check = flag('--check')
  const resultFile = path.resolve(
    opt('--result') ?? path.join(ROOT, '.cache/learnsets/result.json'),
  )
  const configText = readFileSync(path.join(ROOT, 'scripts/build-data/config.ts'), 'utf8')
  const regId = opt('--regulation') ?? readConfigRegulations(configText)[0]?.id
  if (!regId) throw new Error('no champions regulation in config.ts')

  let src
  try {
    src = await loadShowdownFile(CHAMPIONS_LEARNSETS_PATH, {
      ref: opt('--ref'),
      file: opt('--file'),
    })
  } catch (e) {
    if (!check) throw e
    writeResult(resultFile, [], [`Champions learnset check unavailable: ${String(e)}`], {})
    return
  }
  const showdown = parseShowdownLearnsets(src.text)
  const dex = loadDex()
  const { delta, missing } = computeDelta(dex, showdown, regulationSpecies(regId), engineMoves())
  const next = normalizeDelta(delta)
  const manualText = readFileSync(MANUAL, 'utf8')
  const manual = readJson<ManualJson>(MANUAL)
  const entry = manual.gens.champions?.[regId]
  if (!entry) throw new Error(`manual.json has no gens.champions.${regId}`)
  const { changes } = diffDeltas(dex, entry.learnsets, next)
  const label = `smogon/pokemon-showdown ${src.sha} ${CHAMPIONS_LEARNSETS_PATH}`
  const notes = missing.length
    ? [`${regId}: Showdown has no learnset for ${missing.join(', ')} (left unchanged)`]
    : []
  if (showdown.inherit.length)
    notes.push(`inherit entries (additions only): ${showdown.inherit.join(', ')}`)
  const metrics = { regulation: regId, showdownSha: src.sha, changes: changes.length }

  if (check) {
    const shown = changes.slice(0, 40).join(', ')
    const reasons: Reason[] = changes.length
      ? [
          {
            level: 'anomaly',
            code: 'champions-learnsets-drift',
            message:
              `Showdown's Champions learnsets (${src.sha.slice(0, 10)}) differ from ${regId} in ` +
              `${changes.length} move(s): ${shown}${changes.length > 40 ? ', ...' : ''}. If Showdown ` +
              `now describes ${regId}, run "npm run sync:learnsets -- --ref ${src.sha}" and rebuild ` +
              `(docs/MAINTENANCE.md, "Champions learnsets"); if it already describes a newer ` +
              `regulation, add that regulation first.`,
          },
        ]
      : []
    writeResult(resultFile, reasons, notes, metrics)
    return
  }

  const json = JSON.parse(manualText) as ManualJson
  json.gens.champions![regId]!.learnsets = next
  json.gens.champions![regId]!.learnsetsSource = label
  const opts = { ...(await prettier.resolveConfig(MANUAL)), parser: 'json' as const }
  writeFileSync(MANUAL, await prettier.format(JSON.stringify(json), opts))
  console.log(
    `${regId}: ${Object.keys(next.add!).length} species with additions, ` +
      `${Object.keys(next.remove!).length} with removals; ${changes.length} effective change(s) ` +
      `vs the previous delta. Source: ${label}`,
  )
  for (const n of notes) console.log(`  . ${n}`)
  console.log(
    'Next: npm run build:data && npm run build:bridge && npm run sync:learnsets -- --check',
  )
}

main().catch((e) => {
  console.error(e)
  if (!flag('--check')) process.exit(1)
  // compare-only runs feed the weekly gate: a broken check (e.g. Showdown changed the file
  // format) needs a human, but must not abort the whole data refresh
  writeResult(
    path.resolve(opt('--result') ?? path.join(ROOT, '.cache/learnsets/result.json')),
    [
      {
        level: 'anomaly',
        code: 'champions-learnsets-check-failed',
        message: `Champions learnset check failed: ${String(e).slice(0, 300)}`,
      },
    ],
    [],
    {},
  )
})
