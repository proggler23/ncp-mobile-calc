/**
 * Translation of NCP's result description (`buildDescription` in damage_MASTER.js), e.g.
 * `252+ Atk Choice Band Garchomp Earthquake vs. 252 HP / 0 Def Incineroar in Sand through Reflect`.
 *
 * The engine hands over the structured `description` object NCP rendered (`descriptionParts`);
 * this module renders it again in NCP's order from the `desc.*` dictionary templates, with names
 * from the name tables. English keeps NCP's own text. Anything not fully understood (a field added
 * upstream, an unknown name or value format) returns the ORIGINAL English text, like koText.ts.
 */
import type { DescriptionParts } from '../engine/types'
import { en, type Key } from './en'
import { translate, type Lang } from './index'
import { localNumber, type NameKind, type NameLookup, Unknown } from './koText'

/** Fields buildDescription reads (plus flags NCP sets but never prints). */
const KNOWN = new Set([
  'attackBoost',
  'redItem',
  'attackerLevel',
  'usesOppAtkStat',
  'attackEVs',
  'attackerItem',
  'attackerAbility',
  'ruinSwordBeads',
  'attackerTera',
  'isBurned',
  'attackerName',
  'isHelpingHand',
  'isPowerSpot',
  'isBattery',
  'isSteelySpirit',
  'isFlowerGiftAtk',
  'isFlashFireChamps',
  'meFirst',
  'charged',
  'moveName',
  'moveBP',
  'moveType',
  'hits',
  'courseDriftSE',
  'teraBPBoost',
  'maskBoost',
  'stellarBoost',
  'defenseBoost',
  'blueItem',
  'defenderLevel',
  'HPEVs',
  'defenseEVs',
  'isForesight',
  'defenderItem',
  'isFlowerGiftSpD',
  'defenderAbility',
  'ruinTabletsVessel',
  'isDynamax',
  'defenderTera',
  'defenderName',
  'weather',
  'terrain',
  'isAuroraVeil',
  'isReflect',
  'isLightScreen',
  'isCritical',
  'isGravity',
  'isGlaiveMod',
  'isFriendGuard',
  'isQuarteredByProtect',
  'isMechanicsTest',
  // set by NCP, not part of the text
  'isSingleTarget',
])

const STAT: Record<string, Key> = {
  HP: 'stat.hp',
  Atk: 'stat.atk',
  Def: 'stat.def',
  SpA: 'stat.spa',
  SpD: 'stat.spd',
  Spe: 'stat.spe',
}

const WEATHER: Record<string, Key> = {
  Sun: 'desc.w.sun',
  Rain: 'desc.w.rain',
  Sand: 'desc.w.sand',
  Hail: 'desc.w.hail',
  Snow: 'desc.w.snow',
  'Harsh Sun': 'desc.w.harshSun',
  'Heavy Rain': 'desc.w.heavyRain',
  'Strong Winds': 'desc.w.strongWinds',
}

export function translateDescription(
  text: string,
  parts: DescriptionParts | undefined,
  lang: Lang,
  names: NameLookup,
): string {
  if (lang === 'en' || !parts) return text
  try {
    return render(parts, lang, names)
  } catch (e) {
    if (e instanceof Unknown) return text
    throw e
  }
}

function render(p: DescriptionParts, lang: Lang, names: NameLookup): string {
  for (const [k, v] of Object.entries(p)) if (v && !KNOWN.has(k)) throw new Unknown()
  const t = (key: Key, vars?: Record<string, string | number>) => translate(lang, key, vars)
  const str = (k: string): string | undefined => {
    const v = p[k]
    if (!v) return undefined
    if (typeof v !== 'string') throw new Unknown()
    return v
  }
  const name = (kind: NameKind, en: string) => {
    const n = names(kind, en)
    if (!n) throw new Unknown()
    return n
  }
  const type = (x: string) => {
    const key = `type.${x}`
    if (!(key in en)) throw new Unknown()
    return t(key as Key)
  }
  const num = (v: string | number | boolean) => localNumber(String(v), lang)
  const boost = (v: string | number | boolean) => (Number(v) > 0 ? `+${v}` : String(v))
  const ability = (v: string) => {
    let m: RegExpExecArray | null
    if ((m = /^(.+) \((\d+(?:\.\d+)?)x\)$/.exec(v)))
      return t('desc.abilityFactor', { name: name('abilities', m[1]!), x: num(m[2]!) })
    if ((m = /^(.+) \((\d+) allies down\)$/.exec(v)))
      return t('desc.alliesDown', { name: name('abilities', m[1]!), n: m[2]! })
    return name('abilities', v)
  }
  const invest = (v: string) => {
    const m = /^(\d+(?:\.\d+)?)([+-]?) (HP|Atk|Def|SpA|SpD|Spe)(?: (\d+) IVs?)?\s*$/.exec(v)
    if (!m) throw new Unknown()
    const iv = m[4] ? ` ${t('desc.ivs', { n: m[4] })}` : ''
    return `${num(m[1]!)}${m[2]} ${t(STAT[m[3]!]!)}${iv}`
  }
  const move = (v: string): string => {
    let m: RegExpExecArray | null
    if ((m = /^(.+) \((\d+) BP\)$/.exec(v)))
      // Max / G-Max moves carry their power
      return `${move(m[1]!)} ${t('desc.bp', { bp: m[2]! })}`
    if ((m = /^(.+)\+$/.exec(v))) return `${move(m[1]!)}+` // Legends Z-A plus moves
    if (v === 'Max Guard') return t('desc.maxGuard') // not in the move tables (status Max move)
    return name('moves', v)
  }

  const a: (string | undefined)[] = []
  if (p.attackBoost) a.push(boost(p.attackBoost))
  if (p.redItem) a.push(t('desc.redItem'))
  if (p.attackerLevel) a.push(t('desc.level', { n: String(p.attackerLevel) }))
  if (!p.usesOppAtkStat && str('attackEVs')) a.push(invest(str('attackEVs')!))
  if (str('attackerItem')) a.push(name('items', str('attackerItem')!))
  if (str('attackerAbility')) a.push(ability(str('attackerAbility')!))
  if (str('ruinSwordBeads')) a.push(name('abilities', `${str('ruinSwordBeads')} of Ruin`))
  if (str('attackerTera')) a.push(t('desc.tera', { type: type(str('attackerTera')!) }))
  if (p.isBurned) a.push(t('desc.burned'))
  a.push(name('species', str('attackerName') ?? ''))
  if (p.isHelpingHand) a.push(name('moves', 'Helping Hand'))
  if (p.isPowerSpot) a.push(name('abilities', 'Power Spot'))
  if (p.isBattery) a.push(name('abilities', 'Battery'))
  if (p.isSteelySpirit) a.push(t('desc.ally', { name: name('abilities', 'Steely Spirit') }))
  if (p.isFlowerGiftAtk) a.push(name('abilities', 'Flower Gift'))
  if (p.isFlashFireChamps) a.push(t('desc.flashFire', { name: name('abilities', 'Flash Fire') }))
  if (p.meFirst) a.push(name('moves', 'Me First'))
  if (p.charged) a.push(t('desc.charged'))
  a.push(move(str('moveName') ?? ''))
  if (p.moveBP && str('moveType'))
    a.push(t('desc.bpType', { bp: num(p.moveBP), type: type(str('moveType')!) }))
  else if (p.moveBP) a.push(t('desc.bp', { bp: num(p.moveBP) }))
  else if (str('moveType')) a.push(`(${type(str('moveType')!)})`)
  if (p.hits) a.push(t('desc.hits', { n: String(p.hits) }))
  if (p.courseDriftSE) a.push(t('desc.superEffective'))
  if (p.teraBPBoost) a.push(t('desc.teraBoost'))
  if (p.maskBoost) a.push(t('desc.maskBoost'))
  if (p.stellarBoost) a.push(t('desc.firstUse'))

  const d: (string | undefined)[] = []
  if (p.defenseBoost) d.push(boost(p.defenseBoost))
  if (p.blueItem) d.push(t('desc.blueItem'))
  if (p.defenderLevel) d.push(t('desc.level', { n: String(p.defenderLevel) }))
  if (str('HPEVs')) d.push(invest(str('HPEVs')!))
  if (p.usesOppAtkStat && str('attackEVs')) d.push(`/ ${invest(str('attackEVs')!)}`)
  if (str('defenseEVs')) d.push(`/ ${invest(str('defenseEVs')!)}`)
  if (p.isForesight) d.push(t('desc.revealed'))
  if (str('defenderItem')) d.push(name('items', str('defenderItem')!))
  if (p.isFlowerGiftSpD) d.push(name('abilities', 'Flower Gift'))
  if (str('defenderAbility')) d.push(ability(str('defenderAbility')!))
  if (str('ruinTabletsVessel')) d.push(name('abilities', `${str('ruinTabletsVessel')} of Ruin`))
  if (p.isDynamax) d.push(t('desc.dynamax'))
  if (str('defenderTera')) d.push(t('desc.tera', { type: type(str('defenderTera')!) }))
  d.push(name('species', str('defenderName') ?? ''))

  const tail: string[] = []
  const weather = str('weather')
  const terrain = str('terrain') && name('moves', `${str('terrain')} Terrain`)
  if (weather && !WEATHER[weather]) throw new Unknown()
  const w = weather ? t(WEATHER[weather]!) : undefined
  if (w && terrain) tail.push(t('desc.in', { cond: t('desc.and', { a: w, b: terrain }) }))
  else if (w || terrain) tail.push(t('desc.in', { cond: (w ?? terrain)! }))
  const screen = p.isAuroraVeil
    ? 'Aurora Veil'
    : p.isReflect
      ? 'Reflect'
      : p.isLightScreen
        ? 'Light Screen'
        : undefined
  if (screen) tail.push(t('desc.through', { name: name('moves', screen) }))
  if (p.isCritical) tail.push(t('desc.crit'))
  if (p.isGravity) tail.push(t('desc.under', { name: name('moves', 'Gravity') }))
  if (p.isGlaiveMod) tail.push(t('desc.afterUsing', { name: name('moves', 'Glaive Rush') }))
  if (p.isFriendGuard) tail.push(t('desc.with', { name: name('abilities', 'Friend Guard') }))
  if (p.isQuarteredByProtect) tail.push(t('desc.through', { name: name('moves', 'Protect') }))
  if (p.isMechanicsTest) tail.push(t('desc.custom'))

  const join = (xs: (string | undefined)[]) => xs.filter(Boolean).join(' ')
  return [t('desc.vs', { attacker: join(a), defender: join(d) }), ...tail].join(' ')
}
