/**
 * The character sheet as a file: Markdown (Discord, Reddit, notes) and one self-contained HTML page (opens offline,
 * prints to PDF through its print sheet). Both are built from the same `CharacterOutline` the Sheet tab shows, so the
 * file matches the screen. Pure: no DOM except `downloadText`.
 */

import { labelOf, type CharacterOutline, type OutlineField, type OutlineItem } from '@poe2/core'

/** What the file states besides the outline: where it came from and how fresh it is. */
export interface SheetExtras {
  /** A link that re-opens this character (`characterShareLink`), or null. */
  shareLink: string | null
  /** Game data revision the analysis used (`SHIPPED_DATA_VERSION`). */
  dataRevision: string | null
  /** The Path of Building commit the engine and the oracle are pinned to. */
  pobPin: string | null
  /** PoB's version string when its engine answered for this code; null when it did not run. */
  engine: string | null
  /** ISO time the file was made. */
  generatedAt: string
}

export const fmt = (v: unknown): string => (typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(v))

/** A field's value as the Sheet prints it: the reason when missing, a roll range in words, else value and unit. */
export function valueText(f: OutlineField<unknown>): string {
  if (f.provenance === 'missing') return `missing: ${(f as { reason: string }).reason}`
  const v = f.value
  if (v && typeof v === 'object' && 'min' in v) {
    const r = v as { min: number; max: number; roll: number }
    return `${r.min} to ${r.max} (rolled ${Math.round(r.roll * 100)}%)`
  }
  return `${fmt(v)}${f.unit ? (f.unit === '%' || f.unit === 'm' ? f.unit : ` ${f.unit}`) : ''}`
}

const badge = (f: OutlineField<unknown>): string => (f.provenance === 'missing' ? '' : labelOf(f.provenance).text)

/** The quick-stats strip: the figures a reader looks for first, in this order, when the outline has them. */
const QUICK_KEYS = [
  'life', 'energyShield', 'mana', 'spirit', 'ehp', 'fireResist', 'coldResist', 'lightningResist', 'chaosResist',
  'armour', 'evasion', 'evadeChance', 'maxHitPhysical', 'maxHitFire', 'maxHitCold', 'maxHitLightning', 'maxHitChaos', 'movementSpeed',
]

export function quickStats(o: CharacterOutline): OutlineField<unknown>[] {
  const all = new Map<string, OutlineField<unknown>>([...o.character, ...o.defensive, ...o.recovery].map((f) => [f.key, f]))
  const main = o.skills.find((g) => g.main)
  const out: OutlineField<unknown>[] = []
  if (main && main.dps.provenance !== 'missing') out.push({ ...main.dps, label: `${o.mainSkill.name.value ?? main.label} DPS` })
  for (const k of QUICK_KEYS) {
    const f = all.get(k)
    if (f && f.provenance !== 'missing') out.push(f)
  }
  return out
}

/** `<name>-<class>-<YYYY-MM-DD>-poe2-sheet.<ext>`. */
export function sheetFileName(o: CharacterOutline, ext: 'html' | 'md', now = new Date()): string {
  const slug = (s: unknown) =>
    String(s ?? '')
      .replace(/[^\w-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase()
  const id = o.identity
  const name = slug(str(id.name)) || 'character'
  const cls = slug(str(id.ascendancy) ?? str(id.className))
  return `${[name, cls, now.toISOString().slice(0, 10)].filter(Boolean).join('-')}-poe2-sheet.${ext}`
}

const missingOf = (o: CharacterOutline) => [...new Map(o.missing.map((m) => [m.key, m])).values()].filter((m) => !/\.(range|tier)$/.test(m.key))
const str = (f: OutlineField<unknown>) => (f.provenance === 'missing' ? null : f.value)
const present = (fs: OutlineField<unknown>[]) => fs.filter((f) => f.provenance !== 'missing')
const titleOf = (o: CharacterOutline) => String(str(o.identity.name) ?? 'Character')
const subtitleOf = (o: CharacterOutline) =>
  [o.identity.ascendancy, o.identity.className, o.identity.level]
    .filter((f) => f.provenance !== 'missing')
    .map((f) => (f.key === 'level' ? `level ${fmt(f.value)}` : String(f.value)))
    .join(' · ')
export const sourceOf = (o: CharacterOutline) =>
  `${o.box === 'ninja' ? 'poe.ninja code' : 'PoB2 code'} · ${o.configMode === 'ninja' ? 'poe.ninja config' : o.configMode === 'own' ? 'own config' : 'no config'}`

/** The freshness line the Sheet shows (game data, PoB pin, engine); the file adds when it was made. */
export function freshness(x: SheetExtras): string {
  return [
    x.dataRevision ? `game data ${x.dataRevision}` : null,
    x.pobPin ? `PoB pin ${x.pobPin.slice(0, 7)}` : null,
    x.engine ? `PoB engine ${x.engine}` : 'PoB engine not run',
  ]
    .filter(Boolean)
    .join(' · ')
}
const stamp = (x: SheetExtras) => `made ${x.generatedAt.slice(0, 16).replace('T', ' ')} UTC · ${freshness(x)}`

export const gemsOf = (g: CharacterOutline['skills'][number]) =>
  g.gems.map((x) => `${x.name}${x.level.value !== null ? ` ${x.level.value}` : ''}`).join(', ') || 'no gems'

const itemLine = (it: OutlineItem) =>
  `${it.slot}: ${valueText(it.name)}${it.base.provenance !== 'missing' && it.base.value !== it.name.value ? ` (${valueText(it.base)})` : ''}${it.corrupted ? ', corrupted' : ''}`

const tierText = (l: OutlineItem['lines'][number]) =>
  [l.tier.provenance !== 'missing' ? `T${l.tier.value}` : null, l.range.provenance !== 'missing' ? valueText(l.range) : null].filter(Boolean).join(', ')

const LEGEND = 'Sources: **observed** read from the code or poe.ninja · **PoB calc** Path of Building’s engine · **≈ est.** estimated here · **derived** arithmetic on observed values.'

/** Each skill group (main first marked) and sub-skill row as a field: label carries the gems, value is the DPS or why it is missing. */
const skillRows = (o: CharacterOutline): OutlineField<unknown>[] => [
  ...o.skills.map((g) => ({ ...g.dps, label: `${g.label}${g.main ? ' (main)' : ''} — ${gemsOf(g)}` })),
  ...o.otherFullDps.map((f) => ({ ...f, label: `${f.label.replace(/ DPS$/, '')} (sub-skill)` })),
]

/** The stat tables, in file order; Config carries its statement as a note. */
const statSections = (o: CharacterOutline): [string, OutlineField<unknown>[], string?][] => [
  ['Character', present(o.character)],
  ['Defensive', present(o.defensive)],
  ['Recovery', present(o.recovery)],
  ['Passive tree', present([...o.tree.points, ...o.tree.keystones, ...o.tree.ascendancyNodes])],
  ['Config', present(o.config.settings), o.config.statement],
  ['Quest rewards', present(o.config.questRewards)],
  ['Quest rewards not taken', present(o.config.questGaps)],
]

// ---------- Markdown ----------

export function outlineToMarkdown(o: CharacterOutline, x: SheetExtras): string {
  const md: string[] = []
  const row = (f: OutlineField<unknown>, label = f.label) => `| ${label} | ${valueText(f)} | ${badge(f)} |`
  const table = (fs: OutlineField<unknown>[]) => (fs.length ? ['| Stat | Value | Source |', '|---|---|---|', ...fs.map((f) => row(f))] : ['_none_'])
  md.push(`# ${titleOf(o)}`, '', `**${subtitleOf(o)}**  `, `${sourceOf(o)} · ${stamp(x)}`, '')
  md.push('## Quick stats', '', ...table(quickStats(o)), '')
  md.push('## Skills', '', ...table(skillRows(o)), '')
  md.push('## Gear', '')
  for (const it of [...o.equipment, ...o.utility]) {
    md.push(`- **${itemLine(it)}**`)
    for (const l of it.lines) {
      const t = tierText(l)
      md.push(`  - ${valueText(l.text)}${t ? ` _(${t})_` : ''}`)
    }
  }
  for (const [t, fs, note] of statSections(o)) md.push(`## ${t}`, '', ...(note ? [`_${note}_`, ''] : []), ...table(fs), '')
  md.push(`## Not in the code (${missingOf(o).length})`, '', ...missingOf(o).map((m) => `- ${m.label}: ${m.reason}`), '')
  md.push('---', '', LEGEND)
  if (x.shareLink) md.push('', `Open it: ${x.shareLink}`)
  return md.join('\n') + '\n'
}

// ---------- HTML ----------

const esc = (s: unknown) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const CSS = `body{margin:auto;max-width:960px;padding:16px;background:#0d0f14;color:#e8e2d0;font:14px system-ui,sans-serif}
h1,h2,a{color:#c9a45c}h1,h2{font-family:Georgia,serif;text-transform:uppercase}
section{border:1px solid #2a3140;padding:12px 16px;margin-top:14px}
.quick{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}.q{border:1px solid #2a3140;padding:8px}.q b{display:block;font-size:18px}
table{width:100%;border-collapse:collapse}td,th{padding:4px 6px;border-bottom:1px solid #2a3140;text-align:left}.n{text-align:right}
.b{font:10px monospace;border:1px solid;padding:0 4px;color:#7fa6d6}.b-observed{color:#7fb08a}.b-estimate{color:#d6a35c}
.sub,.t,.q span,th{color:#a49f92;font-size:12px}ul.items{list-style:none;padding:0}textarea{width:100%}
@media print{body{background:#fff;color:#111}details{display:none}section{break-inside:avoid}}
`

const hBadge = (f: OutlineField<unknown>) => {
  if (f.provenance === 'missing') return ''
  const l = labelOf(f.provenance)
  return `<span class="b b-${l.label}">${esc(l.text)}</span>`
}
const hTable = (fs: OutlineField<unknown>[]) =>
  fs.length ? `<table>${fs.map((f) => `<tr><td>${esc(f.label)}</td><td class="n">${esc(valueText(f))}</td><td>${hBadge(f)}</td></tr>`).join('')}</table>` : '<p class="t">none</p>'
const hSection = (title: string, body: string) => `<section><h2>${esc(title)}</h2>${body}</section>`

export function outlineToHtml(o: CharacterOutline, x: SheetExtras, code?: string | null): string {
  const quick = quickStats(o)
    .map((f) => `<div class="q"><span>${esc(f.label)}</span><b>${esc(valueText(f))}</b>${hBadge(f)}</div>`)
    .join('')
  const gear = `<ul class="items">${[...o.equipment, ...o.utility]
    .map(
      (it) =>
        `<li><b>${esc(itemLine(it))}</b><ul>${it.lines
          .map((l) => {
            const t = tierText(l)
            return `<li>${esc(valueText(l.text))}${t ? ` <span class="t">(${esc(t)})</span>` : ''}</li>`
          })
          .join('')}</ul></li>`,
    )
    .join('')}</ul>`
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titleOf(o))} — PoE2 character sheet</title><style>${CSS}</style></head><body><main>
<h1>${esc(titleOf(o))}</h1><p class="sub">${esc(subtitleOf(o))}</p><p class="stamp">${esc(sourceOf(o))} · ${esc(stamp(x))}</p>
${hSection('Quick stats', `<div class="quick">${quick}</div>`)}
${hSection('Skills', hTable(skillRows(o)))}
${hSection('Gear', gear)}
<div>${statSections(o).map(([t, fs, n]) => hSection(t, (n ? `<p class="sub">${esc(n)}</p>` : '') + hTable(fs))).join('')}</div>
${hSection(`Not in the code (${missingOf(o).length})`, `<details><summary>Show what a code does not carry, and why</summary><ul>${missingOf(o).map((m) => `<li>${esc(m.label)}: ${esc(m.reason)}</li>`).join('')}</ul></details>`)}
<section><p class="t">${esc(LEGEND.replace(/\*\*/g, ''))}</p>
${x.shareLink ? `<p><a href="${esc(x.shareLink)}">Open it</a></p>` : ''}
${code ? `<details><summary>Path of Building code</summary><textarea readonly>${esc(code)}</textarea></details>` : ''}</section>
</main></body></html>
`
}

/** Save `text` as a file (Blob + `<a download>`, as the checklist's progress export does). */
export function downloadText(name: string, mime: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}
