'use client'

import { useState } from 'react'
import type { OutlineBox, OutlineConfigMode, OutlineNinjaFill } from '@poe2/core'
import { characterShareLink } from '@/lib/pobLink'
import { Button } from '@/components/shared/controls'

/**
 * Shares a link that opens this character again: the share sheet on phones, the clipboard elsewhere. Any code (pasted or
 * carried by a poe.ninja hand-off) gives `#pob=<code>`, plus the box's toggle and poe.ninja's extra rows
 * (`characterShareLink`, lib/pobLink.ts).
 */
export function CopyLink({
  url,
  code,
  box,
  config,
  ninja,
  name,
}: {
  url: string | null
  code?: string | null
  /** The box the code was pasted into and its config toggle; the link carries them so it re-opens the same way. */
  box?: OutlineBox | undefined
  config?: OutlineConfigMode | undefined
  ninja?: OutlineNinjaFill | undefined
  name: string
}) {
  const [status, setStatus] = useState<string | null>(null)

  const share = async () => {
    const link = characterShareLink(window.location.href, { url, code, box, config, ninja })
    if (!link) return
    try {
      if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: `${name} — PoE2 Endgame Companion`, url: link })
        return
      }
      await navigator.clipboard.writeText(link)
      setStatus('Link copied')
    } catch (err) {
      // Closing the share sheet is not a failure worth reporting.
      if ((err as Error).name !== 'AbortError') setStatus('Could not copy — use the address bar')
    }
    window.setTimeout(() => setStatus(null), 2500)
  }

  return (
    <div className="flex items-center gap-2">
      <Button size="sm" onClick={() => void share()}>
        Copy link
      </Button>
      <span role="status" aria-live="polite" className="text-[length:var(--fs-11)] text-ink-mute">
        {status}
      </span>
    </div>
  )
}
