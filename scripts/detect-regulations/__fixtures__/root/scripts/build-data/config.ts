// Fixture copy of the anchors of scripts/build-data/config.ts that the detector edits.
// Keep the anchor structure (indentation, champions id line, regulations array) identical to the real
// file; index.test.ts checks that the real file still matches the same anchors.
export const GENS = [
  {
    id: 'champions',
    label: 'Pokemon Champions',
    source: { kind: 'ps', mod: 'champions', learnGen: '9' },
    regulations: [
      // Reg M-C is not in pokemon-showdown 0.11.11: hand-maintained (regulations/manual.json)
      {
        id: 'regmc',
        label: { en: 'Reg M-C', de: 'Reg. M-C' },
        format: '[Gen 9 Champions] VGC 2026 Reg M-C',
        default: true,
        usage: { id: 'gen9championsvgc2026regmc', months: ['2026-11', '2026-10', '2026-09'] },
      },
      {
        id: 'regmb',
        label: { en: 'Reg M-B', de: 'Reg. M-B' },
        format: '[Gen 9 Champions] VGC 2026 Reg M-B',
        usage: { id: 'gen9championsvgc2026regmb', months: ['2026-08', '2026-07', '2026-06'] },
      },
      {
        id: 'regma',
        label: { en: 'Reg M-A', de: 'Reg. M-A' },
        format: '[Gen 9 Champions] VGC 2026 Reg M-A',
        usage: { id: 'gen9championsvgc2026regma', months: ['2026-05', '2026-06', '2026-04'] },
      },
    ],
    vgc: [{ id: 'gen9championsvgc2026regmc', months: ['2026-10', '2026-09'] }],
    statPoints: true,
  },
]
