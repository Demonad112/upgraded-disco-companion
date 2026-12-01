/** PB-14: flask and charm line tiers from `utility-mods.json`, by poe.ninja's id where a hand-off names it, else by text and roll. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { UtilityTiers, type UtilityModData } from '../../src/gear/utility-tiers.js'
import type { CharModel } from '../../src/model/types.js'
import { buildCharacterOutline } from '../../src/outline/build.js'
import { buildNinjaFill, utilityIdsOf } from '../../src/outline/ninja-fill.js'
import { readPobSnapshotFromCode } from '../../src/pob/export.js'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
const data = JSON.parse(readFileSync(here('../../../data/generated/utility-mods.json'), 'utf8')) as UtilityModData
const utility = new UtilityTiers(data)
const handoff = (JSON.parse(readFileSync(here('../ninja-legacy/fixtures/yykiuy-v80.json'), 'utf8')) as { charModel: CharModel }).charModel
const code = handoff.pathOfBuildingExport as string

describe('UtilityTiers', () => {
  it('ranks a group by level, best first', () => {
    const top = Object.entries(data.flask).filter(([, m]) => m.g === 'FlaskIncreasedChargesAdded').sort((a, b) => b[1].lvl - a[1].lvl)
    expect(utility.tierOfId('flask', top[0]![0])).toMatchObject({ tier: 1, of: top.length })
    expect(utility.tierOfId('flask', top.at(-1)![0])).toMatchObject({ tier: top.length })
    expect(utility.tierOfId('flask', 'NoSuchMod')).toBeNull()
  })

  it('places a line by its text and roll when one group fits, and says why when none does', () => {
    expect(utility.tierOfLine('flask', '62% increased Charges gained')).toMatchObject({ ok: true, tier: { id: 'FlaskChargesAddedIncreasePercent5__' } })
    expect(utility.tierOfLine('flask', '999% increased Charges gained')).toMatchObject({ ok: false })
    expect(utility.tierOfLine('flask', 'Something no mod says')).toMatchObject({ ok: false, reason: expect.stringContaining('not in the flask mod data') })
  })
})

describe('Sheet utility lines', () => {
  it('reads each flask and charm explicit line at its mod id’s tier', async () => {
    const fill = buildNinjaFill(handoff)
    expect(fill.utilityIds).toEqual(utilityIdsOf(handoff))
    expect(fill.utilityIds).toContain('FlaskIncreasedRecoveryAmount6')
    expect(fill.modIds!['14']).toBeUndefined()
    const o = buildCharacterOutline(await readPobSnapshotFromCode(code), { box: 'ninja', config: 'ninja', ninja: fill, utility })
    const tiered = o.utility.flatMap((u) => u.lines.filter((l) => l.source === 'explicit').map((l) => [u.slot, l.text.value, l.tier.value, l.tier.reason] as const))
    // The craftable lines read their rung; the unique charms' lines are not in the craftable data and say so.
    const by = (text: RegExp) => tiered.find(([, t]) => text.test(t ?? ''))!
    expect(tiered.filter(([, , tier]) => tier !== null)).toHaveLength(8)
    expect(tiered.filter(([, , tier, why]) => tier === null && /not in the charm mod data/.test(why ?? ''))).toHaveLength(3)
    expect(by(/^62% increased Charges gained/)[2]).toBe(utility.tierOfId('flask', 'FlaskChargesAddedIncreasePercent5__')!.tier)
    expect(by(/^45% increased Charges gained/)[2]).toBe(utility.tierOfId('charm', 'FlaskChargesAddedIncreasePercent3_')!.tier)
    // A shown unit that differs from the data's (0.25/s is 15/minute) is still read by the id.
    expect(by(/^Gains 0.25 Charges/)[2]).toBe(utility.tierOfId('flask', 'FlaskFillChargesPerMinute3')!.tier)
  })

  it('without the data, says so', async () => {
    const o = buildCharacterOutline(await readPobSnapshotFromCode(code), { box: 'ninja', config: 'ninja' })
    const line = o.utility.flatMap((u) => u.lines)[0]!
    expect(line.tier).toMatchObject({ provenance: 'missing' })
  })
})
