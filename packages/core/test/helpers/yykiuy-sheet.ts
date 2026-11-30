/**
 * Trimmed charModel from the owner's character sheet (Yykiuy, Martial Artist, level 90, "Save character sheet" 1.2.0,
 * docs/plans/NI1-A2-A3-WIRING.md). Only what the NI1 A3 rows 1, 2, 4 and 6 read is kept. Facts are the sheet's; where the
 * sheet gave only a total (stat 87), the split between the two passives is NOT known and is not asserted by any test.
 */
import type { CharModel } from '../../src/model/types.js'

/** Ids are placeholders: the sheet gives 123 allocated main-tree nodes, not which. */
export const YYKIUY_SELECTION: number[] = Array.from({ length: 123 }, (_, i) => 1000 + i)

export function yykiuySheet(overrides: Partial<CharModel> = {}): CharModel {
  return {
    name: 'Yykiuy',
    league: 'Forbidden Rites',
    level: 90,
    class: 'Martial Artist',
    passiveTreeName: 'PassiveTree-0.5',
    items: [
      {
        itemSlot: 1,
        itemData: {
          name: 'Hypnotic Keep',
          rarity: 'Unique',
          bondedMods: ['+40 to maximum Life', '+40 to maximum Mana'],
        },
      },
    ],
    enableBondedMods: false,
    passiveCounts: { passives: 113, ascendancy: 8, bonusPassives: 0, anoints: 1 },
    passiveSelection: YYKIUY_SELECTION,
    updatedUtc: '2026-11-28T12:15:14Z',
    lastCheckedUtc: '2026-11-30T02:04:51Z',
    breakdowns: {
      sources: [[0], [1, '15343'], [1, '53941']],
      stats: {
        // Page text: ES recharge 353/s. Flat, base only.
        '85': { base: 353, inc: 0, more: 1, total: 353, basePercent: false, mods: [[0, 353, 0]] },
        // Page text: recharge delay 3.51s. Total 14, increased, from passives 15343 and 53941 (split illustrative).
        '87': { base: 0, inc: 14, more: 1, total: 14, basePercent: false, mods: [[1, 8, 1], [1, 6, 2]] },
      },
    },
    ...overrides,
  }
}
