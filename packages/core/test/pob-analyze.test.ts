/**
 * What a Path of Building code cannot answer (`pobCodeGaps`), and recognising pasted text as a code.
 */

import { describe, expect, it } from 'vitest'
import { looksLikePobCode, pobCodeGaps } from '../src/pob/analyze.js'
import { parseBuildSiteLink, pobSiteLink, readPlayerStats, readPobSnapshotFromCode } from '../src/pob/export.js'
import type { CharModel } from '../src/model/types.js'
import { mainPayload } from './helpers/main-build.js'

const payload = mainPayload()
const model: CharModel = payload.charModel ?? payload
const stats = readPlayerStats(await readPobSnapshotFromCode(model.pathOfBuildingExport!))

describe('pobCodeGaps', () => {
  it('names what a code cannot answer instead of filling it in', () => {
    const gaps = pobCodeGaps(stats)
    const what = gaps.map((g) => g.what.toLowerCase()).join(' | ')
    // A code stores the damage of its main skill group only.
    expect(what).toContain('per-skill damage')
    // Without breakdowns read from the code, no item is credited with a stat.
    expect(what).toContain('attribution')
    // PoB 0.25.0 exports Ward, so a code that carries it names no Ward gap; a code without it does, and absent is not zero.
    expect(what).not.toContain('ward')
    const { Ward: _ward, ...withoutWard } = stats
    expect(pobCodeGaps(withoutWard).map((g) => g.what.toLowerCase()).join(' | ')).toContain('ward')
    for (const gap of gaps) expect(gap.why.length).toBeGreaterThan(20)
  })

  it('names each resistance whose cap was assumed, even when other resistances carry an over-cap stat', () => {
    const gap = (s: Record<string, number>) => pobCodeGaps(s).find((g) => g.what === 'Raised maximum resistances')
    // Fire is over the cap (its value is the cap); chaos is 53 with over-cap 0, so its cap is only assumed.
    const mixed = { FireResist: 75, FireResistOverCap: 20, ColdResist: 75, ColdResistOverCap: 0, LightningResist: 75, LightningResistOverCap: 3, ChaosResist: 53, ChaosResistOverCap: 0 }
    const why = gap(mixed)?.why ?? ''
    expect(why).toMatch(/cold/i)
    expect(why).toMatch(/chaos/i)
    expect(why).not.toMatch(/fire|lightning/i)
    // A stated maximum or an over-cap amount pins the cap: nothing assumed, no gap.
    expect(gap({ FireResist: 80, FireResistMax: 80, ColdResist: 75, ColdResistOverCap: 5 })).toBeUndefined()
    // A value above the default with nothing pinning it is left missing, not assumed.
    expect(gap({ FireResist: 80 })).toBeUndefined()
    // No over-cap stats at all: every resistance present is assumed.
    expect(gap({ FireResist: 40, ColdResist: 30 })?.why).toMatch(/fire.*cold|cold.*fire/i)
  })

  it('names the Full DPS rows a code carries, and drops the row once PoB\'s engine calculated every group', () => {
    const why = (damage: Parameters<typeof pobCodeGaps>[3]) => pobCodeGaps(stats, undefined, undefined, damage).find((g) => g.what === 'Per-skill damage')?.why
    expect(why({ fullDpsRows: 3 })).toBe('A code carries the damage of the skill it had selected and of the 3 skills ticked for Full DPS, not of every skill.')
    expect(why({ fullDpsRows: 1 })).toMatch(/of the 1 skill ticked for Full DPS/)
    expect(why({ fullDpsRows: 0 })).toBe('A code carries the damage of the skill it had selected, not of every skill.')
    expect(why({ engine: true, fullDpsRows: 3 })).toBeUndefined()
  })

  it('keeps the gear gap right after the per-skill row, or first when that row is dropped', () => {
    const gear = { items: 0, unmapped: [], textOnly: 0 }
    expect(pobCodeGaps(stats, gear).map((g) => g.what).slice(0, 2)).toEqual(['Per-skill damage', 'Gear findings and trade searches'])
    expect(pobCodeGaps(stats, gear, undefined, { engine: true })[0]!.what).toBe('Gear findings and trade searches')
  })
})

describe('recognising a pasted code', () => {
  it('accepts a real Path of Building code', () => {
    expect(looksLikePobCode(model.pathOfBuildingExport!)).toBe(true)
  })

  it('rejects JSON, so the paste box routes it to the character-model path', () => {
    expect(looksLikePobCode('{"charModel":{}}')).toBe(false)
    expect(looksLikePobCode('[1,2,3]')).toBe(false)
  })

  it('rejects short or non-base64url text rather than trying to decode it', () => {
    expect(looksLikePobCode('hello')).toBe(false)
    expect(looksLikePobCode('')).toBe(false)
    expect(looksLikePobCode('a'.repeat(150) + ' has spaces')).toBe(false)
  })
})

describe('looksLikePobCode and pobSiteLink', () => {
  const code = 'eNr' + 'A'.repeat(120)
  it('accepts a code wrapped across lines or with stray "?"', () => {
    expect(looksLikePobCode(`${code.slice(0, 60)}\n${code.slice(60)}`)).toBe(true)
    expect(looksLikePobCode(`?${code}?`)).toBe(true)
  })
  it('names a build-site link and rejects it as a code', () => {
    expect(pobSiteLink('https://pobb.in/AbCdEf123')).toBe('pobb.in')
    expect(pobSiteLink('https://poe.ninja/poe2/pob/1a2b')).toBe('poe.ninja')
    expect(pobSiteLink('maxroll.gg/poe2/pob/xyz')).toBe('maxroll.gg')
    expect(pobSiteLink('https://poe2db.tw/pob/xyz')).toBe('poe2db.tw')
    expect(pobSiteLink('https://pastebin.com/abc')).toBe('pastebin.com')
    expect(pobSiteLink('https://rentry.co/abc')).toBe('rentry.co')
    expect(pobSiteLink(code)).toBeNull()
    expect(looksLikePobCode('https://pobb.in/' + 'A'.repeat(120))).toBe(false)
  })
})

describe('parseBuildSiteLink', () => {
  it.each([
    ['https://pobb.in/_f7tT-Q58NvD', 'pobbin', '_f7tT-Q58NvD'],
    ['https://pobb.in/pob/_f7tT-Q58NvD', 'pobbin', '_f7tT-Q58NvD'],
    ['https://maxroll.gg/poe2/pob/d71zlp03', 'maxroll', 'd71zlp03'],
    ['https://maxroll.gg/poe2/api/pob/d71zlp03', 'maxroll', 'd71zlp03'],
    ['https://poe2db.tw/pob/YBbCaM3DdT', 'poe2db', 'YBbCaM3DdT'],
    ['https://poe2db.tw/pob/YBbCaM3DdT/raw', 'poe2db', 'YBbCaM3DdT'],
    ['https://poe.ninja/poe2/pob/1a2b3c', 'poeninja', '1a2b3c'],
    ['https://poe.ninja/pob/1a2b3c', 'poeninja', '1a2b3c'],
    ['https://pastebin.com/AbC12345', 'pastebin', 'AbC12345'],
    ['https://pastebin.com/raw/AbC12345', 'pastebin', 'AbC12345'],
    ['https://rentry.co/abcde', 'rentry', 'abcde'],
    ['https://rentry.co/paste/abcde/raw', 'rentry', 'abcde'],
  ])('reads %s', (text, site, id) => {
    expect(parseBuildSiteLink(text)).toEqual({ site, id })
  })

  it('ignores scheme, www, case, query, hash, trailing slash and surrounding whitespace', () => {
    const want = { site: 'pobbin', id: '_f7tT-Q58NvD' }
    expect(parseBuildSiteLink('  pobb.in/_f7tT-Q58NvD\n')).toEqual(want)
    expect(parseBuildSiteLink('HTTP://WWW.POBB.IN/_f7tT-Q58NvD/')).toEqual(want)
    expect(parseBuildSiteLink('https://pobb.in/_f7tT-Q58NvD?utm=x&y=1')).toEqual(want)
    expect(parseBuildSiteLink('https://pobb.in/_f7tT-Q58NvD#top')).toEqual(want)
  })

  it('rejects codes, junk, other hosts, lookalikes and ids outside the whitelist', () => {
    expect(parseBuildSiteLink('eNr' + 'A'.repeat(120))).toBeNull()
    expect(parseBuildSiteLink('')).toBeNull()
    expect(parseBuildSiteLink('hello world')).toBeNull()
    expect(parseBuildSiteLink('https://example.com/pob/abc')).toBeNull()
    expect(parseBuildSiteLink('https://evilpobb.in/abc')).toBeNull()
    expect(parseBuildSiteLink('https://pobb.in.evil.com/abc')).toBeNull()
    expect(parseBuildSiteLink('https://pobb.in/')).toBeNull()
    expect(parseBuildSiteLink('https://pobb.in/a b')).toBeNull()
    expect(parseBuildSiteLink('https://pobb.in/%2e%2e')).toBeNull()
    expect(parseBuildSiteLink('https://pobb.in/' + 'a'.repeat(41))).toBeNull()
    expect(parseBuildSiteLink('https://pobb.in/' + 'a'.repeat(40))).toEqual({ site: 'pobbin', id: 'a'.repeat(40) })
    expect(parseBuildSiteLink('see https://pobb.in/abc please')).toBeNull()
    expect(parseBuildSiteLink('https://pobb.in/abc/def')).toBeNull()
  })
})
