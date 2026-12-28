/**
 * The ONLY network access of the regulation detector and the Champions learnset check: Showdown
 * files (`config/formats.ts`, `data/mods/champions/learnsets.ts`) pinned to a commit SHA. Files
 * are handled strictly as text (never imported / evaluated).
 */
import { readFile } from 'node:fs/promises'

export const MAX_FORMATS_BYTES = 5 * 1024 * 1024
const REPO = 'smogon/pokemon-showdown'
const FORMATS_PATH = 'config/formats.ts'
export const CHAMPIONS_LEARNSETS_PATH = 'data/mods/champions/learnsets.ts'
const SHA = /^[0-9a-f]{7,40}$/
const FULL_SHA = /^[0-9a-f]{40}$/
const ATTEMPTS = 3
const TIMEOUT_MS = 30_000

export interface FormatsSource {
  /** Commit SHA the text was read from ('local' for --formats-file without --ref) */
  sha: string
  text: string
}
export type ShowdownSource = FormatsSource

/** Delay before retry n (1-based); module-level so tests can zero it. */
export const retryDelay = { baseMs: 1000 }

const retryable = (status: number): boolean => status === 429 || status >= 500

/**
 * fetch with bounded retry (ATTEMPTS tries, exponential backoff) on network errors, HTTP 5xx and
 * 429. Other statuses (4xx, e.g. 403 rate limit without token / 404) are returned at once.
 */
async function fetchRetry(url: string, init: RequestInit = {}): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (!retryable(res.status) || attempt >= ATTEMPTS) return res
      await res.body?.cancel()
    } catch (e) {
      if (attempt >= ATTEMPTS) throw e
    }
    await new Promise((r) => setTimeout(r, retryDelay.baseMs * 2 ** (attempt - 1)))
  }
}

function decode(buf: Uint8Array): string {
  if (buf.byteLength > MAX_FORMATS_BYTES) throw new Error(`file exceeds ${MAX_FORMATS_BYTES} bytes`)
  return new TextDecoder('utf-8', { fatal: true }).decode(buf)
}

async function readBounded(res: Response): Promise<Uint8Array> {
  const len = Number(res.headers.get('content-length') ?? 0)
  if (len > MAX_FORMATS_BYTES) throw new Error(`file exceeds ${MAX_FORMATS_BYTES} bytes`)
  if (!res.body) throw new Error('empty response body')
  const chunks: Uint8Array[] = []
  let total = 0
  for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
    total += c.byteLength
    if (total > MAX_FORMATS_BYTES) throw new Error(`file exceeds ${MAX_FORMATS_BYTES} bytes`)
    chunks.push(c)
  }
  const out = new Uint8Array(total)
  let o = 0
  for (const c of chunks) {
    out.set(c, o)
    o += c.byteLength
  }
  return out
}

async function latestSha(file: string): Promise<string> {
  const headers: Record<string, string> = {
    accept: 'application/vnd.github+json',
    'user-agent': 'ncp-mobile-calc-detect-regulations',
  }
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`
  const res = await fetchRetry(
    `https://api.github.com/repos/${REPO}/commits?path=${file}&per_page=1`,
    { headers },
  )
  if (!res.ok) throw new Error(`GitHub commits API: HTTP ${res.status}`)
  const json: unknown = JSON.parse(decode(await readBounded(res)))
  const sha = Array.isArray(json) ? (json[0] as { sha?: unknown } | undefined)?.sha : undefined
  if (typeof sha !== 'string' || !SHA.test(sha)) throw new Error('GitHub commits API: no sha')
  return sha
}

/**
 * A Showdown file at `ref` (default: the latest commit that touched it), or a local copy (`file`;
 * `ref` then only labels it).
 */
export async function loadShowdownFile(
  showdownPath: string,
  opts: { ref?: string; file?: string },
): Promise<ShowdownSource> {
  if (opts.ref !== undefined && !FULL_SHA.test(opts.ref))
    throw new Error(`--ref must be a full 40-character lowercase hex commit SHA, got "${opts.ref}"`)
  if (opts.file) {
    const buf = await readFile(opts.file)
    return { sha: opts.ref ?? 'local', text: decode(buf) }
  }
  const sha = opts.ref ?? (await latestSha(showdownPath))
  const res = await fetchRetry(`https://raw.githubusercontent.com/${REPO}/${sha}/${showdownPath}`)
  if (!res.ok) throw new Error(`raw.githubusercontent.com ${sha}: HTTP ${res.status}`)
  return { sha, text: decode(await readBounded(res)) }
}

export async function loadFormats(opts: { ref?: string; file?: string }): Promise<FormatsSource> {
  return loadShowdownFile(FORMATS_PATH, opts)
}
