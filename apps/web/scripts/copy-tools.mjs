/**
 * Copy the poe.ninja hand-off userscript (NI1 phase 2) into public/tools/ so the static export serves it: opening
 * /tools/poe2-companion.user.js offers the Tampermonkey install, and its @updateURL points there.
 *
 * The copy in public/tools/ is generated and gitignored. Source: tools/userscript/.
 */

import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const from = join(here, '..', '..', '..', 'tools', 'userscript')
const to = join(here, '..', 'public', 'tools')

mkdirSync(to, { recursive: true })
copyFileSync(join(from, 'poe2-companion.user.js'), join(to, 'poe2-companion.user.js'))
process.stdout.write('  tools/poe2-companion.user.js\n')
