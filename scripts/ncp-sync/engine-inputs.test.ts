import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ROOT, VENDOR_DIR } from './config'
import {
  ADAPTER,
  IGNORED,
  analyzeEngineInputs,
  extractEngineInputs,
  foldSides,
} from './engine-inputs'

const vendored = () => {
  const dir = path.join(VENDOR_DIR, 'script_res')
  return Object.fromEntries(
    readdirSync(dir)
      .filter((f) => f.endsWith('.js'))
      .map((f) => [f, readFileSync(path.join(dir, f), 'utf8')]),
  )
}

describe('extractEngineInputs', () => {
  it('reads ids, classes and attribute selectors from jQuery calls', () => {
    const src = `
      var a = $("#reflectL").prop("checked");
      var b = $('input:radio[name="format"]:checked').val();
      var c = $("input:checkbox[id='fairy-aura']:checked").val();
      p.find(".move1 select.move-selector").val();
      $("<option></option>").text(x);
      var notASelector = "#nope";
    `
    expect([...extractEngineInputs(src)].sort()).toEqual(
      ['#fairy-aura', '#reflectL', '.move-selector', '.move1', 'name=format'].sort(),
    )
  })

  it('folds L/R pairs only when both sides exist', () => {
    expect([...foldSides(['#reflectL', '#reflectR', '#p1', '#protectL'])].sort()).toEqual(
      ['#p1', '#protectL', '#reflectL/R'].sort(),
    )
  })
})

describe('analyzeEngineInputs', () => {
  it('flags an input that is neither filled nor ignored as anomaly', () => {
    const r = analyzeEngineInputs(
      { 'ap_calc.js': '$("#reflectL"); $("#reflectR"); $("#newButtonL"); $("#newButtonR");' },
      { adapter: ['#reflectL/R'], ignored: ['#gone'] },
    )
    expect(r.unknown).toEqual(['#newButtonL/R'])
    expect(r.gone).toEqual(['#gone'])
    expect(r.reasons).toHaveLength(1)
    expect(r.reasons[0]).toMatchObject({ level: 'anomaly', code: 'ncp-new-engine-input' })
    expect(r.reasons[0]!.message).toContain('#newButtonL/R (ap_calc.js)')
  })

  // The CI half of the weekly check: a sync that brings new engine inputs must be resolved
  // (adapter or IGNORED) before it can be merged.
  it('every input the vendored engine reads is classified', () => {
    const r = analyzeEngineInputs(vendored())
    expect(r.unknown, 'add to ADAPTER (after implementing) or IGNORED').toEqual([])
    expect(r.gone, 'no longer read by the engine: remove from the lists').toEqual([])
  })

  it('lists are disjoint', () => {
    expect(ADAPTER.filter((a) => IGNORED.includes(a))).toEqual([])
  })

  it('every ADAPTER input is actually filled by src/engine', () => {
    const engine = ['adapter.ts', 'sandbox/loader.ts', 'sandbox/facade-source.ts']
      .map((f) => readFileSync(path.join(ROOT, 'src/engine', f), 'utf8'))
      .join('\n')
    const missing = ADAPTER.filter((a) => {
      if (/^\.move[1-4]$/.test(a)) return !engine.includes('`.move${i + 1}`') // built in a loop
      const name = a
        .replace(/^name=/, '')
        .replace(/^[#.]/, '')
        .replace(/L\/R$/, '')
      // side ids are built as `idBase + suffix` from a quoted base, the rest appear literally
      return !new RegExp(`['"\`\\s.#-]${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(
        engine,
      )
    })
    expect(missing).toEqual([])
  })
})
