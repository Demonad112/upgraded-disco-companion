import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toBookmarklet } from '../scripts/copy-tools.mjs'
import { HANDOFF_EVENT, HANDOFF_STORAGE_KEY, consumeStoredHandoff, decodeInlineHandoff, handoffHashKind } from '@/lib/ninjaHandoff'

// The tools in tools/userscript/ run on poe.ninja and on the companion, outside the app's build. These run them against
// stubbed globals and read what they hand over with the app's own reader, so the two ends cannot drift apart.

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const code = read('../../../packages/core/test/reference/ninja-default/code.txt').trim()
const userscript = read('../../../tools/userscript/poe2-companion.user.js')
const bookmarkletSource = read('../../../tools/userscript/bookmarklet.js')

const PROFILE = 'https://poe.ninja/poe2/profile/Demonad112-2589/forbiddenrites/character/Yykiuy'
const model = { name: 'Yykiuy', class: 'Monk', level: 90, pathOfBuildingExport: code, items: [{ id: 1 }] }

/** poe.ninja's two endpoints: an event stream that never closes (first frame split across chunks), then the model. */
function ninjaFetch() {
  const calls: string[] = []
  const fn = vi.fn(async (url: string) => {
    calls.push(url)
    if (url.startsWith('/poe2/api/events/character/')) {
      const enc = new TextEncoder()
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(enc.encode(': keep-alive\n\nda'))
          c.enqueue(enc.encode('ta: {"version": 42}\n\n'))
          // Left open, like poe.ninja's stream.
        },
      })
      return new Response(body, { status: 200 })
    }
    if (url.endsWith('/model/42')) return new Response(JSON.stringify(model), { status: 200 })
    return new Response('nope', { status: 404 })
  })
  return { fn, calls }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('bookmarklet', () => {
  it('builds into a javascript: URL that parses', () => {
    const url: string = toBookmarklet(bookmarkletSource)
    expect(url.startsWith('javascript:')).toBe(true)
    expect(() => new Function(decodeURIComponent(url.slice('javascript:'.length)))).not.toThrow()
  })

  it('reads the character on poe.ninja and opens a #handoff= link the page decodes', async () => {
    const { fn, calls } = ninjaFetch()
    const assign = vi.fn()
    const alert = vi.fn()
    vi.stubGlobal('fetch', fn)
    vi.stubGlobal('alert', alert)
    vi.stubGlobal('location', { hostname: 'poe.ninja', pathname: new URL(PROFILE).pathname, href: `${PROFILE}#x`, assign })
    new Function(decodeURIComponent(toBookmarklet(bookmarkletSource).slice('javascript:'.length)))()
    await vi.waitFor(() => expect(assign).toHaveBeenCalled())
    expect(alert).not.toHaveBeenCalled()
    expect(calls).toEqual([
      '/poe2/api/events/character/Demonad112-2589/forbiddenrites/Yykiuy',
      '/poe2/api/profile/characters/Demonad112-2589/forbiddenrites/Yykiuy/model/42',
    ])
    const opened = new URL(assign.mock.calls[0]![0] as string)
    expect(opened.origin + opened.pathname).toBe('https://upgraded-disco-companion.pages.dev/character/')
    const kind = handoffHashKind(opened.hash)
    expect(kind?.kind).toBe('inline')
    const r = await decodeInlineHandoff(kind && kind.kind === 'inline' ? kind.data : '')
    expect(r).toEqual({ ok: true, handoff: expect.objectContaining({ v: 1, code, charModel: model, url: PROFILE }) })
  })

  it('says to open a character when run anywhere else', () => {
    const alert = vi.fn()
    vi.stubGlobal('alert', alert)
    vi.stubGlobal('location', { hostname: 'example.test', pathname: '/', href: 'https://example.test/' })
    new Function(decodeURIComponent(toBookmarklet(bookmarkletSource).slice('javascript:'.length)))()
    expect(alert).toHaveBeenCalledWith(expect.stringMatching(/open a character/))
  })
})

/** Tampermonkey's GM storage, shared by every "tab" in a test. */
function gmStore() {
  const values = new Map<string, unknown>()
  const listeners: Array<(name: string, old: unknown, value: unknown, remote: boolean) => void> = []
  return {
    values,
    listeners,
    GM_setValue: vi.fn((k: string, v: unknown) => void values.set(k, v)),
    GM_getValue: vi.fn((k: string, d: unknown) => (values.has(k) ? values.get(k) : d)),
    GM_deleteValue: vi.fn((k: string) => void values.delete(k)),
    GM_openInTab: vi.fn(),
    GM_addValueChangeListener: vi.fn((_k: string, cb: (typeof listeners)[number]) => void listeners.push(cb)),
  }
}

function memoryLocalStorage() {
  const m = new Map<string, string>()
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}

function runUserscript(gm: ReturnType<typeof gmStore>, loc: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const names = ['GM_setValue', 'GM_getValue', 'GM_deleteValue', 'GM_openInTab', 'GM_addValueChangeListener'] as const
  for (const [k, v] of Object.entries(extra)) vi.stubGlobal(k, v)
  vi.stubGlobal('location', loc)
  new Function(...names, userscript)(...names.map((n) => gm[n]))
}

describe('userscript', () => {
  it('poe.ninja: the button stores the hand-off in GM storage and opens #handoff', async () => {
    const gm = gmStore()
    const { fn } = ninjaFetch()
    let onReady: (() => void) | undefined
    let click: (() => void) | undefined
    const button = {
      id: '',
      style: {} as Record<string, string>,
      textContent: '',
      disabled: false,
      addEventListener: (_t: string, cb: () => void) => (click = cb),
      remove: vi.fn(),
    }
    const body = { appendChild: vi.fn() }
    runUserscript(
      gm,
      { hostname: 'poe.ninja', pathname: new URL(PROFILE).pathname, href: PROFILE, hash: '' },
      {
        fetch: fn,
        alert: vi.fn(),
        setInterval: vi.fn(),
        document: {
          body,
          getElementById: () => null,
          createElement: () => button,
          addEventListener: (_t: string, cb: () => void) => (onReady = cb),
        },
      },
    )
    onReady?.()
    expect(body.appendChild).toHaveBeenCalledWith(button)
    click?.()
    await vi.waitFor(() => expect(gm.GM_openInTab).toHaveBeenCalled())
    expect(gm.GM_openInTab.mock.calls[0]![0]).toBe('https://upgraded-disco-companion.pages.dev/character/#handoff')
    const stored = gm.values.get('poe2-handoff') as Record<string, unknown>
    expect(stored).toEqual(expect.objectContaining({ v: 1, code, charModel: model, url: PROFILE }))
    expect(typeof stored.at).toBe('number')
  })

  it('companion: the #handoff tab moves it into localStorage once, fires the event, and clears GM storage', () => {
    const gm = gmStore()
    gm.values.set('poe2-handoff', { v: 1, code, charModel: model, url: PROFILE, at: Date.now() })
    const ls = memoryLocalStorage()
    const events: string[] = []
    runUserscript(
      gm,
      { hostname: 'upgraded-disco-companion.pages.dev', pathname: '/character/', hash: '#handoff' },
      {
        localStorage: ls,
        document: { readyState: 'complete' },
        window: { dispatchEvent: (e: Event) => events.push(e.type), addEventListener: vi.fn() },
      },
    )
    expect(events).toEqual([HANDOFF_EVENT])
    expect(gm.values.has('poe2-handoff')).toBe(false)
    const r = consumeStoredHandoff(ls)
    expect(r).toEqual({ ok: true, handoff: expect.objectContaining({ code, charModel: model, url: PROFILE }) })
    expect(ls.m.has(HANDOFF_STORAGE_KEY)).toBe(false)
  })

  it('companion: a #handoff tab that loaded first takes the entry when it arrives; other tabs leave it', () => {
    const late = gmStore()
    const ls = memoryLocalStorage()
    const win = { dispatchEvent: vi.fn(), addEventListener: vi.fn() }
    runUserscript(late, { hostname: 'localhost', pathname: '/character/', hash: '#handoff' }, { localStorage: ls, document: { readyState: 'complete' }, window: win })
    const payload = { v: 1, code, at: Date.now() }
    late.values.set('poe2-handoff', payload)
    late.listeners.forEach((cb) => cb('poe2-handoff', undefined, payload, true))
    expect(ls.m.has(HANDOFF_STORAGE_KEY)).toBe(true)
    expect(late.values.has('poe2-handoff')).toBe(false)

    const other = gmStore()
    const ls2 = memoryLocalStorage()
    runUserscript(other, { hostname: 'localhost', pathname: '/atlas/', hash: '' }, { localStorage: ls2, document: { readyState: 'complete' }, window: win })
    other.values.set('poe2-handoff', payload)
    other.listeners.forEach((cb) => cb('poe2-handoff', undefined, payload, true))
    expect(ls2.m.size).toBe(0)
    expect(other.values.has('poe2-handoff')).toBe(true)
  })
})
