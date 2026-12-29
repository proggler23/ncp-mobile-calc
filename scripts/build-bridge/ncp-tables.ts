/**
 * Evaluates the vendored NCP data scripts under Node (via the engine's sandbox loader, with files
 * read from disk instead of Vite `?raw` imports) and returns the entity name tables per gen.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { FormState } from '../../src/engine/sandbox/jquery-stub'
import { createSandbox, type SandboxApi } from '../../src/engine/sandbox/loader'

const RES = path.resolve(import.meta.dirname, '../../vendor/ncp/script_res')
const read = (f: string) => readFileSync(path.join(RES, `${f}.js`), 'utf8')

// Same order as src/engine/sources/{data,logic}.ts
const CORE = [
  'pokedex',
  'stat_data',
  'type_data',
  'nature_data',
  'ability_data',
  'item_data',
  'move_data',
  'ap_calc',
  'damage_MASTER',
  'damage_SV',
  'damage_xy',
  'damage_dpp',
  'damage_rse',
  'damage_gsc',
  'damage_rby',
  'ko_chance',
]
const ZA = ['move_data_za', 'cooldown_za']

/** Battle data of an NCP species: base stats (hp/atk/def/spa/spd/spe) and types. */
export interface NcpBattleData {
  bs: number[]
  types: string[]
}

export interface NcpTable {
  /** species name -> battle data (for checking that a form folded into an entry matches it) */
  battle: Record<string, NcpBattleData>
  species: string[]
  moves: string[]
  items: string[]
  abilities: string[]
}

export const NCP_GENS: { gen: number; natdex: boolean }[] = [
  { gen: 1, natdex: false },
  { gen: 2, natdex: false },
  { gen: 3, natdex: false },
  { gen: 4, natdex: false },
  { gen: 5, natdex: false },
  { gen: 6, natdex: false },
  { gen: 7, natdex: false },
  { gen: 7.5, natdex: false },
  { gen: 8, natdex: false },
  { gen: 8, natdex: true },
  { gen: 9, natdex: false },
  { gen: 9, natdex: true },
  { gen: 9.5, natdex: false },
  { gen: 10, natdex: false },
  { gen: 10, natdex: true },
]

function sandbox() {
  const rt = createSandbox(CORE.map(read), new FormState())
  for (const f of ZA) rt.evalScript(read(f))
  return rt
}

/** NCP's raw data tables (pokedex, moves, ...) of one generation, e.g. for value comparisons. */
export function loadNcpData(gen: number, natdex = false): ReturnType<SandboxApi['data']> {
  const rt = sandbox()
  rt.api.configureGen(gen as never, natdex)
  return rt.api.data()
}

export function loadNcpTables(): Map<string, NcpTable> {
  const rt = sandbox()
  const out = new Map<string, NcpTable>()
  for (const { gen, natdex } of NCP_GENS) {
    rt.api.configureGen(gen as never, natdex)
    const d = rt.api.data()
    const battle: Record<string, NcpBattleData> = {}
    for (const [name, e] of Object.entries(d.pokedex)) {
      const b = e.bs
      // Gen 1 has one Special stat (`sl`)
      battle[name] = {
        bs: [b.hp, b.at, b.df, gen === 1 ? b.sl : b.sa, gen === 1 ? b.sl : b.sd, b.sp] as number[],
        types: [e.t1, e.t2].filter((t): t is string => !!t),
      }
    }
    out.set(`${gen}${natdex ? ':nd' : ''}`, {
      battle,
      species: Object.keys(d.pokedex),
      moves: Object.keys(d.moves).filter((m) => m !== '(No Move)'),
      items: [...d.items].filter((i) => i !== ''),
      abilities: [...d.abilities].filter((a) => a !== ''),
    })
  }
  return out
}
