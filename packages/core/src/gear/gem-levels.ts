/**
 * Gem levels (PB-15 row 9): the level a code's enabled gems run at, with `Gem@corruptLevel` applied (PoB calculates at
 * `level + corruptLevel`, `CalcSetup.lua`), and whether a gem sits above the character's own level.
 *
 * Read from the code (`pob-export`). What level a gem *could* have at the character's level needs PoB's per-level
 * `levelRequirement` table, which `generated/skill-levels.json` does not carry (Owner queue PB-16), so no "N levels
 * behind" is claimed.
 */

import type { PobSocketGroup } from '../pob/snapshot.js'

export interface GemLevelRow {
  name: string
  /** The level the code shows. */
  level: number
  /** -1 or +1 from a corruption; 0 when none. */
  corruptLevel: number
  /** `level + corruptLevel`, never below 1: the level PoB calculates with. */
  effectiveLevel: number
  /** True when the gem's level is above the character's level. */
  aboveCharacter: boolean
}

/** Enabled gems in enabled groups whose level is corrupted, or above the character's level. Other gems are unremarkable. */
export function auditGemLevels(groups: readonly PobSocketGroup[], characterLevel: number | null): GemLevelRow[] {
  const out: GemLevelRow[] = []
  for (const g of groups) {
    if (!g.enabled) continue
    for (const gem of g.gems) {
      if (!gem.enabled || gem.level === null) continue
      const corruptLevel = gem.corruptLevel ?? 0
      const effectiveLevel = Math.max(gem.level + corruptLevel, 1)
      const aboveCharacter = characterLevel !== null && effectiveLevel > characterLevel
      if (corruptLevel === 0 && !aboveCharacter) continue
      out.push({ name: gem.nameSpec, level: gem.level, corruptLevel, effectiveLevel, aboveCharacter })
    }
  }
  return out
}
