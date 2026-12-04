// Fixture: M-D with a rule-level ban and an unknown rule in its ruleset, plus a near-miss name.
// Text only, never evaluated.
export const Formats: unknown[] = [
  {
    name: '[Gen 9 Champions] VGC 2026 Reg M-A',
    mod: 'champions',
    ruleset: ['Flat Rules', 'VGC Timer'],
    banlist: ['Kyogre'],
  },
  {
    name: '[Gen 9 Champions] VGC 2026 Reg M-B',
    mod: 'champions',
    ruleset: ['Flat Rules', 'VGC Timer'],
    banlist: ['Groudon'],
  },
  {
    name: '[Gen 9 Champions] VGC 2026 Reg M-C',
    mod: 'champions',
    ruleset: ['Flat Rules', 'VGC Timer', 'Open Team Sheets'],
    banlist: ['Cobalion', 'Choice Band'],
  },
  {
    name: '[Gen 9 Champions] VGC 2026 Reg M-C (Bo3)',
    mod: 'champions',
    ruleset: ['[Gen 9 Champions] VGC 2026 Reg M-C', 'Best of = 3'],
  },
  {
    name: '[Gen 9 Champions] VGC 2026 Regulation M-X',
    mod: 'champions',
    ruleset: ['Flat Rules'],
  },
  {
    name: '[Gen 9 Champions] VGC 2026 Reg M-D',
    mod: 'champions',
    ruleset: ['Flat Rules', 'VGC Timer', '-Cobalion', 'Mystery Rule'],
    banlist: ['Choice Band'],
  },
]
