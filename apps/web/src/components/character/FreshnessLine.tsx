'use client'

import { BONDED_INACTIVE_NOTE, characterFreshness, type Analysis } from '@poe2/core'

/**
 * NI1 A3 row 2: when poe.ninja's copy of the character is from, and a re-import hint when poe.ninja checked it after
 * its last update. Renders nothing for a pasted code (no timestamps). Copy: docs/COPY.md; the code is the truth, so
 * this never says anything is out of date, only when the data was taken.
 */
export function FreshnessLine({ analysis }: { analysis: Analysis }) {
  const { asOf, hint } = characterFreshness(analysis.model)
  if (!asOf) return null
  return (
    <p className="text-sm text-ink-mute" data-testid="freshness">
      {asOf}
      {hint ? ` ${hint}` : ''}
    </p>
  )
}

/** NI1 A3 row 1: bonded rune lines poe.ninja lists while `enableBondedMods` is off. Shown as inactive, never counted. */
export function InactiveBondedNote({ analysis }: { analysis: Analysis }) {
  const rows = analysis.items.filter((i) => i.active && i.inactiveMods.length > 0)
  if (!rows.length) return null
  return (
    <div className="text-sm text-ink-mute" data-testid="inactive-bonded">
      <p>{BONDED_INACTIVE_NOTE}</p>
      <ul>
        {rows.map((i) => (
          <li key={i.slotId}>
            {i.name || i.baseType}: {i.inactiveMods.join(', ')} (inactive)
          </li>
        ))}
      </ul>
    </div>
  )
}
