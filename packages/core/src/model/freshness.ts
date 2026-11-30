import type { CharModel } from './types.js'

/**
 * NI1 A3 row 2. When the character data is from, and a re-import hint when poe.ninja checked the character after
 * its last update. `updatedUtc`, `lastSeenUtc` and `lastCheckedUtc` stay out of the cache key (`cache/key.ts`).
 * The code is the truth: this never says a code or an import is wrong, only when it was taken.
 */
export interface CharacterFreshness {
  /** "As of YYYY-MM-DD, as poe.ninja has it." Null when `updatedUtc` is absent or unreadable. */
  asOf: string | null
  /** Set only when `lastCheckedUtc` is later than `updatedUtc`. */
  hint: string | null
}

function readDay(iso: unknown): { ms: number; day: string } | null {
  if (typeof iso !== 'string') return null
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? { ms, day: new Date(ms).toISOString().slice(0, 10) } : null
}

export function characterFreshness(model: Pick<CharModel, 'updatedUtc' | 'lastCheckedUtc'>): CharacterFreshness {
  const updated = readDay(model.updatedUtc)
  if (!updated) return { asOf: null, hint: null }
  const checked = readDay(model.lastCheckedUtc)
  return {
    asOf: `As of ${updated.day}, as poe.ninja has it.`,
    hint: checked && checked.ms > updated.ms ? `poe.ninja checked again on ${checked.day}. If you changed anything since, re-import.` : null,
  }
}
