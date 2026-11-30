/**
 * NI1 phase 2, A3 rows 1, 2, 4, 6 (owner approval 2026-11-30). Fixture: the Yykiuy character sheet (helpers/yykiuy-sheet.ts).
 */
import { describe, expect, it } from 'vitest'
import { analyzeItem } from '../src/gear/analyze.js'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { analysisCacheKey, canonicalJson } from '../src/cache/key.js'
import { ModTiers, type ModTierData } from '../src/gear/tiers.js'
import { BONDED_INACTIVE_NOTE, normalizeItems } from '../src/model/slots.js'
import { STAT_IDS, indexBreakdowns, verifyTotal } from '../src/model/breakdowns.js'
import { characterFreshness } from '../src/model/freshness.js'
import { unspentPointsQuestion } from '../src/model/passives.js'
import { recommend } from '../src/recommend/index.js'
import { yykiuySheet } from './helpers/yykiuy-sheet.js'

describe('row 1: bonded mods follow enableBondedMods', () => {
  it('does not count the helmet bonded lines while the flag is false', () => {
    const [helmet] = normalizeItems(yykiuySheet())
    expect(helmet!.mods).not.toContain('+40 to maximum Life')
    expect(helmet!.mods).not.toContain('+40 to maximum Mana')
    expect(helmet!.inactiveMods).toEqual(['+40 to maximum Life', '+40 to maximum Mana'])
  })
  it('treats an absent flag like false', () => {
    const { enableBondedMods: _drop, ...rest } = yykiuySheet()
    expect(normalizeItems(rest)[0]!.mods).toEqual([])
  })
  it('counts them when the flag is true', () => {
    const [helmet] = normalizeItems(yykiuySheet({ enableBondedMods: true }))
    expect(helmet!.mods).toEqual(['+40 to maximum Life', '+40 to maximum Mana'])
    expect(helmet!.inactiveMods).toEqual([])
  })
  it('has a one-line note saying why', () => {
    expect(BONDED_INACTIVE_NOTE).not.toMatch(/\n/)
    expect(BONDED_INACTIVE_NOTE).toMatch(/bonded/i)
  })
  it('regression: gear analysis never read bonded lines', () => {
    const [helmet] = normalizeItems(yykiuySheet({ enableBondedMods: true }))
    const analysis = analyzeItem(helmet!, tiers)
    expect(analysis.mods.map((m) => m.text).join('|')).not.toMatch(/maximum (Life|Mana)/)
  })
})

describe('row 2: freshness', () => {
  it('states the as-of date and hints a re-import when the page checked after the last update', () => {
    const f = characterFreshness(yykiuySheet())
    expect(f.asOf).toBe('As of 2026-11-28, as poe.ninja has it.')
    expect(f.hint).toBe('poe.ninja checked again on 2026-11-30. If you changed anything since, re-import.')
    expect(`${f.asOf} ${f.hint}`.toLowerCase()).not.toContain('stale')
  })
  it('gives no hint when the update is the newest', () => {
    const f = characterFreshness(yykiuySheet({ lastCheckedUtc: '2026-11-28T12:00:00Z' }))
    expect(f.hint).toBeNull()
    expect(f.asOf).not.toBeNull()
  })
  it('says nothing when the times are absent or unreadable', () => {
    expect(characterFreshness({})).toEqual({ asOf: null, hint: null })
    expect(characterFreshness(yykiuySheet({ updatedUtc: 'soon' })).asOf).toBeNull()
  })
  it('stays out of the cache key', async () => {
    const a = yykiuySheet()
    const b = yykiuySheet({ updatedUtc: '2027-01-01T00:00:00Z', lastCheckedUtc: '2027-01-02T00:00:00Z' })
    expect(canonicalJson(a)).not.toBe(canonicalJson(b))
    const input = (m: object) => ({ model: m as Record<string, unknown>, pobVersion: null, dataVersion: 'x' })
    expect(await analysisCacheKey(input(a))).toBe(await analysisCacheKey(input(b)))
  })
})

describe('row 4: unspent passive points are a question', () => {
  it('stays quiet on this character: 123 allocated is not below the 113 counted', () => {
    const alloc = { main: yykiuySheet().passiveSelection as number[], counts: yykiuySheet().passiveCounts! }
    expect(unspentPointsQuestion(alloc.counts, alloc.main.length, null)).toBeNull()
  })
  it('asks when fewer main-tree nodes are allocated than counted (reference: 109 vs 103)', () => {
    const q = unspentPointsQuestion({ passives: 109 }, 103, null)!
    expect(q.main).toBe(6)
    expect(q.text).toMatch(/\?$/)
    expect(q.text).not.toMatch(/stale|wrong|missing/i)
  })
  it('asks about ascendancy points when the tree resolves them', () => {
    expect(unspentPointsQuestion({ ascendancy: 8 }, 0, 6)!.ascendancy).toBe(2)
    expect(unspentPointsQuestion({ ascendancy: 8 }, 0, 8)).toBeNull()
  })
  it('does nothing when counts are absent', () => {
    expect(unspentPointsQuestion({}, 50, 3)).toBeNull()
  })
  it('is a question-category finding, separate from the anoint rule', () => {
    const model = yykiuySheet({ passiveSelection: YY(100), passiveCounts: { passives: 113, ascendancy: 8, anoints: 0 } })
    const ids = recommend(model).recommendations.map((r) => [r.id, r.category])
    expect(ids).toContainEqual(['passives-unspent', 'question'])
    expect(ids.filter(([id]) => id === 'anoint-unused')).toHaveLength(1)
    const withAnoint = recommend(yykiuySheet({ passiveSelection: YY(100) })).recommendations.map((r) => r.id)
    expect(withAnoint).toContain('passives-unspent')
    expect(withAnoint).not.toContain('anoint-unused')
  })
  it('recommend is quiet for the Yykiuy counts', () => {
    expect(recommend(yykiuySheet()).recommendations.map((r) => r.id)).not.toContain('passives-unspent')
  })
})

const tiers = new ModTiers(
  JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'generated', 'mod-tiers.json'), 'utf8')) as ModTierData,
)
const YY = (n: number) => Array.from({ length: n }, (_, i) => 1000 + i)

describe('row 6: stat 85 and 87 named', () => {
  it('maps them, marked as one-character samples', () => {
    expect(STAT_IDS[85]).toMatchObject({ key: 'energyShieldRechargeRate', label: 'Energy Shield Recharge Rate' })
    expect(STAT_IDS[87]).toMatchObject({ key: 'rechargeDelayReduction', label: 'Recharge Delay Reduction' })
  })
  it('no longer reports them as unmapped', () => {
    expect(indexBreakdowns(yykiuySheet()).unmappedIds).toEqual([])
  })
  it('verifies 85 by the formula', () => {
    const s = indexBreakdowns(yykiuySheet()).byKey.get('energyShieldRechargeRate')!
    expect(verifyTotal(s)).toMatchObject({ expected: 353, actual: 353, agrees: true })
  })
  it('does not call 87 wrong: its rule is unconfirmed, so it is unverifiable', () => {
    const s = indexBreakdowns(yykiuySheet()).byKey.get('rechargeDelayReduction')!
    const v = verifyTotal(s)
    expect(v.agrees).toBe(true)
    expect(v.expected).toBeNull()
    expect(v.uncheckableReason).toMatch(/not confirmed/i)
  })
})
