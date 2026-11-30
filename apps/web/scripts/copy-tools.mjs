/**
 * Copy the poe.ninja hand-off tools (NI1 phase 2) into public/tools/ so the static export serves them:
 *  - poe2-companion.user.js: the Tampermonkey userscript; opening its URL offers the install.
 *  - bookmarklet.txt: tools/userscript/bookmarklet.js as one `javascript:` URL, which the help panel shows for copying.
 *
 * The copies in public/tools/ are generated and gitignored. Source: tools/userscript/.
 */

import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const from = join(here, '..', '..', '..', 'tools', 'userscript')
const to = join(here, '..', 'public', 'tools')

/** The bookmarklet source as a `javascript:` URL: block comments dropped, lines joined (the source ends every statement with `;`). */
export function toBookmarklet(source) {
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join(' ')
  return `javascript:${encodeURIComponent(code)}`
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  mkdirSync(to, { recursive: true })
  copyFileSync(join(from, 'poe2-companion.user.js'), join(to, 'poe2-companion.user.js'))
  writeFileSync(join(to, 'bookmarklet.txt'), toBookmarklet(readFileSync(join(from, 'bookmarklet.js'), 'utf8')))
  process.stdout.write('  tools/poe2-companion.user.js\n  tools/bookmarklet.txt\n')
}
