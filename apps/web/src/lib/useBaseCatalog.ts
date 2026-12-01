'use client'

import { useEffect, useState } from 'react'
import { BaseCatalog, type BaseData } from '@poe2/core'
import { loadDataFile } from '@/lib/useDataFile'

/** The item bases (`bases.json`, shared with the Damage tab's fetch). Null until loaded or if it fails: the item requirement check is then simply absent. */
export function useBaseCatalog(enabled: boolean): BaseCatalog | null {
  const [catalog, setCatalog] = useState<BaseCatalog | null>(null)
  useEffect(() => {
    if (!enabled) return
    let live = true
    loadDataFile<BaseData>('bases.json').then(
      (d) => live && setCatalog(new BaseCatalog(d)),
      () => {},
    )
    return () => {
      live = false
    }
  }, [enabled])
  return catalog
}
