'use client'

/**
 * The character sheet (Batch 1): the code decoded into the sections of poe.ninja's old character page. Every figure is
 * a field with its provenance, or "missing" with the reason, so no category is ever blank. The plain view lists the
 * sections; Pro detail adds roll ranges, tiers and every PlayerStat the code carries.
 */

import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import {
  buildCharacterOutline,
  analyzeItem,
  analyzeItemByIds,
  readPobSnapshotFromCode,
  type Analysis,
  type CharacterOutline,
  type ItemAnalysis,
  type OutlineConfigMode,
  type OutlineBox,
  type OutlineField,
  type OutlineItem,
  type OutlineNinjaFill,
  type PobSnapshot,
  type PassiveTree,
  type StatBreakdown,
} from '@poe2/core'
import { ProvenanceBadge } from '@/components/shared/ProvenanceBadge'
import { ProToggle } from '@/components/shared/ProToggle'
import { Button } from '@/components/shared/controls'
import { usePrefs } from '@/hooks/usePrefs'
import type { ModTiersState } from '@/lib/useModTiers'
import type { PassiveTreeState } from '@/lib/usePassiveTree'
import { characterShareLink } from '@/lib/pobLink'
import { SHIPPED_DATA_VERSION } from '@/lib/constants'
import { downloadText, fmt, freshness, gemsOf, outlineToHtml, outlineToMarkdown, sheetFileName, sourceOf, valueText, type SheetExtras } from '@/lib/sheetExport'
import { diffOutlines } from '@/lib/outlineDiff'
import { useUtilityTiers } from '@/lib/useUtilityTiers'
import pobCalcLock from '../../../pob-calc.lock.json'

/** What the sheet needs to know about the paste behind the character. */
export interface OutlineInput {
  code: string
  box: OutlineBox
  config: OutlineConfigMode
  name: string | null
  /** poe.ninja's values for rows the code cannot carry, from a hand-off's model (`buildNinjaFill`). */
  ninja?: OutlineNinjaFill
}

/** The Sheet's search text and each stat's breakdown, shared with every field without threading props. */
const SheetCtx = createContext<{ query: string; why: Map<string, StatBreakdown> }>({ query: '', why: new Map() })

/** Outline keys whose figure has a per-source breakdown (`analysis.breakdowns`, read from the code's lines or poe.ninja). */
const WHY_KEYS: Record<string, string> = {
  life: 'life', energyShield: 'energyShield', mana: 'mana', spirit: 'spirit', armour: 'armour', evasion: 'evasionRating',
  fireResist: 'fireResistance', coldResist: 'coldResistance', lightningResist: 'lightningResistance', chaosResist: 'chaosResistance',
}

function Why({ b }: { b: StatBreakdown }) {
  const parts = b.contributions.filter((c) => c.value !== 0).map((c) => `${c.source.itemName ?? (c.source.label || c.source.kind)} ${c.value > 0 ? '+' : ''}${fmt(c.value)}${c.modKind === 'increased' ? '% inc' : ''}`)
  return (
    <details className="w-full text-xs text-ink-mute" data-testid="sheet-why">
      <summary className="cursor-pointer">Why this number</summary>
      <p className="mt-1">
        base {fmt(b.base)} · {fmt(b.inc)}% increased{b.more !== 1 ? ` · ×${fmt(b.more)} more` : ''} → {fmt(b.total)}
        {b.cap !== null ? ` (cap ${fmt(b.cap)})` : ''}
      </p>
      <ul className="mt-1 text-ink-dim">
        {parts.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
    </details>
  )
}

const matches = (q: string, ...texts: string[]) => !q || texts.some((t) => t.toLowerCase().includes(q))

function Field({ f, label }: { f: OutlineField<unknown>; label?: string }) {
  const { query, why } = useContext(SheetCtx)
  const missing = f.provenance === 'missing'
  if (!matches(query, label ?? f.label, valueText(f))) return null
  const b = missing ? undefined : why.get(f.key)
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-line/60 py-1.5 text-sm last:border-b-0">
      <dt className="text-ink-dim">{label ?? f.label}</dt>
      <dd
        data-outline-field={f.key}
        data-provenance={f.provenance}
        data-stat={f.provenance === 'pob-export' ? f.stat : undefined}
        className={`tabular flex min-w-0 flex-wrap items-center justify-end gap-2 ${missing ? 'text-ink-mute' : 'text-ink'}`}
      >
        <span className="min-w-0 break-words">{valueText(f)}</span>
        {missing ? null : <ProvenanceBadge provenance={f.provenance} />}
      </dd>
      {b ? <Why b={b} /> : null}
    </div>
  )
}

function Group({ id, title, note, children }: { id: string; title: string; note?: string; children: React.ReactNode }) {
  return (
    <details open id={id} aria-labelledby={`${id}-title`} className="card p-4 sm:p-5">
      <summary className="cursor-pointer list-none">
        <h3 id={`${id}-title`} className="inline text-sm font-semibold text-ink">
          {title}
        </h3>
      </summary>
      {note ? <p className="mt-1 text-xs leading-relaxed text-ink-dim">{note}</p> : null}
      <dl className="mt-2">{children}</dl>
    </details>
  )
}

function Fields({ fields }: { fields: OutlineField<unknown>[] }) {
  return (
    <>
      {fields.map((f) => (
        <Field key={f.key} f={f} />
      ))}
    </>
  )
}

function ItemCard({ item, pro }: { item: OutlineItem; pro: boolean }) {
  return (
    <li className="border-b border-line/60 py-2 last:border-b-0">
      <p className="text-sm text-ink">
        <span className="text-ink-dim">{item.slot}: </span>
        <span data-outline-field={item.name.key} data-provenance={item.name.provenance}>
          {valueText(item.name)}
        </span>
        {item.base.provenance !== 'missing' && item.base.value !== item.name.value ? (
          <span className="text-ink-mute"> · {valueText(item.base)}</span>
        ) : null}
        {item.corrupted ? <span className="text-danger"> · corrupted</span> : null}
      </p>
      <ul className="mt-1 space-y-0.5 pl-3 text-xs">
        {item.lines.map((l) => (
          <li key={l.text.key} className="text-ink-dim">
            <span data-outline-field={l.text.key} data-provenance={l.text.provenance}>
              {valueText(l.text)}
            </span>
            {pro ? (
              <>
                {' '}
                <span data-outline-field={l.range.key} data-provenance={l.range.provenance} className="text-ink-mute">
                  [{valueText(l.range)}]
                </span>{' '}
                <span data-outline-field={l.tier.key} data-provenance={l.tier.provenance} className="text-ink-mute">
                  [{l.tier.provenance === 'missing' ? valueText(l.tier) : `tier ${l.tier.value}`}]
                </span>
              </>
            ) : null}
          </li>
        ))}
      </ul>
    </li>
  )
}

export function CharacterSheet({
  input,
  analysis,
  tiersState,
  treeState,
}: {
  input: OutlineInput | null
  analysis: Analysis
  tiersState: ModTiersState
  treeState: PassiveTreeState
}) {
  const { proDetail } = usePrefs()
  const [snap, setSnap] = useState<PobSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const code = input?.code ?? null

  useEffect(() => {
    if (!code) return
    let live = true
    void readPobSnapshotFromCode(code).then(
      (s) => live && setSnap(s),
      (e: Error) => live && setError(e.message),
    )
    return () => {
      live = false
    }
  }, [code])

  const tree = treeState.status === 'ready' ? treeState.tree : null
  const items = useMemo<ItemAnalysis[] | null>(
    () =>
      tiersState.status === 'ready'
        ? analysis.items.filter((i) => i.active).map((i) => analyzeItem(i, tiersState.tiers, analysis.defense))
        : null,
    [tiersState, analysis],
  )
  // PB-14: where the hand-off names poe.ninja's mod ids, tier those items by id (the rest stays text-matched).
  const idItems = useMemo<ItemAnalysis[] | null>(() => {
    const ids = input?.ninja?.modIds
    if (!ids || tiersState.status !== 'ready') return null
    return analysis.items.filter((i) => i.active && ids[String(i.slotId)]).map((i) => analyzeItemByIds(i, ids[String(i.slotId)]!, tiersState.tiers, analysis.defense))
  }, [input, tiersState, analysis])
  const utility = useUtilityTiers(!!input)
  const outline = useMemo<CharacterOutline | null>(
    () => (snap && input ? buildCharacterOutline(snap, { box: input.box, config: input.config, tree, items, idItems, utility, ...(input.name ? { name: input.name } : {}), ...(input.ninja ? { ninja: input.ninja } : {}) }) : null),
    [snap, input, tree, items, idItems, utility],
  )

  const [query, setQuery] = useState('')
  const why = useMemo(() => {
    const m = new Map<string, StatBreakdown>()
    for (const [k, bk] of Object.entries(WHY_KEYS)) {
      const b = analysis.breakdowns.byKey.get(bk)
      if (b && b.contributions.length && !analysis.breakdowns.unreproduced?.has(bk)) m.set(k, b)
    }
    return m
  }, [analysis])
  const extras = (): SheetExtras => ({
    shareLink: input ? characterShareLink(window.location.href, { url: null, code: input.code, box: input.box, config: input.config, ninja: input.ninja }) : null,
    dataRevision: SHIPPED_DATA_VERSION?.dataRevision ?? null,
    pobPin: (pobCalcLock as { pinCommit?: string }).pinCommit ?? null,
    engine: analysis.engine?.pobVersion ?? null,
    generatedAt: new Date().toISOString(),
  })
  const [copied, setCopied] = useState<string | null>(null)

  if (!input) {
    return (
      <p className="text-sm text-ink-dim" data-testid="sheet-needs-code">
        The sheet reads a Path of Building code. Paste one in either code box to see it.
      </p>
    )
  }
  if (error) return <p role="alert" className="text-sm text-danger">Could not read that code: {error}</p>
  if (!outline) return <p className="text-sm text-ink-dim">Reading the code…</p>

  const o = outline
  const unique = new Map(o.missing.map((m) => [m.key, m]))
  const missing = [...unique.values()].filter((m) => proDetail || !/\.(range|tier)$/.test(m.key))
  const copyMd = async () => {
    try {
      await navigator.clipboard.writeText(outlineToMarkdown(o, extras()))
      setCopied('Markdown copied')
    } catch {
      setCopied('Could not copy — use Download')
    }
    window.setTimeout(() => setCopied(null), 2500)
  }
  return (
    <SheetCtx.Provider value={{ query: query.trim().toLowerCase(), why }}>
    <div className="grid-cards" data-testid="character-sheet" data-box={o.box} data-config={o.configMode}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-ink-dim">
          {sourceOf(o)}
        </p>
        <ProToggle />
      </div>
      <p className="font-mono text-[length:var(--fs-11)] uppercase tracking-wide text-ink-mute" data-testid="sheet-freshness">
        {freshness(extras())}
      </p>
      <div className="flex flex-wrap items-center gap-2" data-testid="sheet-export">
        <Button size="sm" onClick={() => downloadText(sheetFileName(o, 'html'), 'text/html', outlineToHtml(o, extras(), input.code))}>
          Download sheet
        </Button>
        <Button size="sm" onClick={() => downloadText(sheetFileName(o, 'md'), 'text/markdown', outlineToMarkdown(o, extras()))}>
          Markdown
        </Button>
        <Button size="sm" onClick={() => void copyMd()}>
          Copy Markdown
        </Button>
        <span role="status" className="text-[length:var(--fs-11)] text-ink-mute">
          {copied}
        </span>
      </div>
      <label className="flex items-center gap-2 text-xs text-ink-dim">
        <span className="font-mono uppercase tracking-wide">Find</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="life, fire, Storm Wave…"
          className="min-w-0 flex-1 border border-line bg-[var(--data-fill)] px-2 py-1 text-sm text-ink"
          data-testid="sheet-search"
        />
      </label>

      <Group id="sheet-identity" title="Character">
        <Fields fields={Object.values(o.identity)} />
      </Group>

      {o.notes.provenance !== 'missing' ? (
        <Group id="sheet-notes" title="Build notes" note="Written by the build's author, shown as plain text.">
          {/* A text node, never HTML: the notes are someone else's text (PB-15 row 11). */}
          <pre
            data-outline-field="notes"
            data-provenance={o.notes.provenance}
            className="max-h-72 overflow-auto whitespace-pre-wrap break-words py-1.5 font-sans text-sm text-ink"
          >
            {o.notes.value}
          </pre>
        </Group>
      ) : null}

      <Group id="sheet-config" title="What the numbers assume" note={o.config.statement}>
        {o.config.settings.length ? <Fields fields={o.config.settings} /> : null}
      </Group>

      {(['character', 'defensive', 'recovery'] as const).map((k) => (
        <Group key={k} id={`sheet-${k}`} title={`Stats: ${k}`}>
          <Fields fields={o[k]} />
        </Group>
      ))}

      <Group id="sheet-main-skill" title="Main skill">
        <Fields fields={[o.mainSkill.name, ...o.mainSkill.stats, o.mainSkill.damageMix]} />
      </Group>

      <Group id="sheet-skills" title="Skills" note="DPS shows only where Path of Building computed it.">
        {o.skills.map((g) => (
          <div key={g.index} className="border-b border-line/60 py-1.5 last:border-b-0">
            <Field f={g.dps} label={g.label} />
            <p className="pb-1 text-xs text-ink-mute">
              {gemsOf(g)}
            </p>
            {g.stats.length ? <Fields fields={g.stats} /> : null}
          </div>
        ))}
        {o.otherFullDps.length ? (
          <div className="py-1.5" data-testid="sheet-other-full-dps">
            <p className="text-xs text-ink-mute">Other Full DPS rows in the code (sub-skills no group names):</p>
            <Fields fields={o.otherFullDps} />
          </div>
        ) : null}
      </Group>

      {(
        [
          ['equipment', 'Equipment', o.equipment],
          ['utility', 'Flasks and charms', o.utility],
        ] as const
      ).map(([id, title, list]) =>
        list.length ? (
          <section key={id} id={`sheet-${id}`} aria-labelledby={`sheet-${id}-title`} className="card p-4 sm:p-5">
            <h3 id={`sheet-${id}-title`} className="text-sm font-semibold text-ink">
              {title}
            </h3>
            <ul className="mt-2">
              {list.map((it) => (
                <ItemCard key={it.slot} item={it} pro={proDetail} />
              ))}
            </ul>
          </section>
        ) : null,
      )}

      <Group id="sheet-tree" title="Passive tree" note="Shown, not analysed.">
        <Fields fields={[...o.tree.points, ...o.tree.keystones, ...o.tree.ascendancyNodes]} />
      </Group>
      <Group id="sheet-quests" title="Quest rewards">
        <Fields fields={o.config.questRewards} />
      </Group>
      <Group id="sheet-quest-gaps" title="Quest rewards not taken" note="Compared with Path of Building’s list of rewards the Config tab offers; quests that give passive points are not in it.">
        <Fields
          fields={o.config.questGaps.length ? o.config.questGaps : [{ key: 'questGaps', label: 'Not taken', value: 'none: the code takes every one', provenance: 'pob-export' }]}
        />
      </Group>

      <section id="sheet-missing" aria-labelledby="sheet-missing-title" className="card p-4 sm:p-5" data-testid="sheet-missing">
        <h3 id="sheet-missing-title" className="text-sm font-semibold text-ink">
          What&apos;s missing
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-ink-dim">A code does not carry these. None of them is guessed.</p>
        <ul className="mt-2 space-y-1 text-xs text-ink-dim">
          {missing.map((m) => (
            <li key={m.key}>
              <span className="text-ink">{m.label}:</span> {m.reason}
            </li>
          ))}
        </ul>
      </section>

      <Compare base={o} input={input} tree={tree} items={items} />

      {proDetail ? (
        <section id="sheet-raw" aria-labelledby="sheet-raw-title" className="card p-4 sm:p-5">
          <h3 id="sheet-raw-title" className="text-sm font-semibold text-ink">
            Every PlayerStat in the code
          </h3>
          <dl className="mt-2 grid gap-x-6 sm:grid-cols-2">
            {Object.entries(snap!.playerStats).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 border-b border-line/60 py-1 text-xs">
                <dt className="text-ink-dim">{k}</dt>
                <dd className="tabular text-ink">{fmt(v)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </div>
    </SheetCtx.Provider>
  )
}

/** Paste a second code: every number that changed, and each gear slot that differs (same box and config). */
function Compare({ base, input, tree, items }: { base: CharacterOutline; input: OutlineInput; tree: PassiveTree | null; items: ItemAnalysis[] | null }) {
  const [code, setCode] = useState('')
  const [other, setOther] = useState<CharacterOutline | null>(null)
  const [error, setError] = useState<string | null>(null)
  const run = async () => {
    setError(null)
    try {
      const snap = await readPobSnapshotFromCode(code.trim())
      setOther(buildCharacterOutline(snap, { box: input.box, config: input.config, tree, items }))
    } catch (e) {
      setOther(null)
      setError((e as Error).message)
    }
  }
  const diff = other ? diffOutlines(base, other) : null
  const cell = (n: number | null) => (n === null ? '—' : fmt(n))
  return (
    <details id="sheet-compare" className="card p-4 sm:p-5" data-testid="sheet-compare">
      <summary className="cursor-pointer list-none">
        <h3 className="inline text-sm font-semibold text-ink">Compare with another build</h3>
      </summary>
      <textarea
        value={code}
        onChange={(e) => setCode(e.target.value)}
        rows={3}
        className="mt-2 w-full border border-line bg-[var(--data-fill)] p-2 font-mono text-xs text-ink"
        aria-label="Second PoB code to compare"
        placeholder="Paste a second PoB code"
      />
      <Button size="sm" onClick={() => void run()} disabled={!code.trim()}>
        Compare
      </Button>
      {error ? <p role="alert" className="mt-2 text-sm text-danger">{error}</p> : null}
      {diff ? (
        <div className="mt-3 text-sm">
          {diff.stats.length === 0 && diff.gear.length === 0 ? <p className="text-ink-dim">No number or item differs.</p> : null}
          <table className="w-full">
            <tbody>
              {diff.stats.map((r) => (
                <tr key={`${r.section}:${r.label}`} className="border-b border-line/60">
                  <td className="py-1 text-ink-dim">{r.label}</td>
                  <td className="tabular text-right">{cell(r.a)}</td>
                  <td className="tabular text-right">{cell(r.b)}</td>
                  <td className={`tabular text-right ${r.delta === null ? 'text-ink-mute' : r.delta > 0 ? 'text-good' : 'text-danger'}`}>
                    {r.delta === null ? '' : `${r.delta > 0 ? '+' : ''}${fmt(r.delta)}${r.unit === '%' ? '%' : ''}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {diff.gear.length ? (
            <ul className="mt-2 space-y-0.5 text-xs text-ink-dim">
              {diff.gear.map((g) => (
                <li key={g.slot}>
                  <span className="text-ink">{g.slot}:</span> {g.a ?? '—'} → {g.b ?? '—'}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </details>
  )
}
