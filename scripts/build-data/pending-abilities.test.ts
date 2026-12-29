// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { applyPendingAbilities, type RawSpecies } from './dex-sources'

const sp = (id: string, abilities: string[], hiddenAbility?: string) =>
  ({ id, abilities, hiddenAbility }) as RawSpecies

describe('applyPendingAbilities', () => {
  it('replaces placeholder abilities and returns the ones the dex does not know', () => {
    const species = [
      sp('heatranmega', ['flashfire'], 'flamebody'),
      sp('tatsugiricurlymega', ['commander']),
    ]
    const added = applyPendingAbilities(species, (id) => id === 'watercompaction', {
      heatranmega: 'Water Compaction',
      tatsugiricurlymega: 'Special Order',
    })
    expect(species.map((s) => [s.abilities, s.hiddenAbility])).toEqual([
      [['watercompaction'], undefined],
      [['specialorder'], undefined],
    ])
    expect(added).toEqual([{ id: 'specialorder', name: 'Special Order' }])
  })
  it('fails once the Showdown release has caught up, so the entry gets removed', () => {
    expect(() =>
      applyPendingAbilities([sp('heatranmega', ['watercompaction'])], () => true, {
        heatranmega: 'Water Compaction',
      }),
    ).toThrow(/remove it/)
  })
})
