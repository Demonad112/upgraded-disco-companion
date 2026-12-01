'use client'

import { useEffect, useState } from 'react'
import type { GemLevelRequirements } from '@poe2/core'
import { loadDataFile } from '@/lib/useDataFile'

/**
 * Per gem, the character level each gem level needs (`levelRequirement` in `skill-levels.json`, shared with the Damage
 * tab's fetch). Null until loaded or if it fails: "levels behind" then reads "not checked".
 */
export function useGemLevelRequirements(enabled: boolean): GemLevelRequirements | null {
  const [table, setTable] = useState<GemLevelRequirements | null>(null)
  useEffect(() => {
    if (!enabled) return
    let live = true
    loadDataFile<{ actives: Record<string, { levels: number[][] }> }>('skill-levels.json').then(
      (d) => {
        if (!live) return
        const out: Record<string, number[]> = {}
        for (const [name, a] of Object.entries(d.actives)) out[name] = a.levels.map((l) => l[4] ?? 0)
        setTable(out)
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [enabled])
  return table
}
