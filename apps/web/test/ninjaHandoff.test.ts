import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  HANDOFF_EXTRAS_KEY,
  HANDOFF_MAX_AGE_MS,
  HANDOFF_STORAGE_KEY,
  consumeStoredHandoff,
  keepHandoffExtras,
  parseExtras,
  handoffError,
  isHandoffHash,
  handoffToImport,
  parseHandoff,
} from '@/lib/ninjaHandoff'

const code = readFileSync(
  fileURLToPath(new URL('../../../packages/core/test/reference/ninja-default/code.txt', import.meta.url)),
  'utf8',
).trim()

const NOW = 1_800_000_000_000
const URL_ = 'https://poe.ninja/poe2/profile/Demonad112-2589/forbiddenrites/character/Yykiuy'
const charModel = { name: 'Yykiuy', class: 'Monk', level: 90, items: [] }

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    removeItem: (k: string) => void map.delete(k),
  }
}

describe('parseHandoff', () => {
  it('accepts a fresh payload with code, model and profile url', () => {
    const r = parseHandoff({ v: 1, code, charModel, url: URL_, at: NOW - 1000 }, NOW)
    expect(r).toEqual({ ok: true, handoff: { v: 1, code, charModel, url: URL_, at: NOW - 1000 } })
  })

  it('accepts code alone and strips whitespace a copy added', () => {
    const r = parseHandoff({ v: 1, code: `${code.slice(0, 50)}\n${code.slice(50)}`, at: NOW }, NOW)
    expect(r.ok && r.handoff.code).toBe(code)
    expect(r.ok && r.handoff.charModel).toBeUndefined()
  })

  it.each([
    ['not an object', 'x'],
    ['an array', []],
    ['another version', { v: 2, code, at: NOW }],
    ['no code', { v: 1, at: NOW }],
    ['text that is not a code', { v: 1, code: 'hello world', at: NOW }],
    ['a model that is an array', { v: 1, code, charModel: [], at: NOW }],
    ['a model that is a string', { v: 1, code, charModel: '{}', at: NOW }],
    ['no send time', { v: 1, code }],
    ['a send time that is not a number', { v: 1, code, at: 'now' }],
  ])('rejects %s', (_label, raw) => {
    expect(parseHandoff(raw, NOW)).toEqual({ ok: false, reason: 'invalid' })
  })

  it('rejects a payload older than the window, and one from the future', () => {
    expect(parseHandoff({ v: 1, code, at: NOW - HANDOFF_MAX_AGE_MS - 1 }, NOW)).toEqual({ ok: false, reason: 'stale' })
    expect(parseHandoff({ v: 1, code, at: NOW - HANDOFF_MAX_AGE_MS }, NOW).ok).toBe(true)
    expect(parseHandoff({ v: 1, code, at: NOW + 5 * 60_000 }, NOW)).toEqual({ ok: false, reason: 'stale' })
  })

  it('drops a url that is not a poe.ninja profile', () => {
    for (const url of ['https://evil.test/poe2/profile/a', 'http://poe.ninja/poe2/profile/a', 'javascript:alert(1)', 'nope', 7]) {
      const r = parseHandoff({ v: 1, code, url, at: NOW }, NOW)
      expect(r.ok && r.handoff.url).toBeUndefined()
    }
  })
})

describe('isHandoffHash', () => {
  it('is true only for the bare #handoff the userscript opens', () => {
    expect(isHandoffHash('#handoff')).toBe(true)
    expect(isHandoffHash('handoff')).toBe(true)
    expect(isHandoffHash('#handoff=abc')).toBe(false)
    expect(isHandoffHash('#gear')).toBe(false)
    expect(isHandoffHash('#pob=abc')).toBe(false)
    expect(isHandoffHash('#handoffs')).toBe(false)
    expect(isHandoffHash('')).toBe(false)
  })
})

describe('consumeStoredHandoff', () => {
  it('reads the entry once and removes it', () => {
    const s = memoryStorage({ [HANDOFF_STORAGE_KEY]: JSON.stringify({ v: 1, code, charModel, at: NOW }) })
    expect(consumeStoredHandoff(s, NOW)?.ok).toBe(true)
    expect(s.map.has(HANDOFF_STORAGE_KEY)).toBe(false)
    expect(consumeStoredHandoff(s, NOW)).toBeNull()
  })

  it('removes a stale or broken entry too', () => {
    const stale = memoryStorage({ [HANDOFF_STORAGE_KEY]: JSON.stringify({ v: 1, code, at: 0 }) })
    expect(consumeStoredHandoff(stale, NOW)).toEqual({ ok: false, reason: 'stale' })
    expect(stale.map.size).toBe(0)
    const broken = memoryStorage({ [HANDOFF_STORAGE_KEY]: '{oops' })
    expect(consumeStoredHandoff(broken, NOW)).toEqual({ ok: false, reason: 'invalid' })
    expect(broken.map.size).toBe(0)
  })

  it('returns null when storage is missing or blocked', () => {
    expect(consumeStoredHandoff(null, NOW)).toBeNull()
    const blocked = {
      getItem: () => {
        throw new Error('SecurityError')
      },
      removeItem: () => {},
    }
    expect(consumeStoredHandoff(blocked, NOW)).toBeNull()
  })

  it('still reads once when removal is blocked', () => {
    const s = {
      getItem: () => JSON.stringify({ v: 1, code, at: NOW }),
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    expect(consumeStoredHandoff(s, NOW)?.ok).toBe(true)
  })
})

describe('handoffToImport', () => {
  it('is a poe.ninja import when the model is present, with the code attached', () => {
    const r = handoffToImport({ v: 1, code, charModel, url: URL_, at: NOW })
    expect(r).toEqual({ ok: true, kind: 'ninja', data: { ...charModel, pathOfBuildingExport: code }, url: URL_ })
  })

  it("keeps the model's own code when it has one", () => {
    const model = { ...charModel, pathOfBuildingExport: 'own' }
    const r = handoffToImport({ v: 1, code, charModel: model, at: NOW })
    expect(r).toEqual({ ok: true, kind: 'ninja', data: model })
  })

  it('is a PoB code import on the poe.ninja baseline for code alone', () => {
    expect(handoffToImport({ v: 1, code, at: NOW })).toEqual({ ok: true, kind: 'pob', code, box: 'ninja', config: 'ninja' })
  })
})

describe('handoffError', () => {
  it('names the fix for each reason', () => {
    expect(handoffError('stale')).toMatch(/10 minutes/)
    expect(handoffError('invalid')).toMatch(/paste the PoB code/)
  })
})

describe('hand-off extras (userscript 1.2.0)', () => {
  const lookup = { leagues: [1, 2] }
  const extras = {
    capturedWith: 'poe2-companion 1.2.0',
    resources: [
      { url: 'https://poe.ninja/poe2/api/data/index-state', status: 'ok', bytes: 20, json: lookup },
      { url: 'https://poe.ninja/api/x/history', status: 'refused' },
    ],
    page: { pageText: 'Equipment', sections: [{ title: 'Equipment', text: 'Helmet' }], tooltips: [{ label: 'Hood', text: '+50 to maximum Life' }], stats: { headings: 1 } },
    dropped: ['item tooltips'],
  }

  it('carries valid extras through parseHandoff', () => {
    const r = parseHandoff({ v: 1, code, at: NOW, extras }, NOW)
    expect(r.ok && r.handoff.extras).toEqual({
      capturedWith: 'poe2-companion 1.2.0',
      resources: extras.resources,
      page: { pageText: 'Equipment', sections: extras.page.sections, tooltips: extras.page.tooltips },
      dropped: ['item tooltips'],
    })
  })

  it('drops bad entries one by one and keeps the rest', () => {
    const got = parseExtras({
      resources: [
        extras.resources[0],
        { url: 'https://evil.example/api', status: 'ok', json: {} },
        { url: 'https://poe.ninja/api/y', status: 'weird' },
        { url: 'https://poe.ninja/api/z', status: 'ok' },
        'nope',
      ],
      page: { pageText: 42, sections: [{ title: 'A', text: 'a' }, { title: 1, text: 'b' }], tooltips: 'x' },
      dropped: ['a', 3],
    })
    expect(got).toEqual({ resources: [extras.resources[0]], page: { pageText: '', sections: [{ title: 'A', text: 'a' }], tooltips: [] }, dropped: ['a'] })
  })

  it('bad or empty extras never fail the hand-off; they are left out', () => {
    for (const bad of ['x', [], { resources: 'no' }, { resources: [], page: { pageText: '' } }, null]) {
      const r = parseHandoff({ v: 1, code, charModel, at: NOW, extras: bad }, NOW)
      expect(r.ok).toBe(true)
      expect(r.ok && 'extras' in r.handoff).toBe(false)
    }
  })

  it('keeps the last extras for later, and survives a full or blocked store', () => {
    const map = new Map<string, string>()
    const handoff = { v: 1 as const, code, at: NOW, url: URL_, extras: parseExtras(extras)! }
    expect(keepHandoffExtras({ setItem: (k, v) => void map.set(k, v) }, handoff)).toBe(true)
    expect(JSON.parse(map.get(HANDOFF_EXTRAS_KEY)!)).toEqual({ url: URL_, at: NOW, extras: handoff.extras })
    expect(keepHandoffExtras({ setItem: () => { throw new Error('QuotaExceededError') } }, handoff)).toBe(false)
    expect(keepHandoffExtras(null, handoff)).toBe(false)
    expect(keepHandoffExtras({ setItem: () => {} }, { v: 1, code, at: NOW })).toBe(false)
  })
})
