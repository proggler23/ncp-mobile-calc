/**
 * Text-only extraction of format entries from Showdown's config/formats.ts. A small
 * comment/string-aware scanner; the file is NEVER evaluated or imported. Anything unexpected throws
 * (fail closed).
 */
export interface FormatEntry {
  name: string
  mod?: string
  ruleset: string[]
  banlist: string[]
  /** Bans lifted by this format (applied after merging referenced formats, see effectiveBanlist) */
  unbanlist?: string[]
  searchShow?: boolean
  /** set when a property could not be read; fatal only for regulation formats */
  bad?: string
}

const SIMPLE_ESCAPES: Record<string, string> = {
  n: '\n',
  t: '\t',
  r: '\r',
  b: '\b',
  f: '\f',
  v: '\v',
  '0': '\0',
}

/** Scan a string literal starting at s[i] (a quote); returns [value, indexAfter]. */
function readString(s: string, i: number): [string, number] {
  const q = s[i]!
  let out = ''
  let j = i + 1
  while (j < s.length) {
    const c = s[j]!
    if (c === '\\') {
      const n = s[j + 1]
      if (n === undefined) break
      if (n === 'x' || n === 'u') {
        const braced = n === 'u' && s[j + 2] === '{'
        const m = braced
          ? /^\{([0-9a-fA-F]{1,6})\}/.exec(s.slice(j + 2, j + 10))
          : new RegExp(`^[0-9a-fA-F]{${n === 'x' ? 2 : 4}}`).exec(s.slice(j + 2, j + 6))
        if (!m) throw new Error(`bad \\${n} escape at offset ${j}`)
        const code = parseInt(braced ? m[1]! : m[0], 16)
        if (code > 0x10ffff) throw new Error(`bad \\u escape at offset ${j}`)
        out += String.fromCodePoint(code)
        j += 2 + m[0].length
        continue
      }
      if (n === '\n') {
        j += 2 // line continuation
        continue
      }
      out += SIMPLE_ESCAPES[n] ?? n
      j += 2
      continue
    }
    if (c === q) return [out, j + 1]
    if (c === '\n') break
    out += c
    j++
  }
  throw new Error(`unterminated string at offset ${i}`)
}

/** Index after any string/template literal starting at s[i]; template substitutions are skipped, not interpreted. */
function skipString(s: string, i: number): number {
  const q = s[i]!
  if (q !== '`') return readString(s, i)[1]
  let j = i + 1
  while (j < s.length) {
    const c = s[j]!
    if (c === '\\') j += 2
    else if (c === '`') return j + 1
    else if (c === '$' && s[j + 1] === '{') j = skipBraces(s, j + 1)
    else j++
  }
  throw new Error(`unterminated template at offset ${i}`)
}

/** Punctuation after which a `/` starts a regex literal (not a division). */
const REGEX_AFTER = new Set('(,=:[!&|?{};+-*%<>~^'.split(''))
const REGEX_AFTER_WORDS = new Set([
  'return',
  'typeof',
  'instanceof',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'case',
  'do',
  'else',
  'yield',
  'await',
])

/** Index after the regex literal starting at s[i] (a `/`): skips escapes and `[...]` classes. */
function skipRegex(s: string, i: number): number {
  let j = i + 1
  let inClass = false
  while (j < s.length) {
    const c = s[j]!
    if (c === '\n') break
    if (c === '\\') j += 2
    else if (c === '[') {
      inClass = true
      j++
    } else if (c === ']') {
      inClass = false
      j++
    } else if (c === '/' && !inClass) {
      j++
      while (j < s.length && /[a-z]/i.test(s[j]!)) j++
      return j
    } else j++
  }
  throw new Error(`unterminated regex literal at offset ${i}`)
}

/**
 * One string / regex literal / identifier at s[i], or undefined for anything else (the caller
 * handles punctuation). `last` is the previous significant token: a `/` is a regex start after
 * REGEX_AFTER punctuation or REGEX_AFTER_WORDS keywords (or at the very start), a division otherwise.
 * Returns [indexAfter, newLast].
 */
function scanAtom(s: string, i: number, last: string): [number, string] | undefined {
  const c = s[i]
  if (c === '"' || c === "'" || c === '`') return [skipString(s, i), '"']
  if (c === '/') {
    return last === '' || REGEX_AFTER.has(last) || REGEX_AFTER_WORDS.has(last)
      ? [skipRegex(s, i), '/re']
      : undefined
  }
  if (c !== undefined && /[\w$]/.test(c)) {
    let j = i + 1
    while (j < s.length && /[\w$]/.test(s[j]!)) j++
    return [j, s.slice(i, j)]
  }
  return undefined
}

/** Index after the `{...}` block starting at s[i]. */
function skipBraces(s: string, i: number): number {
  let depth = 0
  let last = ''
  while (i < s.length) {
    i = skipWs(s, i)
    const atom = scanAtom(s, i, last)
    if (atom) {
      ;[i, last] = atom
      continue
    }
    const c = s[i]
    if (c === '{') depth++
    else if (c === '}' && --depth === 0) return i + 1
    last = c ?? ''
    i++
  }
  throw new Error('unterminated block')
}

/** Skip whitespace and comments. */
function skipWs(s: string, i: number): number {
  for (;;) {
    while (i < s.length && /\s/.test(s[i]!)) i++
    if (s.startsWith('//', i)) {
      while (i < s.length && s[i] !== '\n') i++
    } else if (s.startsWith('/*', i)) {
      const e = s.indexOf('*/', i + 2)
      if (e < 0) throw new Error('unterminated comment')
      i = e + 2
    } else return i
  }
}

/** Index after the value starting at i (balanced brackets, strings, comments). */
function skipValue(s: string, i: number): number {
  let depth = 0
  let last = ''
  while (i < s.length) {
    i = skipWs(s, i)
    const c = s[i]
    if (c === undefined) break
    const atom = scanAtom(s, i, last)
    if (atom) {
      ;[i, last] = atom
      continue
    }
    if (c === '(' || c === '[' || c === '{') depth++
    else if (c === ')' || c === ']' || c === '}') {
      if (depth === 0) return i
      depth--
    } else if (c === ',' && depth === 0) return i
    last = c
    i++
  }
  throw new Error('unterminated value')
}

function stringArray(s: string, start: number, end: number): string[] {
  let i = skipWs(s, start)
  if (s[i] !== '[') throw new Error('expected array')
  i++
  const out: string[] = []
  for (;;) {
    i = skipWs(s, i)
    const c = s[i]
    if (c === ']') {
      if (skipWs(s, i + 1) !== end) throw new Error('trailing array content')
      return out
    }
    if (c !== '"' && c !== "'") throw new Error(`non-string array element at offset ${i}`)
    const [v, n] = readString(s, i)
    out.push(v)
    i = skipWs(s, n)
    if (s[i] === ',') i++
    else if (s[i] !== ']') throw new Error(`bad array at offset ${i}`)
  }
}

function parseObject(s: string, start: number): [FormatEntry | undefined, number] {
  let i = start + 1
  const entry: Partial<FormatEntry> = { ruleset: [], banlist: [], unbanlist: [] }
  let rawName = ''
  for (;;) {
    i = skipWs(s, i)
    if (s[i] === '}') {
      i++
      break
    }
    const method = /^(?:async\s+)?[A-Za-z_$][\w$]*\s*\(/.exec(s.slice(i, i + 200))
    if (method) {
      // method shorthand (onBegin() { ... }): irrelevant for us, skip it
      i = skipValue(s, i + method[0].length - 1)
      if (s[i] === ',') i++
      continue
    }
    const m = /^(?:([A-Za-z_$][\w$]*)|(["'])([^"']*)\2)\s*:/.exec(s.slice(i, i + 200))
    if (!m) throw new Error(`unexpected property at offset ${i}`)
    const key = (m[1] ?? m[3])!
    const vStart = i + m[0].length
    const vEnd = skipValue(s, vStart)
    const vs = skipWs(s, vStart)
    if (key === 'name' || key === 'mod') {
      const c = s[vs]
      if (c === '"' || c === "'") {
        const [v, n] = readString(s, vs)
        if (skipWs(s, n) === vEnd) entry[key] = v
        else entry.bad = `${key} is not a plain string`
      } else {
        entry.bad = `${key} is not a string literal`
        if (key === 'name') rawName = s.slice(vs, vEnd)
      }
    } else if (key === 'ruleset' || key === 'banlist' || key === 'unbanlist') {
      try {
        entry[key] = stringArray(s, vStart, vEnd)
      } catch (e) {
        entry.bad = `${key}: ${e instanceof Error ? e.message : String(e)}`
      }
    } else if (key === 'searchShow') {
      entry.searchShow = s.slice(vs, vEnd).trim() !== 'false'
    }
    i = vEnd
    if (s[i] === ',') i++
  }
  if (!entry.name && /Champions\].*Reg/s.test(rawName))
    throw new Error(`regulation-like format name cannot be read literally: ${rawName.trim()}`)
  return [entry.name ? (entry as FormatEntry) : undefined, i]
}

/** Same text with comments blanked out (strings and regex literals are kept intact). */
function maskComments(s: string): string {
  let out = ''
  let i = 0
  let last = ''
  while (i < s.length) {
    if (s.startsWith('//', i) || s.startsWith('/*', i)) {
      const n = skipWs(s, i)
      out += s.slice(i, n).replace(/[^\n]/g, ' ')
      i = n
      continue
    }
    const atom = scanAtom(s, i, last)
    if (atom) {
      out += s.slice(i, atom[0])
      ;[i, last] = atom
      continue
    }
    const c = s[i]!
    out += c
    if (!/\s/.test(c)) last = c
    i++
  }
  return out
}

/** Start of a real (not commented-out) `export const Formats ... = [`: [match start, index after `[`]. */
function findDeclaration(text: string): [number, number] {
  const re = /^[ \t]*export\s+const\s+Formats\b[^=]*=\s*\[/gm
  for (let m = re.exec(text); m; m = re.exec(text)) {
    // line comments are excluded by the ^ anchor; block comments by this check
    if (text.lastIndexOf('/*', m.index) > text.lastIndexOf('*/', m.index)) continue
    return [m.index, m.index + m[0].length]
  }
  throw new Error('"export const Formats" array not found')
}

const FORMAT_MARKER = '[Gen 9 Champions] VGC'

/** Number of `name: '<...marker...>'` string literals in (comment-masked) array text. */
function countNameLiterals(masked: string): number {
  let n = 0
  let i = 0
  let last = ''
  while (i < masked.length) {
    const atom = scanAtom(masked, i, last)
    if (atom) {
      const c = masked[i]!
      if (
        (c === '"' || c === "'" || c === '`') &&
        masked.slice(atom[0]).match(/^\s*[,}]/) &&
        /(?:\bname|["']name["'])\s*:\s*$/.test(masked.slice(Math.max(0, i - 40), i)) &&
        masked.slice(i, atom[0]).includes(FORMAT_MARKER)
      )
        n++
      ;[i, last] = atom
      continue
    }
    const c = masked[i]!
    if (!/\s/.test(c)) last = c
    i++
  }
  return n
}

/**
 * All format entries of `export const Formats ... = [ ... ]` (section headers are skipped).
 * Cross-check: the number of `name: '...[Gen 9 Champions] VGC...'` literals in the array text must
 * equal the number of parsed entries with that name part; a mismatch means the scanner lost track
 * and throws. (Only name literals are counted: other formats legitimately mention a VGC format in
 * their ruleset.)
 */
export function parseFormats(text: string): FormatEntry[] {
  const [, start] = findDeclaration(text)
  let i = start
  const out: FormatEntry[] = []
  for (;;) {
    i = skipWs(text, i)
    const c = text[i]
    if (c === ']') break
    if (c === ',') {
      i++
      continue
    }
    if (c !== '{') throw new Error(`unexpected token in Formats at offset ${i}`)
    const [e, n] = parseObject(text, i)
    if (e) out.push(e)
    i = n
  }
  const literals = countNameLiterals(maskComments(text.slice(start, i)))
  const parsed = out.filter((e) => e.name.includes(FORMAT_MARKER)).length
  if (literals !== parsed)
    throw new Error(
      `scanner cross-check failed: ${literals} "${FORMAT_MARKER}" name literal(s) in Formats, ${parsed} parsed`,
    )
  return out
}

const normalize = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '')

/**
 * Effective banlist of a format. Precedence: bans(F) = (F.banlist U bans(R) for every ruleset entry
 * R that is a format of the file) minus F.unbanlist. So a format's own `unbanlist` lifts bans it
 * inherits from referenced formats as well as its own; a referenced format's unbanlist only
 * applies inside that format. Entries are compared by normalized id (case/punctuation-insensitive).
 */
export function effectiveBanlist(
  name: string,
  byName: Map<string, FormatEntry>,
  seen = new Set<string>(),
): string[] {
  const e = byName.get(name)
  if (!e || seen.has(name)) return []
  seen.add(name)
  const out = [...e.banlist]
  for (const r of e.ruleset) if (byName.has(r)) out.push(...effectiveBanlist(r, byName, seen))
  const lifted = new Set((e.unbanlist ?? []).map(normalize))
  return out.filter((b) => !lifted.has(normalize(b)))
}

/** Plain ruleset rules seen in Champions VGC formats that do not affect the legal pool. */
const KNOWN_PLAIN_RULES = new Set([
  'Flat Rules',
  'VGC Timer',
  'Open Team Sheets',
  'Force Open Team Sheets',
  'Team Preview',
  'Standard GBU Mod', // used by the test fixtures
])
const KNOWN_RULE_PATTERNS = [/^Best of = \d+$/]

/**
 * Ruleset entries reachable from `name` (itself and referenced formats) that this detector does not
 * understand: `+`/`-`/`*`/`!` prefixed tokens (rule-level bans/unbans/restrictions/removals), and
 * names that are neither a known plain rule nor a format of the file.
 */
export function unknownRulesetEntries(
  name: string,
  byName: Map<string, FormatEntry>,
  seen = new Set<string>(),
): string[] {
  const e = byName.get(name)
  if (!e || seen.has(name)) return []
  seen.add(name)
  const out: string[] = []
  for (const r of e.ruleset) {
    if (byName.has(r)) out.push(...unknownRulesetEntries(r, byName, seen))
    else if (
      /^[+\-*!]/.test(r) ||
      !(KNOWN_PLAIN_RULES.has(r) || KNOWN_RULE_PATTERNS.some((p) => p.test(r)))
    )
      out.push(r)
  }
  return [...new Set(out)]
}

export const REG_NAME = /^\[Gen 9 Champions\] VGC (\d{4}) Reg ([A-Z])-([A-Z])$/

export interface FoundRegulation {
  id: string
  label: { en: string; de: string }
  format: string
  year: number
  banlist: string[]
  /** e.g. "<format>: ruleset entries not understood: -Foo" */
  warnings: string[]
}

const BO_VARIANT = /\(Bo\d+\)$/

/** Format names that look like a Champions VGC regulation but are not matched by REG_NAME. */
export function nearMissWarnings(entries: FormatEntry[]): string[] {
  return entries
    .filter(
      (e) =>
        /Champions\] VGC .*Reg/.test(e.name) && !REG_NAME.test(e.name) && !BO_VARIANT.test(e.name),
    )
    .map((e) => `format name looks like a regulation but is not recognized: "${e.name}"`)
}

export function findRegulations(entries: FormatEntry[]): FoundRegulation[] {
  const byName = new Map<string, FormatEntry>()
  for (const e of entries) {
    if (byName.has(e.name)) throw new Error(`duplicate format "${e.name}"`)
    byName.set(e.name, e)
  }
  const out: FoundRegulation[] = []
  for (const e of entries) {
    const m = REG_NAME.exec(e.name)
    if (!m) continue
    if (e.bad) throw new Error(`format "${e.name}": ${e.bad}`)
    const [, year, a, b] = m
    out.push({
      id: `reg${a!.toLowerCase()}${b!.toLowerCase()}`,
      label: { en: `Reg ${a}-${b}`, de: `Reg. ${a}-${b}` },
      format: e.name,
      year: Number(year),
      banlist: effectiveBanlist(e.name, byName),
      warnings: unknownRulesetEntries(e.name, byName).length
        ? [
            `${e.name}: ruleset entries not understood: ${unknownRulesetEntries(e.name, byName).join(', ')}`,
          ]
        : [],
    })
  }
  return out.sort((x, y) => x.year - y.year || x.id.localeCompare(y.id))
}
