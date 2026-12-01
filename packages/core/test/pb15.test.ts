/**
 * PB-15 (docs/plans/next-analysis.md §4 rows 1, 8, 9, 10, 11): charm overkill in the recommendations, per-item
 * requirements, gem level (with `corruptLevel`), the league a code was last imported from, and the build notes.
 */

import { describe, expect, it } from 'vitest'
import { unwrapCharModel } from '../src/analyze.js'
import { recommend } from '../src/recommend/index.js'
import { auditGemLevels } from '../src/gear/gem-levels.js'
import { checkItemRequirements, requirementRecommendation } from '../src/gear/requirements.js'
import { BaseCatalog, type BaseData } from '../src/gear/bases.js'
import { normalizeItems } from '../src/model/slots.js'
import { buildCharacterOutline } from '../src/outline/build.js'
import { readPobSnapshot } from '../src/pob/snapshot.js'
import { mainForRecommend } from './helpers/main-build.js'

const XML = `<PathOfBuilding2><Build level="80" className="Monk" targetVersion="0_1"/>
<Import lastRealm="PoE2" lastLeague="Forbidden Rites" lastCharacterHash="abc"/>
<Notes>Use &lt;b&gt;Flicker&lt;/b&gt; &amp; "bind" it.
&lt;script&gt;alert(1)&lt;/script&gt;</Notes>
<Skills activeSkillSet="1"><SkillSet id="1"><Skill enabled="true" label="Main" mainActiveSkill="1">
<Gem nameSpec="Quarterstaff Strike" level="20" quality="0" corruptLevel="-1" corrupted="true" enabled="true" skillId="A"/>
<Gem nameSpec="Heavy Swing" level="3" quality="0" corruptLevel="nil" corrupted="nil" enabled="true" skillId="B"/>
<Gem nameSpec="Off" level="9" quality="0" corruptLevel="1" corrupted="true" enabled="false" skillId="C"/>
</Skill></SkillSet></Skills></PathOfBuilding2>`

describe('snapshot reads Import, corruptLevel and Notes', () => {
  const snap = readPobSnapshot(XML)
  it('Import@lastLeague', () => {
    expect(snap.import).toEqual({ lastRealm: 'PoE2', lastLeague: 'Forbidden Rites', lastCharacterHash: 'abc' })
    expect(readPobSnapshot('<PathOfBuilding2/>').import).toBeNull()
  })
  it('Gem@corruptLevel, nil as null', () => {
    const gems = snap.skills.sets[0]!.groups[0]!.gems
    expect(gems.map((g) => g.corruptLevel)).toEqual([-1, null, 1])
  })
})

describe('row 1: charm overkill is in the recommendations', () => {
  const base = unwrapCharModel(mainForRecommend())
  const charm = (line: string) => ({ itemSlot: 0, itemData: { name: 'Ruby Charm', typeLine: 'Ruby Charm', explicitMods: [line] } })
  it('flags a capped-resistance charm line', () => {
    const r = recommend({ ...base, flasks: [charm('+25% to Fire Resistance')] }).recommendations.find((x) => x.id.startsWith('charm-overkill'))
    expect(r).toBeDefined()
    expect(r!.action).toContain('Ruby Charm')
    expect(r!.category).toBe('efficiency')
    expect(r!.impact).toBeNull()
  })
  it('says nothing for an uncapped type or no charms', () => {
    expect(recommend(base).recommendations.some((x) => x.id.startsWith('charm-overkill'))).toBe(false)
    const cold = recommend({ ...base, flasks: [charm('+25% to Cold Resistance')] })
    expect(cold.recommendations.some((x) => x.id.startsWith('charm-overkill'))).toBe(false)
  })
})

describe('row 8: per-item requirements', () => {
  const bases = new BaseCatalog({
    version: 1,
    generatedFrom: 'test',
    bases: {
      'Sage Robe': { type: 'Body Armour', subType: null, implicit: [], armour: null, weapon: null, req: { level: 70, int: 120 }, obtainable: true },
      'Plate Vest': { type: 'Body Armour', subType: null, implicit: [], armour: null, weapon: null, req: { level: 10, str: 20 }, obtainable: true },
    },
  } as BaseData)
  const item = (slot: number, baseType: string, mods: string[] = []) => ({ itemSlot: slot, itemData: { name: baseType, typeLine: baseType, baseType, explicitMods: mods } })
  const eq = (...items: ReturnType<typeof item>[]) => normalizeItems({ items } as never)

  it('names the item, the attribute, what it needs and what you have', () => {
    const out = checkItemRequirements({ items: eq(item(3, 'Sage Robe')), bases, attributes: { str: 50, dex: 50, int: 98 }, level: 80 })
    expect(out).toEqual([
      expect.objectContaining({ slotLabel: 'Body Armour', itemName: 'Sage Robe', kind: 'int', needs: 120, have: 98 }),
    ])
  })
  it('flags a character level below the item level', () => {
    const out = checkItemRequirements({ items: eq(item(3, 'Sage Robe')), bases, attributes: { str: 0, dex: 0, int: 200 }, level: 60 })
    expect(out).toEqual([expect.objectContaining({ kind: 'level', needs: 70, have: 60 })])
  })
  it('stays silent when met, unknown, or the item changes its requirements', () => {
    expect(checkItemRequirements({ items: eq(item(3, 'Sage Robe')), bases, attributes: { str: 0, dex: 0, int: 120 }, level: 70 })).toEqual([])
    expect(checkItemRequirements({ items: eq(item(3, 'Mystery')), bases, attributes: { str: 0, dex: 0, int: 1 }, level: 1 })).toEqual([])
    expect(checkItemRequirements({ items: eq(item(3, 'Sage Robe')), bases, attributes: null, level: null })).toEqual([])
    const reduced = eq(item(3, 'Sage Robe', ['20% reduced Attribute Requirements']))
    expect(checkItemRequirements({ items: reduced, bases, attributes: { str: 0, dex: 0, int: 1 }, level: 1 })).toEqual([])
  })
  it('skips items in the inactive weapon set', () => {
    const e = eq(item(15, 'Sage Robe'))
    expect(checkItemRequirements({ items: e, bases, attributes: { str: 0, dex: 0, int: 1 }, level: 80 })).toEqual([])
  })
})

describe('row 8: the finding', () => {
  it('reads "X needs 120 Int, you have 98" with the code as its source', () => {
    const r = requirementRecommendation({ slotId: 3, slotLabel: 'Body Armour', itemName: 'Sage Robe', kind: 'int', needs: 120, have: 98 }, 'pob-export')
    expect(r).toMatchObject({ id: 'item-req-3-int', category: 'gear', action: 'Sage Robe needs 120 Int, you have 98.', provenance: 'pob-export' })
    const lvl = requirementRecommendation({ slotId: 3, slotLabel: 'Body Armour', itemName: 'Sage Robe', kind: 'level', needs: 70, have: 60 }, 'pob-export')
    expect(lvl.action).toBe('Sage Robe needs level 70, you are level 60.')
  })
})

describe('row 9: gem levels', () => {
  const groups = readPobSnapshot(XML).skills.sets[0]!.groups
  it('shows effective level = level + corruptLevel and lists corrupted changes; skips disabled gems', () => {
    const { rows } = auditGemLevels(groups, 80)
    expect(rows).toEqual([
      expect.objectContaining({ name: 'Quarterstaff Strike', level: 20, corruptLevel: -1, effectiveLevel: 19 }),
    ])
  })
  it('flags a gem level above the character level', () => {
    const { rows } = auditGemLevels(groups, 15)
    expect(rows.find((r) => r.name === 'Quarterstaff Strike')!.aboveCharacter).toBe(true)
  })})

describe('PB-16: gems behind the level the character allows', () => {
  // levelRequirement per gem level, as skill-levels.json carries it (index = level - 1).
  const reqs = { 'Quarterstaff Strike': [0, 3, 6, 10, 14, 18, 22, 26, 30, 34, 38, 42, 46, 50, 54, 58, 62, 66, 70, 74], 'Heavy Swing': [0, 3, 6, 10, 14] }
  const groups = readPobSnapshot(XML).skills.sets[0]!.groups
  it('counts levels behind from the shown level and the character level', () => {
    // Character 80: Quarterstaff Strike could be level 20 (cap), shown 20 -> 0 behind; Heavy Swing capped at 5, shown 3 -> 2 behind.
    const { rows } = auditGemLevels(groups, 80, reqs)
    expect(rows.find((r) => r.name === 'Heavy Swing')).toMatchObject({ levelsBehind: 2, level: 3 })
    expect(rows.find((r) => r.name === 'Quarterstaff Strike')!.levelsBehind).toBe(0)
  })
  it('stops at the highest level the character level reaches', () => {
    const { rows } = auditGemLevels(groups, 15, reqs)
    // level 15 reaches gem level 5 for Heavy Swing (requirement 14), so 2 behind; Quarterstaff reaches 5 but shows 20.
    expect(rows.find((r) => r.name === 'Heavy Swing')!.levelsBehind).toBe(2)
    expect(rows.find((r) => r.name === 'Quarterstaff Strike')!.levelsBehind).toBe(0)
  })
  it('never counts levels past 20, which only items grant', () => {
    const long = { 'Heavy Swing': [...Array(40).keys()].map((i) => i * 2) }
    expect(auditGemLevels(groups, 80, long).rows.find((r) => r.name === 'Heavy Swing')!.levelsBehind).toBe(17)
  })
  it('names gems the table does not cover instead of guessing', () => {
    const { notChecked } = auditGemLevels(groups, 80, { 'Quarterstaff Strike': reqs['Quarterstaff Strike'] })
    expect(notChecked).toEqual(['Heavy Swing'])
  })
  it('checks nothing without a table or a character level', () => {
    expect(auditGemLevels(groups, 80).notChecked).toEqual(['Quarterstaff Strike', 'Heavy Swing'])
    expect(auditGemLevels(groups, null, reqs).rows.every((r) => r.levelsBehind === null)).toBe(true)
    expect(auditGemLevels(groups, null, reqs).notChecked).toEqual(['Quarterstaff Strike', 'Heavy Swing'])
  })
})

describe('rows 10 and 11: league and notes in the outline', () => {
  const snap = readPobSnapshot(XML)
  it('league from Import@lastLeague, as read from the code', () => {
    const o = buildCharacterOutline(snap, { box: 'pob' })
    expect(o.identity.league).toMatchObject({ key: 'league', value: 'Forbidden Rites', provenance: 'pob-export' })
    expect(o.identity.league.label).toBe('League (last import)')
  })
  it('code without Import stays missing, never stale', () => {
    const o = buildCharacterOutline(readPobSnapshot('<PathOfBuilding2/>'), { box: 'pob' })
    expect(o.identity.league.provenance).toBe('missing')
    expect(JSON.stringify(o)).not.toMatch(/stale/i)
  })
  it('notes as plain text, verbatim, with the markup characters untouched', () => {
    const o = buildCharacterOutline(snap, { box: 'pob' })
    expect(o.notes).toMatchObject({ provenance: 'pob-export' })
    expect(o.notes.value).toContain('<script>alert(1)</script>')
    expect(o.notes.value).toContain('Use <b>Flicker</b>')
  })
  it('empty notes are missing with a reason', () => {
    const o = buildCharacterOutline(readPobSnapshot('<PathOfBuilding2><Notes>\n\t</Notes></PathOfBuilding2>'), { box: 'pob' })
    expect(o.notes).toMatchObject({ provenance: 'missing', value: null })
  })
})
