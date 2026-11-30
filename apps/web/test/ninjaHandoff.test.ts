import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  HANDOFF_MAX_AGE_MS,
  HANDOFF_STORAGE_KEY,
  consumeStoredHandoff,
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
