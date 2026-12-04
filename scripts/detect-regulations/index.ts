/**
 * Detect new Pokemon Champions VGC regulations in Showdown's config/formats.ts and add them as
 * unverified manual regulations.
 *
 *   npm run detect:regulations -- --dry-run          report only, change nothing (anchors are still validated)
 *   npm run detect:regulations                       write config.ts, manual.json, genRegulations.ts
 *   options: --ref <sha>  --formats-file <path>  --report <path>  --allow-unresolved
 *            --root <dir> (repo root holding the files to edit; default: this repo)
 *   --ref must be a full 40-character lowercase hex commit SHA (default: latest commit touching
 *   config/formats.ts, fetched from GitHub; set GITHUB_TOKEN to avoid the anonymous rate limit).
 *   With --formats-file, --ref only labels the source.
 *
 * Report (JSON, stdout and --report; always written once formats.ts has been parsed, also when the
 * run then fails on unresolved entries): { showdownSha, dryRun, currentRegulations, newRegulations,
 * unresolved: string[], warnings: string[] }. Warnings never fail the run. Progress goes to stderr.
 *
 * Exit codes: 0 = ok (including "no new regulations" and dry runs); 1 = error (fetch/parse/anchor
 * failure, bad arguments) or unresolved banlist entries (unless --allow-unresolved).
 */
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { GENS } from '../build-data/config'
import { showdownApi } from '../build-data/dex-sources'
import { loadManual, parseManual } from '../build-data/regulations'
import { editConfig, readConfigRegulations, editGenRegulations, editManual } from './apply'
import { detect } from './detect'
import type { Classify } from './detect'
import { loadFormats } from './fetch'
import { findRegulations, nearMissWarnings, parseFormats } from './parse-formats'

const GEN = 'champions'
const REPO = path.resolve(import.meta.dirname, '../..')

function dexClassifier(): Classify {
  const cfg = GENS.find((g) => g.id === GEN)
  if (!cfg || cfg.source.kind !== 'ps') throw new Error('champions gen is not a Showdown mod')
  const dex = showdownApi().Dex.mod(cfg.source.mod)
  return (id) => {
    const s = dex.species.get(id).exists
    const i = dex.items.get(id).exists
    // Ambiguous ids are reported rather than guessed
    return s && !i ? 'species' : i && !s ? 'item' : 'unknown'
  }
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      'dry-run': { type: 'boolean', default: false },
      ref: { type: 'string' },
      'formats-file': { type: 'string' },
      report: { type: 'string' },
      'allow-unresolved': { type: 'boolean', default: false },
      root: { type: 'string' },
    },
    strict: true,
  })
  const root = values.root ? path.resolve(values.root) : REPO
  const configFile = path.join(root, 'scripts/build-data/config.ts')
  const manualFile = path.join(root, 'scripts/build-data/regulations/manual.json')
  const genRegFile = path.join(root, 'src/state/genRegulations.ts')

  const src = await loadFormats({ ref: values.ref, file: values['formats-file'] })
  const entries = parseFormats(src.text)
  const found = findRegulations(entries)
  const configText = await readFile(configFile, 'utf8')
  const current = readConfigRegulations(configText)
  const manual = values.root
    ? parseManual(JSON.parse(await readFile(manualFile, 'utf8')))
    : await loadManual()
  const { reports, warnings: detectWarnings } = detect({
    found,
    current,
    manual: manual.gens[GEN] ?? {},
    classify: dexClassifier(),
    sha: src.sha,
  })
  const warnings = [...nearMissWarnings(entries), ...detectWarnings]
  const unresolved = reports.flatMap((r) => r.unresolved.map((u) => `${r.id}: ${u}`))
  const dry = values['dry-run']
  const report = {
    showdownSha: src.sha,
    dryRun: dry,
    currentRegulations: current.map((r) => r.id),
    newRegulations: reports.map(({ manual: m, ...r }) => ({ ...r, manualEntry: m })),
    unresolved,
    warnings,
  }
  const json = JSON.stringify(report, null, 2) + '\n'
  if (values.report) await writeFile(values.report, json)
  process.stdout.write(json)

  for (const w of warnings) console.error(`warning: ${w}`)
  if (!reports.length) {
    console.error('no new regulations')
    return 0
  }
  if (unresolved.length && !values['allow-unresolved']) {
    console.error(`unresolved banlist entries (not in the pinned dex): ${unresolved.join('; ')}`)
    return 1
  }

  // Compute all edits first (also in dry-run, to validate the anchors; results are discarded in
  // dry-run); write only when every anchor matched.
  let config = configText
  let genReg = await readFile(genRegFile, 'utf8')
  for (const r of reports) {
    config = editConfig(config, r)
    genReg = editGenRegulations(genReg, r)
  }
  const manualText = await editManual(await readFile(manualFile, 'utf8'), reports, manualFile)
  if (dry) return 0
  await writeFile(configFile, config)
  await writeFile(genRegFile, genReg)
  await writeFile(manualFile, manualText)
  console.error(`added: ${reports.map((r) => r.id).join(', ')}`)
  return 0
}

main().then(
  (code) => {
    process.exitCode = code
  },
  (e: unknown) => {
    console.error(`detect-regulations: ${e instanceof Error ? e.message : String(e)}`)
    process.exitCode = 1
  },
)
