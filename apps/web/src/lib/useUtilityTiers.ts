'use client'

/** Flask and charm ladders (`utility-mods.json`, ~20 KB), loaded once for the Sheet's utility tiers (PB-14). Optional: without it the lines say so. */

import { useEffect, useState } from 'react'
import { UtilityTiers, type UtilityModData } from '@poe2/core'
import { loadDataFile } from '@/lib/useDataFile'

let cached: UtilityTiers | null = null
let inFlight: Promise<UtilityTiers | null> | null = null

function load(): Promise<UtilityTiers | null> {
  if (cached) return Promise.resolve(cached)
  inFlight ??= loadDataFile<UtilityModData>('utility-mods.json')
    .then((d) => (cached = new UtilityTiers(d)))
    .catch(() => null)
    .finally(() => {
      inFlight = null
    })
  return inFlight
}

export function useUtilityTiers(enabled: boolean): UtilityTiers | null {
  const [tiers, setTiers] = useState<UtilityTiers | null>(cached)
  useEffect(() => {
    if (!enabled || tiers) return
    let live = true
    void load().then((t) => live && setTiers(t))
    return () => {
      live = false
    }
  }, [enabled, tiers])
  return tiers
}
