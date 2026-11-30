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
    return `${r.min} to ${r.max}, rolled ${Math.round(r.roll * 100)}% of the way`
  }
  return `${fmt(v)}${f.unit ? (f.unit === '%' || f.unit === 'm' ? f.unit : ` ${f.unit}`) : ''}`
}

const badge = (f: OutlineField<unknown>): string => (f.provenance === 'missing' ? '' : labelOf(f.provenance).text)

/** The quick-stats strip: the figures a reader looks for first, in this order, when the outline has them. */
const QUICK_KEYS = [
  'life', 'energyShield', 'mana', 'spirit', 'ehp', 'fireResist', 'coldResist', 'lightningResist', 'chaosResist',
  'armour', 'damageReduction', 'evasion', 'evadeChance', 'deflectChance', 'maxHitPhysical', 'maxHitFire', 'maxHitCold',
  'maxHitLightning', 'maxHitChaos', 'movementSpeed', 'powerCharges', 'frenzyCharges', 'enduranceCharges',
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
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^\w-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase()
  const id = o.identity
  const name = id.name.provenance === 'missing' ? 'character' : slug(id.name.value) || 'character'
  const cls = id.ascendancy.provenance !== 'missing' ? slug(id.ascendancy.value) : id.className.provenance !== 'missing' ? slug(id.className.value) : ''
  return `${[name, cls, now.toISOString().slice(0, 10)].filter(Boolean).join('-')}-poe2-sheet.${ext}`
}

const present = (fs: OutlineField<unknown>[]) => fs.filter((f) => f.provenance !== 'missing')
const titleOf = (o: CharacterOutline) => (o.identity.name.provenance === 'missing' ? 'Character' : String(o.identity.name.value))
const subtitleOf = (o: CharacterOutline) =>
  [o.identity.ascendancy, o.identity.className, o.identity.level]
    .filter((f) => f.provenance !== 'missing')
    .map((f, i, a) => (f.key === 'level' ? `level ${fmt(f.value)}` : f.key === 'className' && a.some((x) => x.key === 'ascendancy') ? '' : String(f.value)))
    .filter(Boolean)
    .join(' · ')
const sourceOf = (o: CharacterOutline) =>
  `${o.box === 'ninja' ? 'poe.ninja code' : 'PoB2 code'} · ${o.configMode === 'ninja' ? 'poe.ninja config' : o.configMode === 'own' ? 'own config' : 'no config'}`

function stamp(x: SheetExtras): string {
  return [
    `made ${x.generatedAt.slice(0, 16).replace('T', ' ')} UTC`,
    x.dataRevision ? `game data ${x.dataRevision}` : null,
    x.pobPin ? `PoB pin ${x.pobPin.slice(0, 7)}` : null,
    x.engine ? `PoB engine ${x.engine}` : 'PoB engine not run',
  ]
    .filter(Boolean)
    .join(' · ')
}

const gemsOf = (g: CharacterOutline['skills'][number]) =>
  g.gems.map((x) => `${x.name}${x.level.value !== null ? ` ${x.level.value}` : ''}`).join(', ') || 'no gems'

const itemLine = (it: OutlineItem) =>
  `${it.slot}: ${valueText(it.name)}${it.base.provenance !== 'missing' && it.base.value !== it.name.value ? ` (${valueText(it.base)})` : ''}${it.corrupted ? ', corrupted' : ''}`

const tierText = (l: OutlineItem['lines'][number]) =>
  [l.tier.provenance !== 'missing' ? `T${l.tier.value}` : null, l.range.provenance !== 'missing' ? valueText(l.range) : null].filter(Boolean).join(', ')

// ---------- Markdown ----------

export function outlineToMarkdown(o: CharacterOutline, x: SheetExtras): string {
  const md: string[] = []
  const row = (f: OutlineField<unknown>, label = f.label) => `| ${label} | ${valueText(f)} | ${badge(f)} |`
  const table = (fs: OutlineField<unknown>[]) => (fs.length ? ['| Stat | Value | Source |', '|---|---|---|', ...fs.map((f) => row(f))] : ['_none_'])
  md.push(`# ${titleOf(o)}`, '', `**${subtitleOf(o)}**  `, `${sourceOf(o)} · ${stamp(x)}`, '')
  md.push('## Quick stats', '', ...table(quickStats(o)), '')
  md.push('## Skills', '', '| Group | DPS | Source | Gems |', '|---|---|---|---|')
  for (const g of o.skills) md.push(`| ${g.main ? '**' + g.label + '** (main)' : g.label} | ${g.dps.provenance === 'missing' ? '—' : valueText(g.dps)} | ${badge(g.dps)} | ${gemsOf(g)} |`)
  for (const f of o.otherFullDps) md.push(`| ${f.label.replace(/ DPS$/, '')} (sub-skill) | ${valueText(f)} | ${badge(f)} | |`)
  md.push('')
  md.push('## Stats', '', '### Character', '', ...table(present(o.character)), '', '### Defensive', '', ...table(present(o.defensive)), '', '### Recovery', '', ...table(present(o.recovery)), '')
  md.push('## Gear', '')
  for (const it of [...o.equipment, ...o.utility]) {
    md.push(`- **${itemLine(it)}**`)
    for (const l of it.lines) {
      const t = tierText(l)
      md.push(`  - ${valueText(l.text)}${t ? ` _(${t})_` : ''}`)
    }
  }
  md.push('', '## Passive tree', '', ...table(present([...o.tree.points, ...o.tree.keystones, ...o.tree.ascendancyNodes])), '')
  md.push('## Config', '', `_${o.config.statement}_`, '', ...table(present(o.config.settings)), '')
  md.push('## Quest rewards', '', ...table(present(o.config.questRewards)), '')
  const missing = [...new Map(o.missing.map((m) => [m.key, m])).values()].filter((m) => !/\.(range|tier)$/.test(m.key))
  md.push(`## Not in the code (${missing.length})`, '', ...missing.map((m) => `- ${m.label}: ${m.reason}`), '')
  md.push('---', '', 'Sources: **observed** read from the code or poe.ninja · **PoB calc** Path of Building’s engine · **≈ est.** estimated here · **derived** arithmetic on observed values.')
  if (x.shareLink) md.push('', `Open it: ${x.shareLink}`)
  return md.join('\n') + '\n'
}

// ---------- HTML ----------

const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const CSS = `
:root{--bg:#0d0f14;--card:#151922;--line:#2a3140;--ink:#e8e2d0;--dim:#a49f92;--mute:#6f6b62;--gold:#c9a45c;--obs:#7fb08a;--calc:#7fa6d6;--est:#d6a35c}
*{box-sizing:border-box;border-radius:0}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:960px;margin:0 auto;padding:24px 16px 48px}
h1,h2{font-family:"EB Garamond",Georgia,serif;text-transform:uppercase;letter-spacing:.06em;color:var(--gold);margin:0}
h1{font-size:30px}h2{font-size:17px;margin:0 0 8px}
.sub{color:var(--dim);margin:4px 0}.stamp{color:var(--mute);font:11px ui-monospace,Menlo,monospace}
section{background:var(--card);border:1px solid var(--line);padding:14px 16px;margin-top:14px}
.quick{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
.q{border:1px solid var(--line);padding:8px}.q b{display:block;font-size:18px}.q span{font:10px ui-monospace,Menlo,monospace;text-transform:uppercase;color:var(--dim)}
table{width:100%;border-collapse:collapse}td,th{padding:4px 6px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{font:10px ui-monospace,Menlo,monospace;text-transform:uppercase;color:var(--dim)}td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.b{font:10px ui-monospace,Menlo,monospace;padding:0 4px;border:1px solid currentColor;white-space:nowrap}
.b-observed{color:var(--obs)}.b-calculated{color:var(--calc)}.b-estimate{color:var(--est)}.b-derived,.b-nominal{color:var(--dim)}
.main td:first-child{color:var(--gold)}.gems{color:var(--mute);font-size:12px}
.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px}
ul.items{list-style:none;padding:0;margin:0}ul.items>li{padding:6px 0;border-bottom:1px solid var(--line)}ul.items ul{margin:4px 0 0;padding-left:16px;color:var(--dim);font-size:12px}
.t{color:var(--mute)}details summary{cursor:pointer;color:var(--dim)}textarea{width:100%;height:80px;background:var(--bg);color:var(--dim);border:1px solid var(--line);font:11px ui-monospace,monospace}
a{color:var(--gold)}
@media print{:root{--bg:#fff;--card:#fff;--line:#ccc;--ink:#111;--dim:#444;--mute:#666;--gold:#6b4f16;--obs:#2d6a3a;--calc:#1f4f8a;--est:#8a5a12}section{break-inside:avoid}details,.noprint{display:none}}
`

const hBadge = (f: OutlineField<unknown>) => {
  if (f.provenance === 'missing') return ''
  const l = labelOf(f.provenance)
  return `<span class="b b-${l.label}" title="${esc(l.detail)}">${esc(l.text)}</span>`
}
const hTable = (fs: OutlineField<unknown>[]) =>
  fs.length ? `<table>${fs.map((f) => `<tr><td>${esc(f.label)}</td><td class="n">${esc(valueText(f))}</td><td>${hBadge(f)}</td></tr>`).join('')}</table>` : '<p class="t">none</p>'
const hSection = (title: string, body: string) => `<section><h2>${esc(title)}</h2>${body}</section>`

export function outlineToHtml(o: CharacterOutline, x: SheetExtras, code?: string | null): string {
  const quick = quickStats(o)
    .map((f) => `<div class="q"><span>${esc(f.label)}</span><b>${esc(valueText(f))}</b>${hBadge(f)}</div>`)
    .join('')
  const skills = `<table><tr><th>Group</th><th>DPS</th><th></th></tr>${o.skills
    .map(
      (g) =>
        `<tr class="${g.main ? 'main' : ''}"><td>${esc(g.label)}${g.main ? ' (main)' : ''}<div class="gems">${esc(gemsOf(g))}</div></td><td class="n">${g.dps.provenance === 'missing' ? '—' : esc(valueText(g.dps))}</td><td>${hBadge(g.dps)}</td></tr>`,
    )
    .join('')}${o.otherFullDps.map((f) => `<tr><td>${esc(f.label.replace(/ DPS$/, ''))} <span class="t">(sub-skill)</span></td><td class="n">${esc(valueText(f))}</td><td>${hBadge(f)}</td></tr>`).join('')}</table>`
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
  const missing = [...new Map(o.missing.map((m) => [m.key, m])).values()].filter((m) => !/\.(range|tier)$/.test(m.key))
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titleOf(o))} — PoE2 character sheet</title><style>${CSS}</style></head><body><main>
<h1>${esc(titleOf(o))}</h1><p class="sub">${esc(subtitleOf(o))}</p><p class="stamp">${esc(sourceOf(o))} · ${esc(stamp(x))}</p>
${hSection('Quick stats', `<div class="quick">${quick}</div>`)}
${hSection('Skills', skills)}
<div class="cols">${hSection('Character', hTable(present(o.character)))}${hSection('Defensive', hTable(present(o.defensive)))}${hSection('Recovery', hTable(present(o.recovery)))}</div>
${hSection('Gear', gear)}
<div class="cols">${hSection('Passive tree', hTable(present([...o.tree.points, ...o.tree.keystones, ...o.tree.ascendancyNodes])))}${hSection('Quest rewards', hTable(present(o.config.questRewards)))}</div>
${hSection('Config', `<p class="sub">${esc(o.config.statement)}</p>${hTable(present(o.config.settings))}`)}
${hSection(`Not in the code (${missing.length})`, `<details><summary>Show what a code does not carry, and why</summary><ul>${missing.map((m) => `<li>${esc(m.label)}: ${esc(m.reason)}</li>`).join('')}</ul></details>`)}
<section><p class="t">Sources: <span class="b b-observed">observed</span> read from the code or poe.ninja · <span class="b b-calculated">PoB calc</span> Path of Building’s engine · <span class="b b-estimate">≈ est.</span> estimated here · <span class="b b-derived">derived</span> arithmetic on observed values.</p>
${x.shareLink ? `<p>Open it: <a href="${esc(x.shareLink)}">${esc(x.shareLink.length > 90 ? x.shareLink.slice(0, 90) + '…' : x.shareLink)}</a></p>` : ''}
${code ? `<details class="noprint"><summary>Path of Building code</summary><textarea readonly>${esc(code)}</textarea></details>` : ''}</section>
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
