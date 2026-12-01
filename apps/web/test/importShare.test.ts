import { describe, expect, it, vi, afterEach } from 'vitest'
import { BACKOFF_SECONDS, fetchableSiteLink, fetchSiteCode, findProfileUrl, importProfile, sharedProfileUrl } from '../src/components/ImportBar'

const URL_OK = 'https://poe.ninja/poe2/profile/Acct-1234/forbiddenrites/character/Name'

describe('share target', () => {
  it('finds a profile URL in free text and trims trailing punctuation', () => {
    expect(findProfileUrl(`Check my build ${URL_OK}.`)).toBe(URL_OK)
    expect(findProfileUrl('no url here')).toBeNull()
    expect(findProfileUrl('https://example.com/poe2/profile/a/b/character/c')).toBeNull()
    expect(findProfileUrl(null)).toBeNull()
  })

  it('reads ?url= first, then a URL inside ?text=', () => {
    expect(sharedProfileUrl(`?url=${encodeURIComponent(URL_OK)}`)).toBe(URL_OK)
    expect(sharedProfileUrl(`?text=${encodeURIComponent(`look ${URL_OK} wow`)}`)).toBe(URL_OK)
    expect(sharedProfileUrl('?title=x')).toBeNull()
  })
})

describe('busy backoff', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  const res = (status: number, headers: Record<string, string> = {}, body: unknown = {}) => ({
    status,
    ok: status < 300,
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
    json: async () => body,
  })

  it('retries a 503 three times with a visible countdown, then gives the error', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('navigator', { onLine: true })
    const fetchMock = vi.fn(async () => res(503, {}, { error: 'busy' }))
    vi.stubGlobal('fetch', fetchMock)
    const seen: Array<{ seconds: number; step: number } | null> = []
    const p = importProfile(URL_OK, { onBusy: (i) => seen.push(i && { seconds: i.seconds, step: i.step }) })
    await vi.advanceTimersByTimeAsync(BACKOFF_SECONDS.reduce((a, b) => a + b, 0) * 1000 + 100)
    const out = await p
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(seen.filter(Boolean).map((s) => s!.step)).toContain(3)
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.error).toMatch(/still busy/)
  })

  it('Cancel stops the wait without an error', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('navigator', { onLine: true })
    vi.stubGlobal('fetch', vi.fn(async () => res(429, { 'retry-after': '10' })))
    const ctl = new AbortController()
    const p = importProfile(URL_OK, { signal: ctl.signal })
    await vi.advanceTimersByTimeAsync(1500)
    ctl.abort()
    const out = await p
    expect(out).toMatchObject({ ok: false, cancelled: true })
  })
})

describe('siteLinkError', () => {
  it('names the build site of a pasted link and says to paste the code', async () => {
    const { siteLinkError } = await import('../src/components/ImportBar')
    expect(siteLinkError('https://pobb.in/AbCdEf123')).toMatch(/^Open the pobb\.in link, copy its PoB code/)
    expect(siteLinkError('https://poe.ninja/poe2/pob/1a2b')).toMatch(/poe\.ninja link/)
    expect(siteLinkError('eNr' + 'A'.repeat(120))).toBeNull()
  })
})

describe('build-site links', () => {
  const CODE = 'eNr' + 'A'.repeat(150)
  const link = { site: 'pobbin', id: '_f7tT-Q58NvD' } as const
  const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => ({
    status,
    ok: status < 300,
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
    json: async () => body,
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('treats fetchable sites as links and leaves poe.ninja and codes alone', () => {
    expect(fetchableSiteLink('https://pobb.in/_f7tT-Q58NvD')).toEqual(link)
    expect(fetchableSiteLink('https://poe.ninja/poe2/pob/1a2b')).toBeNull()
    expect(fetchableSiteLink(CODE)).toBeNull()
  })

  it('accepts a shared build-site link alongside profile URLs', () => {
    expect(sharedProfileUrl(`?text=${encodeURIComponent('my build https://pobb.in/_f7tT-Q58NvD !')}`)).toBe('https://pobb.in/_f7tT-Q58NvD')
    expect(sharedProfileUrl(`?url=${encodeURIComponent('https://pobb.in/_f7tT-Q58NvD')}`)).toBe('https://pobb.in/_f7tT-Q58NvD')
    expect(sharedProfileUrl(`?url=${encodeURIComponent('https://poe.ninja/poe2/pob/1a2b')}`)).toBeNull()
  })

  it('calls the proxy with site and id and returns the code', async () => {
    const fetchMock = vi.fn<(url: string) => Promise<ReturnType<typeof reply>>>(async () => reply(200, { code: CODE }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await fetchSiteCode(link)).toEqual({ ok: true, code: CODE })
    expect(String(fetchMock.mock.calls[0]![0])).toMatch(/\/api\/pob-link\?site=pobbin&id=_f7tT-Q58NvD$/)
  })

  it('retries a busy answer with the shared backoff, then gives up', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn(async () => reply(503, { error: 'busy' }, { 'retry-after': '1' }))
    vi.stubGlobal('fetch', fetchMock)
    const p = fetchSiteCode(link)
    await vi.advanceTimersByTimeAsync(10_000)
    const out = await p
    expect(out).toMatchObject({ ok: false })
    expect(fetchMock).toHaveBeenCalledTimes(BACKOFF_SECONDS.length + 1)
  })

  it('passes on the proxy message for a 404 and rejects a non-code answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(404, { error: 'That link has no build.' })))
    expect(await fetchSiteCode(link)).toEqual({ ok: false, error: 'That link has no build.' })
    vi.stubGlobal('fetch', vi.fn(async () => reply(200, { code: 'nope' })))
    expect(await fetchSiteCode(link)).toMatchObject({ ok: false })
  })

  it('stops when cancelled', async () => {
    const ctl = new AbortController()
    ctl.abort()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('aborted') }))
    expect(await fetchSiteCode(link, { signal: ctl.signal })).toMatchObject({ ok: false, cancelled: true })
  })
})
