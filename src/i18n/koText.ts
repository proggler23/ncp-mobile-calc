/**
 * Translation of NCP's KO chance text (`ko_chance.js`, always English), e.g.
 * `75% chance to 2HKO after Stealth Rock and Leftovers recovery`.
 *
 * The text is parsed with NCP's own grammar and rebuilt from the `ko.*` dictionary templates; move,
 * item and ability names come from the name tables (`names`). English returns the input unchanged.
 * Anything the parser does not fully recognise (a new phrase upstream, an unknown name) returns the
 * ORIGINAL English text: a correct English line beats a half-translated one.
 *
 * Code that interprets the text (KO level, short summary) keeps reading the English original.
 */
import { translate, type Lang } from './index'
import type { Key } from './en'

export type NameKind = 'species' | 'moves' | 'items' | 'abilities'
/** NCP English name -> display name in the target language; undefined when unknown. */
export type NameLookup = (kind: NameKind, ncpName: string) => string | undefined

/** Whole-text sentences of ko_chance.js. */
const SENTENCES: Record<string, Key> = {
  "It's a status move, it won't deal damage.": 'ko.status',
  'No damage for you': 'ko.noDamage',
  'possibly the worst move ever': 'ko.worst',
  'The battlers shared their pain!': 'ko.painSplit',
  'the Water-Type attack evaporated in the harsh sunlight': 'ko.evaporated',
  'the Fire-Type attack fizzled out in the heavy rain': 'ko.fizzled',
  'something broke; please tell nerd of now': 'ko.broke',
}

/** Effect phrases without an entity name. */
const PHRASES: Record<string, Key> = {
  'sandstorm damage': 'ko.p.sand',
  'hail damage': 'ko.p.hail',
  'poison damage': 'ko.p.poison',
  'toxic damage': 'ko.p.toxic',
  'burn damage': 'ko.p.burn',
  'reduced burn damage': 'ko.p.reducedBurn',
  'binding damage': 'ko.p.binding',
  'G-Max field damage': 'ko.p.gmaxField',
  'Sea of Fire damage': 'ko.p.seaOfFire',
}

/** Bare entity names used as phrases (NCP name -> kind). */
const BARE: Record<string, [NameKind, string]> = {
  'Stealth Rock': ['moves', 'Stealth Rock'],
  Steelsurge: ['moves', 'G-Max Steelsurge'],
  Spikes: ['moves', 'Spikes'],
  Nightmare: ['moves', 'Nightmare'],
  'Bad Dreams': ['abilities', 'Bad Dreams'],
  'Poison Heal': ['abilities', 'Poison Heal'],
}

/** Thrown by the text translators for input they do not fully understand. */
export class Unknown extends Error {}

/** Numbers in `text` as the language writes them (German: `56,9 %`, no line break before %). */
export function localNumber(text: string, lang: Lang): string {
  return lang === 'de' ? text.replace(/(\d)\.(\d)/g, '$1,$2').replace(/(\d)%/g, '$1\u00a0%') : text
}

/** Split NCP's serializeText output: `a`, `a and b`, `a, b, and c`. */
function splitList(s: string): string[] {
  const oxford = /^(.*), and ([^,]+)$/.exec(s)
  if (oxford) return [...oxford[1]!.split(', '), oxford[2]!]
  const pair = / and /.exec(s)
  // " and " only joins two items; a name containing " and " would need the oxford form
  return pair ? [s.slice(0, pair.index), s.slice(pair.index + 5)] : [s]
}

export function translateKo(text: string, lang: Lang, names: NameLookup): string {
  if (lang === 'en' || text === '') return text
  try {
    return render(text, lang, names)
  } catch (e) {
    if (e instanceof Unknown) return text
    throw e
  }
}

function render(text: string, lang: Lang, names: NameLookup): string {
  const t = (key: Key, vars?: Record<string, string | number>) => translate(lang, key, vars)
  const sentence = SENTENCES[text]
  if (sentence) return t(sentence)

  const m =
    /^(?:(guaranteed|possible) |([<>]?\d+(?:\.\d+)?)% chance to )(O|\d+)HKO(?: after (.+))?$/.exec(
      text,
    )
  if (!m) throw new Unknown()
  const hits = `${m[3]}HKO`
  const head = m[1]
    ? t(m[1] === 'guaranteed' ? 'ko.guaranteed' : 'ko.possible', { hits })
    : t('ko.chance', { pct: localNumber(m[2]!, lang), hits })
  if (!m[4]) return head
  const parts = splitList(m[4]).map((p) => phrase(p, lang, names))
  const list =
    parts.length === 1
      ? parts[0]!
      : parts.length === 2
        ? t('ko.list2', { a: parts[0]!, b: parts[1]! })
        : t('ko.listN', { rest: parts.slice(0, -1).join(', '), last: parts.at(-1)! })
  return t('ko.after', { ko: head, list })
}

/** Name of an entity of any of `kinds` (first match). */
function nameOf(names: NameLookup, en: string, kinds: NameKind[]): string {
  for (const k of kinds) {
    const n = names(k, en)
    if (n) return n
  }
  throw new Unknown()
}

function phrase(p: string, lang: Lang, names: NameLookup): string {
  const t = (key: Key, vars?: Record<string, string | number>) => translate(lang, key, vars)
  const fixed = PHRASES[p]
  if (fixed) return t(fixed)
  const bare = BARE[p]
  if (bare) return nameOf(names, bare[1], [bare[0]])
  let m: RegExpExecArray | null
  if ((m = /^(\d+) layers? of Spikes$/.exec(p)))
    return t(m[1] === '1' ? 'ko.p.spikes1' : 'ko.p.spikesN', {
      n: m[1]!,
      name: nameOf(names, 'Spikes', ['moves']),
    })
  if (p === 'ghost Curse') return t('ko.p.ghostCurse', { name: nameOf(names, 'Curse', ['moves']) })
  if ((m = /^extra (.+) damage$/.exec(p)))
    return t('ko.p.extraDamage', { name: nameOf(names, m[1]!, ['moves']) })
  // Ripen / Gluttony berry: "Ripen Sitrus Berry recovery"
  if ((m = /^(Ripen|Gluttony) (.+) recovery$/.exec(p)))
    return t('ko.p.abilityItemRecovery', {
      item: nameOf(names, m[2]!, ['items']),
      ability: nameOf(names, m[1]!, ['abilities']),
    })
  if ((m = /^(.+) recovery$/.exec(p)))
    return t('ko.p.recovery', { name: nameOf(names, m[1]!, ['items', 'abilities', 'moves']) })
  if ((m = /^(.+) damage$/.exec(p)))
    return t('ko.p.damage', { name: nameOf(names, m[1]!, ['items', 'abilities', 'moves']) })
  throw new Unknown()
}
