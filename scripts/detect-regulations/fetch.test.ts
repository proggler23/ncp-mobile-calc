// @vitest-environment node
// Offline only: every case uses --formats-file or fails validation before any fetch() call.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { loadFormats, MAX_FORMATS_BYTES, retryDelay } from './fetch'

const SHA40 = 'abcdef1234567890abcdef1234567890abcdef12'
let dir: string
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'detect-regs-fetch-'))
})
afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('loadFormats (offline paths)', () => {
  it('reads --formats-file as text and labels it "local" without --ref', async () => {
    const f = path.join(dir, 'a.ts')
    writeFileSync(f, 'export const Formats = []\n')
    await expect(loadFormats({ file: f })).resolves.toEqual({
      sha: 'local',
      text: 'export const Formats = []\n',
    })
  })

  it('uses --ref as the sha label for a --formats-file', async () => {
    const f = path.join(dir, 'b.ts')
    writeFileSync(f, 'x')
    await expect(loadFormats({ file: f, ref: SHA40 })).resolves.toEqual({
      sha: SHA40,
      text: 'x',
    })
  })

  it('rejects a --ref that is not a full 40 char lowercase hex SHA before any network access', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    for (const ref of [
      'main',
      'ABCDEF1',
      'abcdef1',
      'abc12',
      'g123456',
      SHA40.toUpperCase(),
      SHA40 + '3',
      SHA40.slice(1),
    ]) {
      await expect(loadFormats({ ref })).rejects.toThrow('--ref must be a full 40-character')
    }
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it('rejects a file larger than the size limit', async () => {
    const f = path.join(dir, 'big.ts')
    writeFileSync(f, Buffer.alloc(MAX_FORMATS_BYTES + 1, 0x20))
    await expect(loadFormats({ file: f })).rejects.toThrow('exceeds')
  })

  it('rejects invalid UTF-8 (fatal decoding)', async () => {
    const f = path.join(dir, 'bad.ts')
    writeFileSync(f, Buffer.from([0x65, 0x78, 0xff, 0xfe]))
    await expect(loadFormats({ file: f })).rejects.toThrow()
  })

  it('a missing --formats-file is an error', async () => {
    await expect(loadFormats({ file: path.join(dir, 'nope.ts') })).rejects.toThrow()
  })
})

describe('loadFormats (mocked fetch)', () => {
  const ok = (body: string | Uint8Array, headers: Record<string, string> = {}) =>
    new Response(body, { status: 200, headers })
  const status = (code: number) => new Response('x', { status: code })
  const commits = () => ok(JSON.stringify([{ sha: SHA40 }]))
  const mock = (...responses: (Response | Error)[]) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      const r = responses.shift()
      if (!r) throw new Error('unexpected extra fetch')
      if (r instanceof Error) throw r
      return r
    })
  beforeAll(() => {
    retryDelay.baseMs = 0
  })
  afterEach(() => vi.restoreAllMocks())

  it('resolves the latest sha via the API, then fetches the raw file at that sha', async () => {
    const spy = mock(commits(), ok('export const Formats = []'))
    await expect(loadFormats({})).resolves.toEqual({
      sha: SHA40,
      text: 'export const Formats = []',
    })
    expect(String(spy.mock.calls[1]![0])).toContain(`/${SHA40}/config/formats.ts`)
  })

  it('retries 5xx, 429 and network errors on the API and the raw fetch', async () => {
    const spy = mock(
      status(503),
      new TypeError('network'),
      commits(),
      status(429),
      status(500),
      ok('x'),
    )
    await expect(loadFormats({})).resolves.toEqual({ sha: SHA40, text: 'x' })
    expect(spy).toHaveBeenCalledTimes(6)
  })

  it('gives up after 3 attempts', async () => {
    const spy = mock(status(500), status(502), status(503))
    await expect(loadFormats({ ref: undefined })).rejects.toThrow('HTTP 503')
    expect(spy).toHaveBeenCalledTimes(3)
    vi.restoreAllMocks()
    const spy2 = mock(new TypeError('a'), new TypeError('b'), new TypeError('c'))
    await expect(loadFormats({ ref: SHA40 })).rejects.toThrow('c')
    expect(spy2).toHaveBeenCalledTimes(3)
  })

  it('does not retry 403 or 404', async () => {
    const spy = mock(status(403))
    await expect(loadFormats({})).rejects.toThrow('HTTP 403')
    expect(spy).toHaveBeenCalledTimes(1)
    vi.restoreAllMocks()
    const spy2 = mock(status(404))
    await expect(loadFormats({ ref: SHA40 })).rejects.toThrow('HTTP 404')
    expect(spy2).toHaveBeenCalledTimes(1)
  })

  it('rejects an oversized body (content-length and streamed)', async () => {
    mock(ok('x', { 'content-length': String(MAX_FORMATS_BYTES + 1) }))
    await expect(loadFormats({ ref: SHA40 })).rejects.toThrow('exceeds')
    vi.restoreAllMocks()
    mock(ok(new Uint8Array(MAX_FORMATS_BYTES + 1)))
    await expect(loadFormats({ ref: SHA40 })).rejects.toThrow('exceeds')
  })
})
