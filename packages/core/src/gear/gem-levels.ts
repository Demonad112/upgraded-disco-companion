/**
 * Gem levels (PB-15 row 9, PB-16): the level a code's enabled gems run at, with `Gem@corruptLevel` applied (PoB calculates at
 * `level + corruptLevel`, `CalcSetup.lua`), whether a gem sits above the character's own level, and how many levels it
 * is behind the highest level the character's level allows.
 *
 * The code's gem levels and the character level are read from the code (`pob-export`). "Levels behind" also needs PoB's
 * per-level `levelRequirement`, from `generated/skill-levels.json` (125 attack skills; spells and supports are not in
 * it). A gem that table does not cover is named in `notChecked`, never guessed.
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
  /**
   * Levels between the shown `level` (a corruption is not the player's to change) and the highest level the character
   * level allows, 0 when at or above it. Null when the gem is not covered by `requirements` or the level is unknown.
   */
  levelsBehind: number | null
}

/** Per gem name, the character level each gem level needs (`levelRequirement`), indexed by gem level - 1. */
export type GemLevelRequirements = Readonly<Record<string, readonly number[]>>

export interface GemLevelAudit {
  rows: GemLevelRow[]
  /** Enabled gems whose "levels behind" could not be checked (not in `requirements`, or no character level). */
  notChecked: string[]
}

/** A gem levels to 20 by itself; PoB's table runs on to 40 for item-granted levels, which are not "behind". */
const MAX_GEM_LEVEL = 20

/** The highest gem level (up to {@link MAX_GEM_LEVEL}) a character of `characterLevel` can use, given the per-level requirements; 0 if none. */
function allowedGemLevel(requirements: readonly number[], characterLevel: number): number {
  let allowed = 0
  for (let i = 0; i < Math.min(requirements.length, MAX_GEM_LEVEL) && requirements[i]! <= characterLevel; i++) allowed = i + 1
  return allowed
}

/** Enabled gems in enabled groups whose level is corrupted, above the character's level, or behind what it allows. */
export function auditGemLevels(
  groups: readonly PobSocketGroup[],
  characterLevel: number | null,
  requirements: GemLevelRequirements = {},
): GemLevelAudit {
  const rows: GemLevelRow[] = []
  const notChecked: string[] = []
  for (const g of groups) {
    if (!g.enabled) continue
    for (const gem of g.gems) {
      if (!gem.enabled || gem.level === null) continue
      const corruptLevel = gem.corruptLevel ?? 0
      const effectiveLevel = Math.max(gem.level + corruptLevel, 1)
      const aboveCharacter = characterLevel !== null && effectiveLevel > characterLevel
      const table = requirements[gem.nameSpec]
      const levelsBehind = table && characterLevel !== null ? Math.max(allowedGemLevel(table, characterLevel) - gem.level, 0) : null
      if (levelsBehind === null && !notChecked.includes(gem.nameSpec)) notChecked.push(gem.nameSpec)
      if (corruptLevel === 0 && !aboveCharacter && !levelsBehind) continue
      rows.push({ name: gem.nameSpec, level: gem.level, corruptLevel, effectiveLevel, aboveCharacter, levelsBehind })
    }
  }
  return { rows, notChecked }
}
