/** PB-14: a hand-off's own poe.ninja mod ids tier the Sheet's lines; text matching stays the fallback (PB-12's wrong-class rares). */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { analyzeItem, analyzeItemByIds, structuredMods } from '../../src/gear/analyze.js'
import { resolveItemMods } from '../../src/gear/text-mods.js'
import { ModTiers, type ModTierData } from '../../src/gear/tiers.js'
import { normalizeItems } from '../../src/model/slots.js'
import type { CharModel } from '../../src/model/types.js'
import { buildCharacterOutline, sameModShape } from '../../src/outline/build.js'
import { buildNinjaFill, modIdsOf } from '../../src/outline/ninja-fill.js'
import { readPobSnapshotFromCode } from '../../src/pob/export.js'
import { pobToCharModel } from '../../src/pob/to-model.js'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
const tiers = new ModTiers(JSON.parse(readFileSync(here('../../../data/generated/mod-tiers.json'), 'utf8')) as ModTierData)
// A poe.ninja hand-off: its model (with poe.ninja's mod ids) and the PoB code it carries.
const handoff = (JSON.parse(readFileSync(here('../ninja-legacy/fixtures/yykiuy-v80.json'), 'utf8')) as { charModel: CharModel }).charModel
const code = handoff.pathOfBuildingExport as string

async function build() {
  const fromCode = await pobToCharModel(code)
  const matched = normalizeItems({ ...fromCode, items: resolveItemMods(fromCode.items ?? [], tiers) }).filter((i) => i.active)
  const textItems = matched.map((i) => analyzeItem(i, tiers))
  const ids = buildNinjaFill(handoff).modIds!
  const idItems = matched.filter((i) => ids[String(i.slotId)]).map((i) => analyzeItemByIds(i, ids[String(i.slotId)]!, tiers))
  const snap = await readPobSnapshotFromCode(code)
  const o = (opts: object) => buildCharacterOutline(snap, { box: 'ninja', config: 'ninja', ...opts })
  const native = normalizeItems(handoff).filter((i) => i.active).map((i) => analyzeItem(i, tiers))
  return { matched, ids, native, textOnly: o({ items: textItems }), withIds: o({ items: textItems, idItems }), noIds: o({ items: textItems, idItems: null }) }
}

describe('PB-14: tier by poe.ninja mod id', () => {
  it('carries the hand-off’s ids per slot and bucket', () => {
    const ids = modIdsOf(handoff)
    expect(ids['4']!.implicit).toEqual(['AmuletImplicitPrefixSuffixAllowed1'])
    expect(ids['4']!.desecrated).toEqual(['CastSpeedJewellery6'])
    expect(ids['9']!.explicit).toContain('ColdDamagePercent5')
  })

  it('reads every tiered line of the hand-off at its own id’s tier, including the rares text matching got wrong (PB-12)', async () => {
    const { matched, ids, native, withIds, textOnly } = await build()
    // PB-12's four wrong-class rares were fixed in the matcher (CP-2), so the ids may now agree; the ones that still
    // differ from poe.ninja's are the cases this tests (at least one on this character).
    const differs = matched.filter((i) => {
      const own = new Set(Object.values(ids[String(i.slotId)] ?? {}).flat())
      return structuredMods(i).some((m) => m.source !== 'implicit' && !own.has(m.id))
    })
    expect(differs.length).toBeGreaterThanOrEqual(1)
    let checked = 0
    for (const item of native.filter((n) => withIds.equipment.some((e) => e.slot === n.slotLabel))) {
      const outlineItem = withIds.equipment.find((e) => e.slot === item.slotLabel)!
      for (const m of item.mods.filter((x) => x.tier !== null)) {
        const line = outlineItem.lines.find((l) => sameModShape(l.text.value ?? '', m.text))
        expect(line?.tier.value, `${item.slotLabel}: ${m.text} (${m.id})`).toBe(m.tier)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(20)
    for (const i of differs) expect(withIds.equipment.some((e) => e.slot === i.slotLabel)).toBe(true)
    const tierCount = (o: typeof withIds) => o.equipment.flatMap((e) => e.lines).filter((l) => l.tier.value !== null).length
    expect(tierCount(withIds)).toBeGreaterThan(tierCount(textOnly))
  })

  it('falls back to the text-matched result where there is no id', async () => {
    const { textOnly, noIds } = await build()
    expect(JSON.stringify(noIds)).toBe(JSON.stringify(textOnly))
  })
})
