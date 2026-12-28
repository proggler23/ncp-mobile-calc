/**
 * Engine input inventory: every DOM element the vendored NCP scripts read through jQuery
 * (`$("#reflectL")`, `.find(".move-bp")`, `input:radio[name='format']`, ...).
 *
 * The adapter (src/engine/adapter.ts) has to fill each input the engine uses for a calculation;
 * anything it does not fill silently stays at its default (unchecked / empty). When upstream adds
 * a new button (e.g. "Single Target" or "Flash Fire Boost" in 2026-12), the only trace in the
 * vendored files is a new selector here. So every selector must be classified below, and
 * `npm run ncp:sync` reports unclassified ones as an anomaly that needs a manual decision:
 * implement it (adapter + UI, then list it under `ADAPTER`) or list it under `IGNORED`.
 *
 * Pure module (no fs); unit tested in engine-inputs.test.ts against the current vendor/ncp.
 */
import type { Reason } from '../check-data/gates'

/**
 * Inputs src/engine fills (adapter.ts / sandbox). Ids with an `L`/`R` variant are listed once
 * as `#base` + `L/R` (`#reflectL/R`).
 */
export const ADAPTER: readonly string[] = [
  // field
  '#douswitch', '#gravity', '#neutralizingGas', 'name=format', 'name=weather', 'name=gscWeather',
  'name=terrain', '#fairy-aura', '#dark-aura', '#aura-break', '#tablets-of-ruin',
  '#vessel-of-ruin', '#sword-of-ruin', '#beads-of-ruin',
  // sides
  '#reflectL/R', '#lightScreenL/R', '#auroraVeilL/R', '#helpingHandL/R', '#friendGuardL/R',
  '#tailwindL/R', '#protectL/R', '#srL/R', '#foresightL/R', '#gMaxFieldL/R', '#flowerGiftL/R',
  '#steelySpiritL/R', '#powerSpotL/R', '#batteryL/R', '#saltCureL/R', '#swampL/R', '#seaFireL/R',
  '#redItemL/R', '#blueItemL/R', '#chargeL/R', '#leechSeedL/R', '#ingrainL/R', '#curseL/R',
  '#bindingL/R', '#aquaRingL/R', '#nightmareL/R', '#weakL/R', '#evoL/R', '#clangL/R',
  '#tatsuL/R', '#singleTargetL/R', '#flashFireChampsL/R', '#gscSpikesL/R', 'name=spikesL/R',
  // Pokemon panels
  '#p1', '#p2', '.set-selector', '.forme', '.type1', '.type2', '.weight', '.level', '.base',
  '.evs', '.ivs', '.avs', '.sps', '.dvs', '.boost', '.total', '.nature', '.friendship',
  '.ability', '.abilityToggle', '.ability-supreme', '.ability-rivalry', '.ability-advanced',
  '.ability-proto-quark', '.item', '.status', '.toxic-counter', '.tera-type', '.tera', '.max',
  '.gmax', '.glaive-rush', '.transform', '.percent-hp', '.current-hp', '.hp', '.at', '.df',
  '.sa', '.sd', '.sp', '.sl',
  // moves
  '.move1', '.move2', '.move3', '.move4', '.move-selector', '.move-bp', '.move-type',
  '.move-cat', '.move-crit', '.move-hits', '.move-z', '.move-double', '.move-pledge',
  '.move-linearAddedBP', '.move-opponent', '.move-stellar', '.move-plus',
] // prettier-ignore

/** Inputs the engine reads that we knowingly leave at their default (reason in the comment). */
export const IGNORED: readonly string[] = [
  // result / status output the original page writes into (we read the result objects instead)
  '#mainResult', '#damageValues', '#customModValues', '#cooldownText', '#resultHeaderL/R',
  '#toast', '#toge', '.result-move', '.title-text', '.hp-bar', '.max-hp', '.ev-total', '.ev-left',
  '.min-atk', '.min-spe', '.min-atk-spe', '.max-ivs', '.p1-speed-mods', '.p2-speed-mods',
  // custom modifiers for mechanics testing (#cMod), not a player feature
  '#cMod', '#overflow', '.custom-mods-group',
  // generation / format switches: configured via api.configureGen, not via the DOM
  '#gen', '#gen10', '#singles', '#doubles', '.gen', '.gen-specific', '.g', '.natdex-specific',
  '.n', '.independent-field', '.terrain-trigger',
  // only reset by the page (no calc effect) / defaults the reset writes
  '#gMaxHazardL/R', '#clear', '#gscClear', '#noterrain', '#spikesL0', '#spikesR0',
  '#temp-fairyaura',
  // set / team management, sidebars and page chrome
  '.poke-info', '.panel-body', '.info-group', '.setCalc', '.addsc', '.editsc', '.delset',
  '.team-selector', '.sidebarMon', '.sidebarAdd', '.locked-move', '.gmax-icon', '.double-btn',
  '.stellar-btn', '.calc-trigger', '.hidden-power', '.hidden-power-type', '.move',
] // prettier-ignore

/** String literals of a JS source (single / double quotes; template literals are skipped). */
function stringLiterals(src: string): string[] {
  const out: string[] = []
  for (const m of src.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'/g))
    out.push(m[1] ?? m[2] ?? '')
  return out
}

/** Selector-looking literal followed by a jQuery call: `$("…")`, `.find("…")`, `.closest("…")`. */
const SELECTOR_CALL =
  /(?:\$|\.(?:find|closest|children|siblings|parents?|is|filter|not|next|prev|has))\(\s*("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')/g

/** Inputs (ids, classes, radio / checkbox names) referenced by jQuery selectors in `src`. */
export function extractEngineInputs(src: string): Set<string> {
  const out = new Set<string>()
  for (const m of src.matchAll(SELECTOR_CALL)) {
    const lit = stringLiterals(m[1]!)[0] ?? ''
    if (lit.startsWith('<')) continue // HTML snippet
    // attribute selectors first, then strip them so `[id='x']` is not read as a class
    for (const a of lit.matchAll(/\[(id|name)=['"]?([\w-]+)['"]?\]/g))
      out.add(a[1] === 'id' ? `#${a[2]}` : `name=${a[2]}`)
    const rest = lit.replace(/\[[^\]]*\]?/g, ' ').replace(/:[\w-]+(\([^)]*\))?/g, ' ')
    for (const t of rest.matchAll(/([#.])([A-Za-z][\w-]*)/g)) out.add(`${t[1]}${t[2]}`)
  }
  return out
}

/** Fold `#xL` + `#xR` (and `name=xL` + `name=xR`) into `#xL/R`. */
export function foldSides(refs: Iterable<string>): Set<string> {
  const all = new Set(refs)
  const out = new Set<string>()
  for (const r of all) {
    const m = /^(.+)([LR])$/.exec(r)
    if (m && all.has(m[1] + (m[2] === 'L' ? 'R' : 'L'))) out.add(`${m[1]}L/R`)
    else out.add(r)
  }
  return out
}

export interface InputReport {
  reasons: Reason[]
  /** engine inputs found in no list */
  unknown: string[]
  /** listed inputs the engine no longer reads (informational) */
  gone: string[]
}

/** Classify the inputs of the given engine sources (file name -> source). */
export function analyzeEngineInputs(
  sources: Record<string, string>,
  known: { adapter: readonly string[]; ignored: readonly string[] } = {
    adapter: ADAPTER,
    ignored: IGNORED,
  },
): InputReport {
  const perFile = Object.entries(sources).map(
    ([file, src]) => [file.split('/').pop()!, extractEngineInputs(src)] as const,
  )
  const found = foldSides(perFile.flatMap(([, refs]) => [...refs]))
  const where = new Map<string, Set<string>>()
  for (const [file, refs] of perFile) {
    for (const r of refs) {
      const key = found.has(r) ? r : `${r.slice(0, -1)}L/R`
      if (!where.has(key)) where.set(key, new Set())
      where.get(key)!.add(file)
    }
  }
  const listed = new Set([...known.adapter, ...known.ignored])
  const unknown = [...found].filter((r) => !listed.has(r)).sort()
  const gone = [...listed].filter((r) => !found.has(r)).sort()
  const reasons: Reason[] = unknown.length
    ? [
        {
          level: 'anomaly',
          code: 'ncp-new-engine-input',
          message:
            `the NCP engine reads ${unknown.length} input(s) we neither fill nor ignore, probably a new ` +
            `button/option upstream (implement it in src/engine/adapter.ts + UI, or list it in ` +
            `scripts/ncp-sync/engine-inputs.ts): ` +
            unknown.map((u) => `${u} (${[...(where.get(u) ?? [])].join(', ')})`).join('; '),
        },
      ]
    : []
  return { reasons, unknown, gone }
}
