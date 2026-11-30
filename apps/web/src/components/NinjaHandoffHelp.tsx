import { BASE_PATH } from '@/lib/basePath'

const USERSCRIPT_URL = `${BASE_PATH}/tools/poe2-companion.user.js`
const link = 'text-accent underline underline-offset-2'

/**
 * Setup and use of the poe.ninja hand-off userscript (NI1 phase 2, `lib/ninjaHandoff.ts`). Closed by default. The
 * bookmarklet that sat here was removed on 2026-11-30 (owner: "Disregard the bookmarklet and keep the script").
 */
export function NinjaHandoffHelp() {
  return (
    <details data-surface="data" className="card mt-4" data-testid="ninja-handoff-help">
      <summary className="flex min-h-[var(--tap-min)] cursor-pointer items-center px-4 text-sm text-ink-dim">
        Open characters from poe.ninja without pasting
      </summary>
      <div className="space-y-5 border-t border-line p-4 text-sm text-ink-dim">
        <section>
          <h3 className="eyebrow mb-2">Set up once</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              Install the{' '}
              <a className={link} href="https://www.tampermonkey.net/" target="_blank" rel="noopener noreferrer">
                Tampermonkey
              </a>{' '}
              extension. On a computer: Chrome, Edge or Firefox. On Android: Edge or Firefox.
            </li>
            <li>In Chrome or Edge, open the extension&apos;s details and turn on Allow user scripts, or the script won&apos;t run.</li>
            <li>
              Open{' '}
              <a className={link} href={USERSCRIPT_URL} target="_blank" rel="noopener">
                the companion userscript
              </a>{' '}
              and press Install in the Tampermonkey tab. It updates itself after that.
            </li>
          </ol>
        </section>
        <section>
          <h3 className="eyebrow mb-2">Use it</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Open a PoE2 character on poe.ninja and wait until its Path of Building import code shows.</li>
            <li>Press Open in Companion, bottom right.</li>
            <li>The character opens here in a new tab.</li>
          </ol>
          <p className="mt-2">
            Save character sheet, beside it, downloads the whole character as poe.ninja shows it: gear with every mod, skills and supports, defences,
            passives, stat breakdowns and the page&apos;s text, as a Markdown sheet and a JSON file.
          </p>
          <p className="mt-2 text-ink-mute">
            No button? Reload the poe.ninja page. &ldquo;No PoB code on this page yet&rdquo;: wait for the page to finish loading and press it again.
          </p>
        </section>
        <p className="text-ink-mute">
          The script reads the character in your browser and passes it here. Nothing goes through a server, and each hand-off works once, for 10 minutes.
        </p>
      </div>
    </details>
  )
}
