/**
 * Parser fixture for parse-formats.ts. This file is read as TEXT by the detector; it must never be
 * imported or evaluated. The side effect below and the process.exit() in onBegin() are tripwires:
 * a parser that evaluated this file would set the global flag (or exit the process).
 */
// The commented-out header below must not be taken for the real declaration:
// export const Formats: unknown[] = [
/*
export const Formats = [
  { name: "[Gen 9 Champions] VGC 2026 Reg M-Z", ruleset: [], banlist: ["Cobalion"] },
]
*/

;(globalThis as Record<string, unknown>).__DETECT_REGULATIONS_FIXTURE_EVALUATED__ = true

export const Formats: unknown[] = [
  { section: 'VGC 2026 [Gen 9 Champions] Regulation M' },
  {
    name: '[Gen 9 Champions] VGC 2026 Reg M-C',
    mod: 'champions',
    ruleset: ['Standard GBU Mod', 'Flat Rules', 'VGC Timer'],
    banlist: [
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
      // a comment inside a banlist array is not an element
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
    ],
    onBegin() {
      // Never executed by the detector. Calling it would kill the test process.
      process.exit(1)
    },
    onValidateTeam(team: unknown[]) {
      if (team.length > 6) throw new Error(`too big: ${'}'} [ { ` + `${team.length}`)
      return undefined
    },
    desc: `Pool ${['a', '}', ']'].join(', ')} with [brackets] and {braces} in "text"`,
    searchShow: false,
  },
  {
    name: '[Gen 9 Champions] VGC 2026 Reg M-C (Bo3)',
    mod: 'champions',
    ruleset: ['[Gen 9 Champions] VGC 2026 Reg M-C'],
    bestOf: 3,
  },
  {
    name: '[Gen 9 Champions] BSS Reg M-D',
    mod: 'champions',
    ruleset: ['Standard GBU Mod'],
    banlist: ['Dondozo'],
  },
  /* block comment between entries, containing { name: "[Gen 9 Champions] VGC 2026 Reg M-Y" } */
  {
    name: '[Gen 9 Champions] VGC 2026 Reg M-D',
    mod: 'champions',
    ruleset: ['Standard GBU Mod', 'Flat Rules', 'VGC Timer'],
    onBegin() {
      process.exit(1)
    },
  },
]
