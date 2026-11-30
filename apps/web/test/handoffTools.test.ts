import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { NINJA_DAMAGE_ORDER, SLOTS, STAT_IDS, pobToCharModel, type CharModel } from '@poe2/core'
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
/** Other JSON the page loaded: one it serves again, one it refuses, and an event stream that never ends. */
const LOOKUP_URL = 'https://poe.ninja/poe2/api/data/index-state'
const REFUSED_URL = 'https://poe.ninja/api/protected/characters/poe2/profile/characters/Demonad112-2589/forbiddenrites/Yykiuy/history'
const EVENTS_URL = 'https://poe.ninja/poe2/api/events/character/Demonad112-2589/forbiddenrites/Yykiuy'
const lookup = { economyLeagues: [{ name: 'Rise of the Abyssal', url: 'abyss' }] }

/**
 * A poe.ninja character page as the tools see it: the requests it made (Resource Timing, with another character's model
 * from earlier in the session, a refused request and an event stream), what it serves again, and the code box. No API
 * path is guessed: on 2026-11-30 the old guessed path 404'd on the live site.
 */
function ninjaPage({ modelLoaded = true, modelOk = true, field = code } = {}) {
  const calls: string[] = []
  const fetch = vi.fn(async (url: string) => {
    calls.push(url)
    if (modelOk && url === MODEL_URL) return new Response(JSON.stringify(model), { status: 200 })
    if (url === LOOKUP_URL) return new Response(JSON.stringify(lookup), { status: 200 })
    return new Response('challenge', { status: 403 })
  })
  const entries = [
    { name: 'https://web.poecdn.com/icon.png' },
    ...(modelLoaded ? [{ name: MODEL_URL }] : []),
    { name: OTHER_MODEL_URL },
    { name: LOOKUP_URL },
    { name: REFUSED_URL },
    { name: EVENTS_URL },
  ]
  const performance = { getEntriesByType: () => entries, setResourceTimingBufferSize: vi.fn() }
  const fields = [{ value: '' }, { value: field }]
  const querySelectorAll = (sel: string) => (sel === 'input, textarea' ? fields : [])
  return { calls, fetch, performance, querySelectorAll }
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

interface FakeEl {
  tag: string
  id: string
  type?: string
  style: Record<string, string>
  textContent: string
  disabled: boolean
  children: FakeEl[]
  click?: () => void
  appendChild: (c: FakeEl) => void
  addEventListener: (t: string, cb: () => void) => void
  remove: () => void
}

function fakeEl(tag: string): FakeEl {
  const el: FakeEl = {
    tag,
    id: '',
    style: {},
    textContent: '',
    disabled: false,
    children: [],
    appendChild: (c) => void el.children.push(c),
    addEventListener: (t, cb) => {
      if (t === 'click') el.click = cb
    },
    remove: vi.fn(),
  }
  return el
}

describe('userscript', () => {
  /** Runs the script on a poe.ninja character page and presses its button. */
  async function pressButton(page: ReturnType<typeof ninjaPage>) {
    const gm = gmStore()
    const alert = vi.fn()
    let onReady: (() => void) | undefined
    const made: FakeEl[] = []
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
          createElement: (tag: string) => {
            const el = fakeEl(tag)
            made.push(el)
            return el
          },
          addEventListener: (_t: string, cb: () => void) => (onReady = cb),
        },
      },
    )
    onReady?.()
    const bar = made.find((e) => e.id === 'poe2-companion-bar')
    const button = made.find((e) => e.id === 'poe2-companion-open')
    expect(body.appendChild).toHaveBeenCalledWith(bar)
    expect(bar!.children.map((c) => c.textContent)).toEqual(['Open in Companion', 'Save character sheet'])
    button!.click?.()
    await vi.waitFor(() => expect(gm.GM_openInTab.mock.calls.length + alert.mock.calls.length).toBeGreaterThan(0))
    await vi.waitFor(() => expect(button!.disabled).toBe(false))
    return { gm, alert, stored: gm.values.get('poe2-handoff') as Record<string, unknown> | undefined }
  }

  it("poe.ninja: hands over the model the page loaded, and not another character's, then opens #handoff", async () => {
    const page = ninjaPage()
    const { gm, alert, stored } = await pressButton(page)
    expect(alert).not.toHaveBeenCalled()
    // Only what the page itself requested: no other character's model, no event stream, no guessed path.
    expect(page.calls.sort()).toEqual([LOOKUP_URL, MODEL_URL, REFUSED_URL].sort())
    expect(gm.GM_openInTab.mock.calls[0]![0]).toBe('https://upgraded-disco-companion.pages.dev/character/#handoff')
    expect(stored).toEqual(expect.objectContaining({ v: 1, code, charModel: model, url: PROFILE }))
    expect(typeof stored!.at).toBe('number')
  })

  it('poe.ninja: hands over the other JSON the page loaded as extras, and the app reads them', async () => {
    const { stored } = await pressButton(ninjaPage())
    const extras = stored!.extras as { capturedWith: string; resources: Array<Record<string, unknown>> }
    expect(extras.capturedWith).toMatch(/^poe2-companion 1\.2\./)
    expect(extras.resources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ url: LOOKUP_URL, status: 'ok', json: lookup }),
        { url: REFUSED_URL, status: 'refused' },
      ]),
    )
    const ls = memoryLocalStorage()
    ls.setItem(HANDOFF_STORAGE_KEY, JSON.stringify(stored))
    const r = consumeStoredHandoff(ls)
    expect(r?.ok && r.handoff.extras?.resources).toEqual(expect.arrayContaining([expect.objectContaining({ url: LOOKUP_URL, json: lookup })]))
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

/** The userscript's pieces, read through its test hook (it runs neither side when GM_info is absent and the hook is set). */
interface ScriptApi {
  VERSION: string
  SLOT_NAMES: Record<string, string>
  SLOT_WEAPON_SET: Record<string, number>
  STAT_NAMES: Record<string, string>
  NINJA_DAMAGE_ORDER: string[]
  buildSheet: (c: Record<string, unknown>) => string
  capturePage: (doc: unknown, opts?: Record<string, unknown>) => Promise<CapturedPage>
  pageReport: (page: CapturedPage) => Promise<Record<string, unknown>>
  fitExtras: (extras: Record<string, unknown>, budget: number) => Record<string, unknown> | null
  apiUrls: (entries: Array<{ name: string }>, who: { name: string }) => { model: string | null; others: string[] }
}
interface CapturedPage {
  pageText: string
  sections: Array<{ title: string; text: string }>
  tooltips: Array<{ label: string; text: string }>
  stats: { headings: number; itemIcons: number; tooltipHits: number; codeBox: boolean }
}

function loadApi(): ScriptApi {
  const hook = {} as ScriptApi
  vi.stubGlobal('__POE2_COMPANION_TEST__', hook)
  new Function(userscript)()
  vi.unstubAllGlobals()
  return hook
}

describe('userscript pieces', () => {
  let api: ScriptApi
  let full: CharModel
  beforeAll(async () => {
    api = loadApi()
    full = await pobToCharModel(code)
  })

  it('keeps its slot, stat and damage-order maps equal to core', () => {
    for (const [id, def] of Object.entries(SLOTS)) {
      expect(api.SLOT_NAMES[id]).toBe(def.label)
      expect(api.SLOT_WEAPON_SET[id]).toBe(def.weaponSet)
    }
    expect(Object.keys(api.SLOT_NAMES).sort()).toEqual(Object.keys(SLOTS).sort())
    expect(Object.fromEntries(Object.entries(STAT_IDS).map(([id, d]) => [id, d.label]))).toEqual(api.STAT_NAMES)
    expect(api.NINJA_DAMAGE_ORDER.map((t) => t.toLowerCase())).toEqual([...NINJA_DAMAGE_ORDER])
  })

  it('splits what the page requested: this character’s model, other /api/ JSON; not streams or other characters', () => {
    const r = api.apiUrls(
      [{ name: 'https://web.poecdn.com/x.png' }, { name: MODEL_URL }, { name: OTHER_MODEL_URL }, { name: LOOKUP_URL }, { name: EVENTS_URL }, { name: 'https://poe.ninja/poe2/builds' }],
      { name: 'Yykiuy' },
    )
    expect(r).toEqual({ model: MODEL_URL, others: [LOOKUP_URL] })
  })

  it('sheet: every slot, skill, gem, resistance, socketed rune and the code, from a real character', () => {
    const md = api.buildSheet({ model: full, code, url: PROFILE, at: 0, page: null, resources: [] })
    for (const item of full.items ?? []) expect(md).toContain(`### ${SLOTS[item.itemSlot]!.label}`)
    expect(md).toContain('**Skull Song** — Skullcrusher Quarterstaff · Rare · item level 80')
    expect(md).toContain('Soul Core of Topotante')
    expect(md).toContain('  - Adds 78 to 107 Cold Damage')
    expect(md).toContain('Storm Wave (level 19, quality 20%)')
    expect(md).toContain('Supports: Branching Fissures II')
    expect(md).toContain('Hit DPS 186,706')
    expect(md).toMatch(/\| Fire \| [\d.]+% \|/)
    expect(md).toContain('## Jewels')
    expect(md).toContain('Heart of the Well')
    expect(md).toContain('## Flasks and charms')
    expect(md).toContain('Sanguis Heroum')
    expect(md.trimEnd().endsWith('```')).toBe(true)
    expect(md).toContain(code)
  })

  it("sheet: damage splits in poe.ninja's tuple order, breakdowns with their sources, passives and keystones", () => {
    const model = {
      name: 'Yykiuy',
      class: 'Invoker',
      skills: [{ allGems: [{ name: 'Ice Strike', itemData: { properties: [{ name: 'Level', values: [['20 (Max)', 0]] }] } }], dps: [{ name: 'Ice Strike', dps: 1000, damageTypes: [10, 20, 30, 40, 0] }] }],
      breakdowns: { sources: [[0], [2, 'Helmet'], [1, 'Passive tree']], stats: { '0': { base: 100, inc: 12, more: 1, total: 112, basePercent: false, mods: [[0, 45, 1], [1, 12, 2]] } } },
      passiveCounts: { passives: 109, ascendancy: 8 },
      keystones: [{ name: 'Resolute Technique' }],
      useSecondWeaponSet: true,
      items: [{ itemSlot: 15, itemData: { name: 'X', typeLine: 'Spear', properties: [{ name: 'Physical Damage', values: [['10-20', 0]] }, { name: '{0} Attacks per Second', values: [['1.50', 0]], displayMode: 3 }], requirements: [{ name: 'Level', values: [['45', 0]] }] } }],
    }
    const md = api.buildSheet({ model, at: 0 })
    // tuple [phys, lightning, cold, fire, chaos] = [10, 20, 30, 40, 0]
    expect(md).toContain('Hit damage: Fire 40% · Cold 30% · Lightning 20% · Physical 10%')
    expect(md).toContain('Ice Strike (level 20 (Max))')
    expect(md).toContain('**Life**: total 112 · base 100 · increased 12% · more 1')
    expect(md).toContain('- +45 flat — Item: Helmet')
    expect(md).toContain('- 12% increased — Passive: Passive tree')
    expect(md).toContain('| Passive points | 109 |')
    expect(md).toContain('Keystones: Resolute Technique')
    expect(md).toContain('### Main Hand (weapon set 2, live)')
    expect(md).toContain('- Properties: Physical Damage: 10-20; 1.50 Attacks per Second')
    expect(md).toContain('- Requires: Level 45')
  })

  it("sheet: without poe.ninja's model it says so and gives the page's own text and tooltips", () => {
    const page = { pageText: 'all', sections: [{ title: 'Equipment', text: 'Helmet\nSome Hood' }], tooltips: [{ label: 'Some Hood', text: 'Some Hood\n+50 to maximum Life' }] }
    const md = api.buildSheet({ model: null, code, at: 0, page })
    expect(md).toContain("poe.ninja's character model wasn't available")
    expect(md).toContain('### Equipment')
    expect(md).toContain('+50 to maximum Life')
    expect(md).toContain(code)
  })

  it('fits extras into the budget: largest resource first, then tooltips, and lists what went', () => {
    const extras = {
      capturedWith: 'x',
      resources: [
        { url: 'https://poe.ninja/api/a', status: 'ok', bytes: 10, json: { a: 'x'.repeat(100) } },
        { url: 'https://poe.ninja/api/b', status: 'ok', bytes: 10, json: { b: 'y'.repeat(5000) } },
      ],
      page: { pageText: 'p', sections: [], tooltips: [{ label: 'l', text: 'z'.repeat(400) }], stats: {} },
    }
    const fit = api.fitExtras(extras, 1200)!
    expect(fit.resources).toEqual([extras.resources[0], { url: 'https://poe.ninja/api/b', status: 'dropped', bytes: 10 }])
    expect(fit.dropped).toEqual(['resource https://poe.ninja/api/b'])
    expect(JSON.stringify(fit).length).toBeLessThanOrEqual(1200)
    const tighter = api.fitExtras(extras, 500)!
    expect(tighter.dropped).toEqual(expect.arrayContaining(['resource https://poe.ninja/api/b', 'resource https://poe.ninja/api/a', 'item tooltips']))
    expect(api.fitExtras(extras, 10)).toBeNull()
  })

  /** A tiny DOM: elements with text, a parent chain, and a tooltip that appears on mouseover for one item. */
  function fakeDom() {
    type N = { tagName: string; innerText: string; parentElement: N | null; kids: N[]; attrs: Record<string, string>; src?: string; querySelectorAll: (s: string) => N[]; closest?: (s: string) => N | null; getAttribute: (k: string) => string | null; dispatchEvent: (e: Event) => boolean; getBoundingClientRect: () => { width: number; height: number } }
    const tips: N[] = []
    const all: N[] = []
    const node = (tagName: string, innerText: string, parent: N | null, attrs: Record<string, string> = {}): N => {
      const n: N = {
        tagName,
        innerText,
        parentElement: parent,
        kids: [],
        attrs,
        querySelectorAll: (sel) => (sel.startsWith('h1') ? descendants(n).filter((d) => /^H\d$/.test(d.tagName)) : []),
        getAttribute: (k) => n.attrs[k] ?? null,
        dispatchEvent: (e) => {
          if (e.type === 'mouseover' && n.attrs['data-tip']) tips.push(node('DIV', n.attrs['data-tip'], null))
          if (e.type === 'mouseleave') tips.length = 0
          return true
        },
        getBoundingClientRect: () => ({ width: 10, height: 10 }),
      }
      if (parent) parent.kids.push(n)
      all.push(n)
      return n
    }
    const descendants = (n: N): N[] => n.kids.flatMap((k) => [k, ...descendants(k)])
    const body = node('BODY', `Equipment\nHelmet\nSkills\nStorm Wave\n${code}`, null)
    const gearBox = node('SECTION', 'Equipment\nHelmet', body)
    node('H2', 'Equipment', gearBox)
    const a = node('A', 'Helmet', gearBox, { 'data-tip': 'Some Hood\n+50 to maximum Life' })
    const img = node('IMG', '', a, { alt: 'Some Hood', src: 'https://web.poecdn.com/gen/image/hood.png' })
    img.closest = () => a
    const b = node('A', 'Gloves', gearBox)
    const img2 = node('IMG', '', b, { alt: 'Gloves', src: 'https://web.poecdn.com/gen/image/gloves.png' })
    img2.closest = () => b
    const skillBox = node('SECTION', 'Skills\nStorm Wave', body)
    node('H2', 'Skills', skillBox)
    const doc = {
      body,
      querySelectorAll: (sel: string) => {
        if (sel.startsWith('h1')) return all.filter((n) => /^H\d$/.test(n.tagName))
        if (sel === 'img') return all.filter((n) => n.tagName === 'IMG')
        if (sel === 'input, textarea') return [{ value: code }]
        return tips.slice()
      },
    }
    return doc
  }

  it('page capture: text, one section per heading, and the tooltip of each item that shows one', async () => {
    vi.stubGlobal('MouseEvent', class extends Event {})
    vi.stubGlobal('FocusEvent', class extends Event {})
    vi.stubGlobal('window', {})
    const page = await api.capturePage(fakeDom(), { tooltips: true, wait: async () => {} })
    expect(page.pageText).toContain('Storm Wave')
    expect(page.pageText).toContain('[PoB code: see the code section]')
    expect(page.pageText).not.toContain(code.slice(0, 40))
    expect(page.sections).toEqual([
      { title: 'Equipment', text: 'Equipment\nHelmet' },
      { title: 'Skills', text: 'Skills\nStorm Wave' },
    ])
    expect(page.tooltips).toEqual([{ label: 'Some Hood', text: 'Some Hood\n+50 to maximum Life' }])
    expect(page.stats).toEqual({ headings: 2, itemIcons: 2, tooltipHits: 1, codeBox: true })
  })

  it('page capture: a page whose DOM throws still gives an (empty) capture, never an error', async () => {
    const doc = {
      body: null,
      querySelectorAll: () => {
        throw new Error('changed page')
      },
    }
    const page = await api.capturePage(doc, { tooltips: true, wait: async () => {} })
    expect(page).toEqual({ pageText: '', sections: [], tooltips: [], stats: { headings: 0, itemIcons: 0, tooltipHits: 0, codeBox: false } })
  })

  it('page report: what loaded and its shape, with the account and character names replaced, and no values', async () => {
    const page = ninjaPage()
    vi.stubGlobal('location', { hostname: 'poe.ninja', pathname: new URL(PROFILE).pathname, href: PROFILE })
    vi.stubGlobal('performance', page.performance)
    vi.stubGlobal('fetch', page.fetch)
    const report = await api.pageReport({ pageText: 'x', sections: [{ title: 'Yykiuy', text: 'secret' }], tooltips: [], stats: { headings: 1, itemIcons: 0, tooltipHits: 0, codeBox: true } })
    const text = JSON.stringify(report)
    expect(text).not.toMatch(/Yykiuy|Demonad112|secret|Rise of the Abyssal|Monk/)
    expect(text).not.toContain(code.slice(0, 40))
    expect(report.page).toBe('/poe2/profile/<account>/forbiddenrites/character/<character>')
    expect(report.json).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ url: LOOKUP_URL, status: 'ok', shape: { economyLeagues: ['array(1)', { name: 'string', url: 'string' }] } }),
        expect.objectContaining({ url: expect.stringContaining('/<character>/model/42'), status: 'ok' }),
      ]),
    )
  })
})
