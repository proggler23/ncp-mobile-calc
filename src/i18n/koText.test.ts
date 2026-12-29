import { beforeAll, describe, expect, it } from 'vitest'
import { fromEngineGen, GEN_DATA_IDS } from '../bridge/gens'
import type { EngineGenId } from '../bridge/types'
import { nameLookup } from '../features/matchup/ko'
import { prepareLib } from '../state/lib'
import { translateKo, type NameLookup } from './koText'

const DE: Record<string, string> = {
  'moves:Stealth Rock': 'Tarnsteine',
  'moves:Spikes': 'Stachler',
  'moves:Grassy Terrain': 'Grasfeld',
  'moves:Salt Cure': 'Salzkur',
  'moves:Curse': 'Fluch',
  'items:Leftovers': 'Überreste',
  'items:Sitrus Berry': 'Tsitrubeere',
  'abilities:Ripen': 'Reifung',
  'abilities:Rain Dish': 'Regengenuss',
}
const fake: NameLookup = (kind, n) => DE[`${kind}:${n}`]
const de = (s: string) => translateKo(s, 'de', fake)

describe('translateKo', () => {
  it('leaves English untouched', () => {
    expect(translateKo('guaranteed 2HKO after Leftovers recovery', 'en', fake)).toBe(
      'guaranteed 2HKO after Leftovers recovery',
    )
  })

  it('translates the fixed sentences', () => {
    expect(de("It's a status move, it won't deal damage.")).toBe(
      'Status-Attacke, richtet keinen Schaden an.',
    )
    expect(de('No damage for you')).toBe('Kein Schaden')
  })

  it('translates KO chances with German numbers', () => {
    expect(de('guaranteed OHKO')).toBe('sicherer OHKO')
    expect(de('possible 3HKO')).toBe('möglicher 3HKO')
    expect(de('75.39% chance to 2HKO')).toBe('75,39\u00a0% Chance auf 2HKO')
    expect(de('<0.01% chance to OHKO')).toBe('<0,01\u00a0% Chance auf OHKO')
  })

  it('translates "after" lists of one, two and more effects', () => {
    expect(de('guaranteed 2HKO after Leftovers recovery')).toBe(
      'sicherer 2HKO nach Heilung durch Überreste',
    )
    expect(de('possible 3HKO after Stealth Rock and hail damage')).toBe(
      'möglicher 3HKO nach Tarnsteine und Hagelschaden',
    )
    expect(
      de('guaranteed 3HKO after 2 layers of Spikes, Grassy Terrain recovery, and burn damage'),
    ).toBe('sicherer 3HKO nach 2 Lagen Stachler, Heilung durch Grasfeld und Verbrennungsschaden')
  })

  it('translates name-based phrases', () => {
    expect(de('guaranteed 2HKO after 1 layer of Spikes')).toBe('sicherer 2HKO nach 1 Lage Stachler')
    expect(de('guaranteed 2HKO after extra Salt Cure damage')).toBe(
      'sicherer 2HKO nach erhöhtem Schaden durch Salzkur',
    )
    expect(de('guaranteed 2HKO after Ripen Sitrus Berry recovery')).toBe(
      'sicherer 2HKO nach Heilung durch Tsitrubeere (Reifung)',
    )
    expect(de('guaranteed 4HKO after ghost Curse')).toBe('sicherer 4HKO nach Fluch (Geist)')
    expect(de('possible 4HKO after Rain Dish recovery')).toBe(
      'möglicher 4HKO nach Heilung durch Regengenuss',
    )
  })

  it('falls back to the whole English text for anything unknown', () => {
    expect(de('guaranteed 2HKO after Mystery Orb recovery')).toBe(
      'guaranteed 2HKO after Mystery Orb recovery',
    )
    expect(de('a brand new sentence upstream')).toBe('a brand new sentence upstream')
  })
})

// Every KO text the original NCP produced for the golden scenarios must translate completely with
// the real German name tables. A new upstream phrase makes this fail after an NCP sync (the
// goldens are re-captured), instead of silently showing English.
const goldenFiles = import.meta.glob<{
  gen: EngineGenId
  scenarios: { expected: Record<'moves' | 'reverseMoves', { koChanceText: string }[]> }[]
}>('../engine/__golden__/gen-*.json', { eager: true, import: 'default' })

describe('golden KO texts', () => {
  beforeAll(async () => {
    for (const g of GEN_DATA_IDS) await prepareLib(g)
  }, 120_000)

  it('all translate to German', () => {
    const untranslated = new Set<string>()
    let n = 0
    for (const f of Object.values(goldenFiles)) {
      const names = nameLookup(fromEngineGen(f.gen), 'de')
      for (const s of f.scenarios)
        for (const m of [...s.expected.moves, ...s.expected.reverseMoves]) {
          n++
          if (translateKo(m.koChanceText, 'de', names) === m.koChanceText)
            untranslated.add(`gen ${f.gen}: ${m.koChanceText}`)
        }
    }
    expect(n).toBeGreaterThan(1000)
    expect([...untranslated]).toEqual([])
  })
})
