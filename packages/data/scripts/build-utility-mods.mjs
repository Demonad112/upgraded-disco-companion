/**
 * Build the flask and charm mod ladders (PB-14).
 *
 * Output: generated/utility-mods.json
 *   { version, generatedFrom, flask: { <modId>: Mod }, charm: { <modId>: Mod } }
 *   Mod = { t: 'p' | 's', affix, lvl, g, lines }   (lines keep PoB's "(min-max)" ranges)
 *
 * Source: PoB's own loaded `data.itemMods.Flask` / `.Charm` (tools/pob2/export/mods.lua), the same route as
 * mod-tiers.json (build-mod-tiers-pob.mjs). A tier is a mod's rank among the mods of its group by level, best
 * first; core derives it (`UtilityTiers`). PoB carries no stat ids for these, so none are stored: a line is read at
 * its tier by poe.ninja's mod id where a hand-off names it, else by its text and roll.
 *
 * Usage: npm run build:utility-mods -w @poe2/data   (needs LuaJIT or Docker, like build:pob)
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pobExport, pobSource } from './lib/pob.mjs'
import { writeDataVersion } from './lib/version.mjs'

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'generated')
const exported = pobExport('mods')

function ladder(table, kind) {
  const out = {}
  for (const id of Object.keys(table).sort()) {
    const m = table[id]
    if (m.type !== 'Prefix' && m.type !== 'Suffix') continue
    if (!m.group || !Array.isArray(m.lines) || m.lines.length === 0) throw new Error(`${kind} mod ${id} has no group or text`)
    out[id] = { t: m.type === 'Prefix' ? 'p' : 's', affix: m.affix || null, lvl: m.level ?? 0, g: m.group, lines: m.lines }
  }
  return out
}

const flask = ladder(exported.flask ?? {}, 'flask')
const charm = ladder(exported.charm ?? {}, 'charm')
if (!Object.keys(flask).length || !Object.keys(charm).length) throw new Error('the exporter returned no flask or charm mods: is tools/pob2/export/mods.lua current?')

mkdirSync(outDir, { recursive: true })
writeFileSync(join(outDir, 'utility-mods.json'), JSON.stringify({ version: 1, generatedFrom: pobSource, flask, charm }) + '\n')
writeDataVersion(outDir)
console.log(`utility-mods.json: ${Object.keys(flask).length} flask mods, ${Object.keys(charm).length} charm mods (${pobSource})`)
