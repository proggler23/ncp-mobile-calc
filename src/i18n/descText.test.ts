import { beforeAll, describe, expect, it } from 'vitest'
import { fromEngineGen, GEN_DATA_IDS } from '../bridge/gens'
import { calculate, prepare, type CalcInput, type GenId } from '../engine'
import { nameLookup } from '../features/matchup/ko'
import { prepareLib } from '../state/lib'
import { translateDescription } from './descText'
import type { NameLookup } from './koText'

const DE: Record<string, string> = {
  'species:Garchomp': 'Knakrack',
  'species:Incineroar': 'Fuegro',
  'species:Kingambit': 'Gladimperio',
  'moves:Earthquake': 'Erdbeben',
  'moves:Max Quake': 'Dyna-Erdstoß',
  'moves:Reflect': 'Reflektor',
  'moves:Grassy Terrain': 'Grasfeld',
  'moves:Helping Hand': 'Rechte Hand',
  'items:Choice Band': 'Wahlband',
  'abilities:Rough Skin': 'Rauhaut',
  'abilities:Supreme Overlord': 'Feldherr',
  'abilities:Sword of Ruin': 'Unheilsschwert',
}
const fake: NameLookup = (kind, n) => DE[`${kind}:${n}`]
const EQ = '252+ Atk Choice Band Garchomp Earthquake vs. 4 HP  / 0 Def Incineroar'
const base = {
  attackEVs: '252+ Atk',
  attackerItem: 'Choice Band',
  attackerName: 'Garchomp',
  moveName: 'Earthquake',
  HPEVs: '4 HP ',
  defenseEVs: '0 Def',
  defenderName: 'Incineroar',
}
const de = (p: Record<string, string | number | boolean>) =>
  translateDescription(EQ, { ...base, ...p }, 'de', fake)

describe('translateDescription', () => {
  it('keeps NCP text for English and when the fields are missing', () => {
    expect(translateDescription(EQ, base, 'en', fake)).toBe(EQ)
    expect(translateDescription(EQ, undefined, 'de', fake)).toBe(EQ)
  })

  it('renders the fields in NCP order with German names and stats', () => {
    expect(de({})).toBe('252+ Ang Wahlband Knakrack Erdbeben gegen 4 KP / 0 Vert Fuegro')
    expect(
      de({
        attackBoost: 2,
        defenseBoost: -1,
        isHelpingHand: true,
        moveBP: 97.5,
        moveType: 'Ground',
        weather: 'Sand',
        terrain: 'Grassy',
        isReflect: true,
        isCritical: true,
        defenderAbility: 'Rough Skin',
      }),
    ).toBe(
      '+2 252+ Ang Wahlband Knakrack Rechte Hand Erdbeben (Stärke 97,5, Boden) gegen -1 4 KP / ' +
        '0 Vert Rauhaut Fuegro bei Sandsturm und Grasfeld durch Reflektor bei Volltreffer',
    )
  })

  it('handles abilities with values, Ruin abilities and Max moves', () => {
    expect(
      de({
        attackerName: 'Kingambit',
        attackerItem: '',
        attackerAbility: 'Supreme Overlord (3 allies down)',
        ruinSwordBeads: 'Sword',
        moveName: 'Max Quake (130 BP)',
        defenseEVs: '0 Def 30 IV',
      }),
    ).toBe(
      '252+ Ang Feldherr (3 Verbündete besiegt) Unheilsschwert Gladimperio Dyna-Erdstoß ' +
        '(Stärke 130) gegen 4 KP / 0 Vert 30 IVs Fuegro',
    )
  })

  it('falls back to the English text for unknown fields, names or formats', () => {
    expect(de({ brandNewFlag: true })).toBe(EQ)
    expect(de({ attackerItem: 'Mystery Orb' })).toBe(EQ)
    expect(de({ attackEVs: '252 Atk (custom)' })).toBe(EQ)
    expect(de({ weather: 'Fog' })).toBe(EQ)
    // falsy fields are not rendered, as in NCP
    expect(de({ brandNewFlag: false, attackerTera: false })).not.toBe(EQ)
  })
})

// Every description of the golden scenarios must translate completely with the real German names:
// a field or value format NCP adds upstream fails here after an NCP sync.
const goldenFiles = import.meta.glob<{ gen: GenId; scenarios: { input: CalcInput }[] }>(
  '../engine/__golden__/gen-*.json',
  { eager: true, import: 'default' },
)

describe('golden descriptions', () => {
  beforeAll(async () => {
    for (const g of GEN_DATA_IDS) await prepareLib(g)
    for (const f of Object.values(goldenFiles)) await prepare(f.gen)
  }, 120_000)

  it('all translate to German', () => {
    const untranslated = new Set<string>()
    let n = 0
    for (const f of Object.values(goldenFiles)) {
      const names = nameLookup(fromEngineGen(f.gen), 'de')
      for (const s of f.scenarios) {
        const r = calculate(s.input)
        for (const m of [...r.moves, ...r.reverseMoves]) {
          if (m.move === '(No Move)') continue
          n++
          if (
            translateDescription(m.description, m.descriptionParts, 'de', names) === m.description
          )
            untranslated.add(`gen ${f.gen}: ${m.description}`)
        }
      }
    }
    expect(n).toBeGreaterThan(1000)
    expect([...untranslated]).toEqual([])
  })
})
