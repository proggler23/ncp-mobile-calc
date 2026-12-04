/**
 * Deterministic textual edits of config.ts, src/state/genRegulations.ts and manual.json. Every
 * anchor must be found exactly as expected, otherwise the edit throws (nothing is written).
 */
import path from 'node:path'
import prettier from 'prettier'
import type { ManualEntry, RegulationReport } from './detect'
import { REG_NAME } from './parse-formats'

const REPO = path.resolve(import.meta.dirname, '../..')
const SAFE_ID = /^reg[a-z]{2}$/

function check(r: RegulationReport): void {
  if (!SAFE_ID.test(r.id) || !SAFE_ID.test(r.base) || !REG_NAME.test(r.format))
    throw new Error(`refusing to write unexpected regulation ${r.id} / ${r.format}`)
}

function once(text: string, anchor: string, what: string, from = 0): number {
  const i = text.indexOf(anchor, from)
  if (i < 0) throw new Error(`anchor not found: ${what}`)
  return i
}

/** The champions regulations block of config.ts: [gen index, block start, block end]. */
function championsBlock(text: string): [number, number] {
  const gen = once(text, "id: 'champions',", "config.ts: id: 'champions'")
  const open = '    regulations: [\n'
  const start = once(text, open, 'config.ts: champions regulations: [', gen) + open.length
  const end = once(text, '\n    ],\n', 'config.ts: end of champions regulations', start)
  return [start, end]
}

/** Regulations (newest first) listed in the champions block of the given config.ts text. */
export function readConfigRegulations(text: string): { id: string; format?: string }[] {
  const [start, end] = championsBlock(text)
  const out: { id: string; format?: string }[] = []
  for (const line of text.slice(start, end).split('\n')) {
    const id = /^ {8}id: '([^']+)',$/.exec(line)
    if (id) out.push({ id: id[1]! })
    const format = /^ {8}format: '([^']+)',$/.exec(line)
    if (format && out.length) out[out.length - 1]!.format = format[1]!
  }
  if (!out.length) throw new Error('config.ts: no champions regulations found')
  return out
}

/** Insert the entry at the top of champions.regulations and move `default: true` to it. */
export function editConfig(text: string, r: RegulationReport): string {
  check(r)
  const [start, end] = championsBlock(text)
  let block = text.slice(start, end)
  const dflt = '        default: true,\n'
  if (block.split(dflt).length !== 2)
    throw new Error('config.ts: expected exactly one default: true in champions regulations')
  block = block.replace(dflt, '')
  const entry =
    `      {\n        id: '${r.id}',\n` +
    `        label: { en: '${r.label.en}', de: '${r.label.de}' },\n` +
    `        format: '${r.format}',\n        default: true,\n      },\n`
  return text.slice(0, start) + entry + block + text.slice(end)
}

export function editGenRegulations(text: string, r: RegulationReport): string {
  check(r)
  const open = '  champions: [\n'
  const start = once(text, open, 'genRegulations.ts: champions: [') + open.length
  const line = `    { id: '${r.id}', en: '${r.label.en}', de: '${r.label.de}' },\n`
  return text.slice(0, start) + line + text.slice(start)
}

/** Add entries (newest first) at the top of gens.champions; result is prettier-formatted. */
export async function editManual(
  text: string,
  reports: RegulationReport[],
  file: string,
): Promise<string> {
  // Style of the target's own .prettierrc if any, else the repo's (a --root copy may lack one)
  const found =
    (await prettier.resolveConfig(file)) ??
    (await prettier.resolveConfig(path.join(REPO, 'scripts/build-data/regulations/manual.json')))
  const opts = { ...found, parser: 'json' as const }
  if ((await prettier.format(text, opts)) !== text)
    throw new Error('manual.json is not prettier-clean; refusing to rewrite it')
  const json = JSON.parse(text) as { gens: Record<string, Record<string, unknown>> }
  const champ = json.gens.champions
  if (!champ) throw new Error('manual.json: gens.champions not found')
  const fresh: Record<string, ManualEntry> = {}
  for (const r of [...reports].reverse()) {
    check(r)
    if (r.id in champ) throw new Error(`manual.json already has ${r.id}`)
    fresh[r.id] = r.manual
  }
  json.gens.champions = { ...fresh, ...champ }
  return prettier.format(JSON.stringify(json), opts)
}
