import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HANDOFF_EVENT, HANDOFF_STORAGE_KEY, consumeStoredHandoff } from '@/lib/ninjaHandoff'

// The userscript in tools/userscript/ runs on poe.ninja and on the companion, outside the app's build. These run it against
// stubbed globals and read what it hands over with the app's own reader, so the two ends cannot drift apart.

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const code = read('../../../packages/core/test/reference/ninja-default/code.txt').trim()
const userscript = read('../../../tools/userscript/poe2-companion.user.js')

const PROFILE = 'https://poe.ninja/poe2/profile/Demonad112-2589/forbiddenrites/character/Yykiuy'
const model = { name: 'Yykiuy', class: 'Monk', level: 90, pathOfBuildingExport: code, items: [{ id: 1 }] }

const MODEL_URL = 'https://poe.ninja/api/protected/characters/poe2/profile/characters/Demonad112-2589/forbiddenrites/Yykiuy/model/42'
const OTHER_MODEL_URL = 'https://poe.ninja/api/protected/characters/poe2/profile/characters/Demonad112-2589/forbiddenrites/Other/model/7'

/**
 * A poe.ninja character page as the tools see it: the requests it made (Resource Timing, with another character's model
 * from earlier in the session), the model fetched again, and the code box. No API path is guessed: on 2026-11-30 the
 * old guessed path 404'd on the live site.
 */
function ninjaPage({ modelLoaded = true, modelOk = true, field = code } = {}) {
  const calls: string[] = []
  const fetch = vi.fn(async (url: string) => {
    calls.push(url)
    if (modelOk && url === MODEL_URL) return new Response(JSON.stringify(model), { status: 200 })
    return new Response('challenge', { status: 403 })
  })
  const entries = [{ name: 'https://web.poecdn.com/icon.png' }, ...(modelLoaded ? [{ name: MODEL_URL }] : []), { name: OTHER_MODEL_URL }]
  const performance = { getEntriesByType: () => entries, setResourceTimingBufferSize: vi.fn() }
  const fields = [{ value: '' }, { value: field }]
  return { calls, fetch, performance, querySelectorAll: () => fields }
}

afterEach(() => {
  vi.unstubAllGlobals()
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
  /** Runs the script on a poe.ninja character page and presses its button. */
  async function pressButton(page: ReturnType<typeof ninjaPage>) {
    const gm = gmStore()
    const alert = vi.fn()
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
    const body = { appendChild: vi.fn(), innerText: '' }
    runUserscript(
      gm,
      { hostname: 'poe.ninja', pathname: new URL(PROFILE).pathname, href: `${PROFILE}#x`, hash: '#x' },
      {
        fetch: page.fetch,
        performance: page.performance,
        PerformanceObserver: undefined,
        alert,
        setInterval: vi.fn(),
        document: {
          body,
          querySelectorAll: page.querySelectorAll,
          getElementById: () => null,
          createElement: () => button,
          addEventListener: (_t: string, cb: () => void) => (onReady = cb),
        },
      },
    )
    onReady?.()
    expect(body.appendChild).toHaveBeenCalledWith(button)
    click?.()
    await vi.waitFor(() => expect(gm.GM_openInTab.mock.calls.length + alert.mock.calls.length).toBeGreaterThan(0))
    await vi.waitFor(() => expect(button.disabled).toBe(false))
    return { gm, alert, stored: gm.values.get('poe2-handoff') as Record<string, unknown> | undefined }
  }

  it("poe.ninja: hands over the model the page loaded, and not another character's, then opens #handoff", async () => {
    const page = ninjaPage()
    const { gm, alert, stored } = await pressButton(page)
    expect(alert).not.toHaveBeenCalled()
    expect(page.calls).toEqual([MODEL_URL])
    expect(gm.GM_openInTab.mock.calls[0]![0]).toBe('https://upgraded-disco-companion.pages.dev/character/#handoff')
    expect(stored).toEqual(expect.objectContaining({ v: 1, code, charModel: model, url: PROFILE }))
    expect(typeof stored!.at).toBe('number')
  })

  it("poe.ninja: falls back to the page's PoB code box when the model is refused", async () => {
    const { alert, stored } = await pressButton(ninjaPage({ modelOk: false }))
    expect(alert).not.toHaveBeenCalled()
    expect(stored).toEqual(expect.objectContaining({ v: 1, code, url: PROFILE }))
    expect('charModel' in stored!).toBe(false)
  })

  it('poe.ninja: says to wait when the page shows only a cut-off code, and stores nothing', async () => {
    const page = ninjaPage({ modelLoaded: false, field: 'eNrtPdt2nLiyz9NfwfJa-7zE40iA' })
    const { gm, alert, stored } = await pressButton(page)
    expect(alert).toHaveBeenCalledWith(expect.stringMatching(/No PoB code on this page yet/))
    expect(gm.GM_openInTab).not.toHaveBeenCalled()
    expect(stored).toBeUndefined()
    expect(page.calls).toEqual([])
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
