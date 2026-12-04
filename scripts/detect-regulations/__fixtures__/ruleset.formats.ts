// Fixture: M-D inherits bans through its ruleset ("Shared Champions Bans", which is a format of this
// file). "Flat Rules" and "VGC Timer" are plain rules, not formats, and must be ignored.
// The self-referencing shared format checks that cycles terminate. Text only, never evaluated.
export const Formats: unknown[] = [
  {
    name: '[Gen 9 Champions] VGC 2026 Reg M-A',
    mod: 'champions',
    ruleset: ['Standard GBU Mod'],
    banlist: ['Kyogre'],
  },
  {
    name: '[Gen 9 Champions] VGC 2026 Reg M-B',
    mod: 'champions',
    ruleset: ['Standard GBU Mod'],
    banlist: ['Groudon'],
  },
  {
    name: '[Gen 9 Champions] VGC 2026 Reg M-C',
    mod: 'champions',
    ruleset: ['Standard GBU Mod', 'Flat Rules', 'VGC Timer'],
    banlist: ['Cobalion', 'Cryogonal', 'Dondozo', 'Adrenaline Orb', 'Choice Band'],
  },
  {
    name: '[Gen 9 Champions] Shared Champions Bans',
    mod: 'champions',
    ruleset: ['Flat Rules', '[Gen 9 Champions] Shared Champions Bans'],
    banlist: ['Dondozo', 'Choice Band'],
  },
  {
    name: '[Gen 9 Champions] VGC 2026 Reg M-D',
    mod: 'champions',
    ruleset: [
      'Standard GBU Mod',
      'Flat Rules',
      'VGC Timer',
      '[Gen 9 Champions] Shared Champions Bans',
    ],
    banlist: ['Cryogonal'],
  },
]
