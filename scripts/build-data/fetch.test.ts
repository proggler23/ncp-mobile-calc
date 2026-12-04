// @vitest-environment node
// cachedText / cachedJson with fetch stubbed. Each test uses its own cache name (under a unique
// directory that is removed afterwards), so nothing outside this run is read or written.
import { rmSync } from 'node:fs'
import path from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CACHE_DIR, cachedJson, cachedText } from './fetch'

const DIR = `vitest-fetch-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
let n = 0
const name = () => `${DIR}/f${n++}.txt`
const URL_ = 'https://www.smogon.com/stats/2026-10/chaos/x-1760.json'

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  fetchMock = vi.fn(async () => new Response('{"a":1}', { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

afterAll(() => {
  rmSync(path.join(CACHE_DIR, 'downloads', DIR), { recursive: true, force: true })
})

describe('cachedText', () => {
  it('downloads with a user agent, returns the text and caches it', async () => {
    const cache = name()
    expect(await cachedText(URL_, cache)).toBe('{"a":1}')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const init = fetchMock.mock.calls[0]![1] as { headers: Record<string, string> }
    expect(init.headers['user-agent']).toContain('ncp-mobile-calc-build-data')
  })

  it('serves a fresh cached file without fetching again', async () => {
    const cache = name()
    await cachedText(URL_, cache)
    expect(await cachedText(URL_, cache)).toBe('{"a":1}')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('re-fetches when the cached file is older than the ttl', async () => {
    const cache = name()
    await cachedText(URL_, cache, 0)
    await cachedText(URL_, cache, 0)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('404 resolves to null and is remembered (no second request)', async () => {
    fetchMock.mockImplementation(async () => new Response('nope', { status: 404 }))
    const cache = name()
    expect(await cachedText(URL_, cache)).toBeNull()
    expect(await cachedText(URL_, cache)).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('a 5xx throws and is not cached (the next call fetches again)', async () => {
    fetchMock.mockImplementation(async () => new Response('down', { status: 503 }))
    const cache = name()
    await expect(cachedText(URL_, cache)).rejects.toThrow(`GET ${URL_} -> 503`)
    fetchMock.mockImplementation(async () => new Response('back', { status: 200 }))
    expect(await cachedText(URL_, cache)).toBe('back')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('a network error propagates to the caller', async () => {
    fetchMock.mockImplementation(async () => {
      throw new TypeError('fetch failed')
    })
    await expect(cachedText(URL_, name())).rejects.toThrow('fetch failed')
  })
})

describe('cachedJson', () => {
  it('parses the downloaded JSON', async () => {
    expect(await cachedJson<{ a: number }>(URL_, name())).toEqual({ a: 1 })
  })

  it('404 resolves to null without parsing', async () => {
    fetchMock.mockImplementation(async () => new Response('', { status: 404 }))
    expect(await cachedJson(URL_, name())).toBeNull()
  })

  it('a 5xx throws', async () => {
    fetchMock.mockImplementation(async () => new Response('', { status: 500 }))
    await expect(cachedJson(URL_, name())).rejects.toThrow('-> 500')
  })
})
