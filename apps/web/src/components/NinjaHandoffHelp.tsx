'use client'

import { useState } from 'react'
import { BASE_PATH } from '@/lib/basePath'
import { Button } from './shared/controls'

const USERSCRIPT_URL = `${BASE_PATH}/tools/poe2-companion.user.js`
const BOOKMARKLET_URL = `${BASE_PATH}/tools/bookmarklet.txt`

type Bookmarklet = { status: 'idle' | 'loading' | 'error' } | { status: 'ready'; text: string }

/**
 * Install steps for the two poe.ninja hand-off tools (NI1 phase 2, `lib/ninjaHandoff.ts`). Closed by default; the
 * bookmarklet text is fetched the first time the panel opens, so the page pays nothing for it.
 */
export function NinjaHandoffHelp() {
  const [bookmarklet, setBookmarklet] = useState<Bookmarklet>({ status: 'idle' })
  const [copied, setCopied] = useState(false)

  const load = () => {
    if (bookmarklet.status !== 'idle') return
    setBookmarklet({ status: 'loading' })
    fetch(BOOKMARKLET_URL)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((text) => setBookmarklet({ status: 'ready', text: text.trim() }))
      .catch(() => setBookmarklet({ status: 'error' }))
  }

  const copy = async () => {
    if (bookmarklet.status !== 'ready') return
    try {
      await navigator.clipboard.writeText(bookmarklet.text)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <details
      data-surface="data"
      className="card mt-4"
      data-testid="ninja-handoff-help"
      onToggle={(e) => {
        if (e.currentTarget.open) load()
      }}
    >
      <summary className="flex min-h-[var(--tap-min)] cursor-pointer items-center px-4 text-sm text-ink-dim">
        Open characters from poe.ninja without pasting
      </summary>
      <div className="space-y-5 border-t border-line p-4 text-sm text-ink-dim">
        <section>
          <h3 className="eyebrow mb-2">Computer: Tampermonkey</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              Install the <a className="text-accent underline underline-offset-2" href="https://www.tampermonkey.net/" target="_blank" rel="noopener noreferrer">Tampermonkey</a> browser
              extension.
            </li>
            <li>
              Open{' '}
              <a className="text-accent underline underline-offset-2" href={USERSCRIPT_URL} target="_blank" rel="noopener">
                the companion userscript
              </a>{' '}
              and press Install in the Tampermonkey tab.
            </li>
            <li>On a poe.ninja PoE2 character page, press Open in Companion (bottom right). The character opens here in a new tab.</li>
          </ol>
        </section>
        <section>
          <h3 className="eyebrow mb-2">Phone or no extension: bookmarklet</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Copy the bookmarklet below.</li>
            <li>Bookmark any page, edit the bookmark, name it PoE2 Companion and paste the copied text as its URL.</li>
            <li>On a poe.ninja PoE2 character page, open your bookmarks and tap PoE2 Companion. On Android Chrome, type its name in the address bar and tap it.</li>
          </ol>
          {bookmarklet.status === 'ready' ? (
            <div className="mt-3 space-y-2">
              <textarea
                readOnly
                aria-label="Bookmarklet"
                value={bookmarklet.text}
                rows={3}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full resize-none border border-line bg-surface-sunken p-2 font-mono text-[length:var(--fs-11)] text-ink-mute"
              />
              <Button size="sm" onClick={() => void copy()}>
                {copied ? 'Copied' : 'Copy bookmarklet'}
              </Button>
            </div>
          ) : (
            <p className="mt-3 text-ink-mute">{bookmarklet.status === 'error' ? "The bookmarklet didn't load. Reload the page and try again." : 'Loading…'}</p>
          )}
        </section>
        <p className="text-ink-mute">
          Both read the character on poe.ninja in your browser and pass it here. Nothing goes through a server, and each hand-off works once, for 10 minutes.
        </p>
      </div>
    </details>
  )
}
