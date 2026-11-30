/**
 * Two character outlines side by side: every number the code carries in both (stats, each skill group's DPS) with the
 * change, and each gear slot whose item differs. Pure; the Sheet's Compare panel shows it.
 */

import type { CharacterOutline, OutlineField } from '@poe2/core'

export interface OutlineDiffRow {
  section: string
  label: string
  a: number | null
  b: number | null
  /** b − a; null when either side is missing. */
  delta: number | null
  unit?: string
}

export interface OutlineDiff {
  stats: OutlineDiffRow[]
  gear: { slot: string; a: string | null; b: string | null }[]
}

const num = (f: OutlineField<unknown> | undefined): number | null => (f && f.provenance !== 'missing' && typeof f.value === 'number' ? f.value : null)
const str = (f: OutlineField<unknown> | undefined): string | null => (f && f.provenance !== 'missing' ? String(f.value) : null)

export function diffOutlines(a: CharacterOutline, b: CharacterOutline): OutlineDiff {
  const stats: OutlineDiffRow[] = []
  const add = (section: string, fa: OutlineField<unknown>[], fb: OutlineField<unknown>[]) => {
    const mb = new Map(fb.map((f) => [f.key, f]))
    const seen = new Set<string>()
    for (const f of [...fa, ...fb]) {
      if (seen.has(f.key)) continue
      seen.add(f.key)
      const x = num(fa.find((y) => y.key === f.key))
      const y = num(mb.get(f.key))
      if (x === null && y === null) continue
      if (x !== null && y !== null && Math.abs(x - y) < 1e-9) continue
      stats.push({ section, label: f.label, a: x, b: y, delta: x !== null && y !== null ? y - x : null, ...(f.unit ? { unit: f.unit } : {}) })
    }
  }
  const dpsOf = (o: CharacterOutline) => o.skills.map((g) => ({ ...g.dps, key: `dps:${g.index}:${g.label}`, label: `${g.label} DPS` }))
  add('Skills', dpsOf(a), dpsOf(b))
  add('Character', a.character, b.character)
  add('Defensive', a.defensive, b.defensive)
  add('Recovery', a.recovery, b.recovery)

  const slots = new Map<string, { a: string | null; b: string | null }>()
  for (const it of a.equipment) slots.set(it.slot, { a: str(it.name), b: null })
  for (const it of b.equipment) slots.set(it.slot, { a: slots.get(it.slot)?.a ?? null, b: str(it.name) })
  const gear = [...slots].filter(([, v]) => v.a !== v.b).map(([slot, v]) => ({ slot, ...v }))
  return { stats, gear }
}
