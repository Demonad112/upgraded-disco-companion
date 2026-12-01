'use client'

/**
 * Six checks over parts of the payload no other panel reads.
 *
 * Ordered by how unambiguous each is. An empty socket, a Soul Core over its
 * limit and a sub-maximum gem quality are improvements regardless of build direction. Idle spirit and spare
 * attributes are reported as facts without a verdict, because whether they are
 * worth spending depends on where the build is heading.
 */

import { useMemo } from 'react'
import {
  MAX_GEM_QUALITY,
  auditCharacter,
  type CharModel,
  type GemLevelAudit,
  type ItemAnalysis,
  type RequirementShortfall,
} from '@poe2/core'
import type { ModTiersState } from '@/lib/useModTiers'
import { Empty, Panel, fmt } from './ui'

const EMPTY_GEM_LEVELS: GemLevelAudit = { rows: [], notChecked: [] }

export function AuditPanel({
  model,
  pobStats,
  state,
  bare = false,
  requirements = [],
  gemLevels = EMPTY_GEM_LEVELS,
}: {
  model: CharModel
  pobStats: Record<string, number> | null
  /** Items whose base needs more than the code gives (`Analysis.itemRequirements`). */
  requirements?: RequirementShortfall[]
  /** Corrupted, over-level and behind-level gems (`Analysis.gemLevels`). */
  gemLevels?: GemLevelAudit
  state: ModTiersState
  bare?: boolean
}) {
  const report = useMemo(
    () => auditCharacter(model, state.status === 'ready' ? state.tiers : null, pobStats),
    [model, pobStats, state],
  )

  const nothingFound =
    !report.jewels.length &&
    !report.emptySockets.length &&
    !report.soulCoreLimits.length &&
    !report.soulCoreChanges.length &&
    !report.gemQuality.length &&
    !report.attributes.length &&
    !requirements.length &&
    !gemLevels.rows.length &&
    !gemLevels.notChecked.length &&
    !report.spirit

  if (nothingFound) {
    return (
      <Panel title="Detail checks" bare={bare}>
        <Empty>Nothing to report — no jewels, sockets, or gem data in this payload.</Empty>
      </Panel>
    )
  }

  return (
    <Panel
      title="Detail checks"
      subtitle="Parts of the payload the panels above don't read. Nothing here is estimated."
      bare={bare}
    >
      <div className="grid gap-4">
        {report.emptySockets.length ? (
          <section>
            <h3 className="mb-1.5 text-[length:var(--fs-11)] font-medium tracking-wide text-warn uppercase">
              Empty rune sockets — free stats not taken
            </h3>
            <ul className="space-y-1">
              {report.emptySockets.map((s) => (
                <li key={s.slotId} className="bg-warn/10 px-3 py-2 text-[length:var(--fs-11)] text-ink">
                  <span className="font-medium">{s.itemName}</span>
                  <span className="ml-2 text-ink-mute">
                    {s.slotLabel} · {s.empty} of {s.sockets} socket{s.sockets === 1 ? '' : 's'} empty
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {report.soulCoreLimits.length ? (
          <section>
            <h3 className="mb-1.5 text-[length:var(--fs-11)] font-medium tracking-wide text-warn uppercase">
              Soul Cores over their limit — extra copies grant nothing
            </h3>
            <ul className="space-y-1">
              {report.soulCoreLimits.map((c) => (
                <li key={c.name} className="bg-warn/10 px-3 py-2 text-[length:var(--fs-11)] text-ink">
                  <span className="font-medium">{c.name}</span>
                  <span className="ml-2 text-ink-mute">
                    {c.socketed} socketed ({c.slotLabels.join(', ')}) · limit {c.limit} · {c.excess} wasted
                    {c.limitSource === 'patch-0.5.5' ? ' · limit per 0.5.5 patch notes' : ''}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {report.soulCoreChanges.length ? (
          <section>
            <h3 className="mb-1.5 text-[length:var(--fs-11)] font-medium tracking-wide text-ink-dim uppercase">
              Soul Cores whose value changed in 0.5.5
            </h3>
            <ul className="space-y-1">
              {report.soulCoreChanges.map((c) => (
                <li key={c.name} className="bg-surface-sunken px-3 py-2 text-[length:var(--fs-11)] text-ink">
                  <span className="font-medium">{c.name}</span>
                  <span className="ml-2 text-ink-mute">{c.slotLabels.join(', ')}</span>
                  <ul className="mt-1 space-y-0.5 text-ink-dim">
                    {c.changes.map((ch) => (
                      <li key={ch.now}>
                        {ch.where}: {ch.now} <span className="text-ink-mute">(was {ch.before})</span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {report.gemQuality.length ? (
          <section>
            <h3 className="mb-1.5 text-[length:var(--fs-11)] font-medium tracking-wide text-ink-dim uppercase">
              Gems below {MAX_GEM_QUALITY}% quality ({report.gemQuality.length})
            </h3>
            <ul className="space-y-1">
              {report.gemQuality.map((g, i) => (
                <li
                  key={`${g.skill}-${g.gem}-${i}`}
                  className="flex flex-wrap items-baseline gap-x-2 bg-surface-sunken px-3 py-1.5 text-[length:var(--fs-11)]"
                >
                  <span className="font-medium text-ink">{g.gem}</span>
                  <span className="text-ink-mute">in {g.skill}</span>
                  <span className="tabular ml-auto text-ink-dim">
                    level {g.level} · {g.quality}%
                  </span>
                  {g.bestElsewhere !== null ? (
                    <span className="w-full text-[length:var(--fs-11)] text-warn">
                      Another copy of this gem is at {g.bestElsewhere}%, so this one can be too.
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {report.jewels.length ? (
          <section>
            <h3 className="mb-1.5 text-[length:var(--fs-11)] font-medium tracking-wide text-ink-dim uppercase">
              Socketed jewels ({report.jewels.length})
            </h3>
            <ul className="space-y-1.5">
              {report.jewels.map((jewel) => (
                <JewelCard key={jewel.slotId} jewel={jewel} />
              ))}
            </ul>
          </section>
        ) : null}

        {requirements.length ? (
          <section data-audit="item-requirements">
            <h3 className="mb-1.5 text-[length:var(--fs-11)] font-medium tracking-wide text-warn uppercase">
              Items you cannot equip
            </h3>
            <ul className="space-y-1">
              {requirements.map((r) => (
                <li key={`${r.slotId}-${r.kind}`} className="bg-warn/10 px-3 py-2 text-[length:var(--fs-11)] text-ink">
                  <span className="font-medium">{r.itemName}</span> needs{' '}
                  <span className="tabular">{r.kind === 'level' ? `level ${fmt(r.needs)}` : `${fmt(r.needs)} ${r.kind[0]!.toUpperCase()}${r.kind.slice(1)}`}</span>
                  , {r.kind === 'level' ? 'you are level' : 'you have'} <span className="tabular">{fmt(r.have)}</span>.
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {gemLevels.rows.length || gemLevels.notChecked.length ? (
          <section data-audit="gem-levels">
            <h3 className="mb-1.5 text-[length:var(--fs-11)] font-medium tracking-wide text-ink-dim uppercase">Gem levels</h3>
            <ul className="space-y-1">
              {gemLevels.rows.map((g) => (
                <li key={g.name} className="bg-surface-sunken px-3 py-1.5 text-[length:var(--fs-11)] text-ink">
                  <span className="font-medium">{g.name}</span> runs at level <span className="tabular">{fmt(g.effectiveLevel)}</span>
                  {g.corruptLevel !== 0 ? (
                    <span className="text-ink-dim">
                      {' '}
                      (shown {fmt(g.level)}, corruption {g.corruptLevel > 0 ? '+' : ''}
                      {g.corruptLevel})
                    </span>
                  ) : null}
                  {g.aboveCharacter ? <span className="text-warn"> · above your character level</span> : null}
                  {g.levelsBehind ? (
                    <span className="text-warn" data-gem-behind={g.levelsBehind}>
                      {' '}
                      · {g.levelsBehind} {g.levelsBehind === 1 ? 'level' : 'levels'} behind your level
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
            {gemLevels.notChecked.length ? (
              <p className="mt-1.5 text-[length:var(--fs-11)] text-ink-dim" data-gem-not-checked>
                Levels behind not checked (no per-level data): {gemLevels.notChecked.join(', ')}.
              </p>
            ) : null}
          </section>
        ) : null}

        {report.attributes.length ? (
          <section>
            <h3 className="mb-1.5 text-[length:var(--fs-11)] font-medium tracking-wide text-ink-dim uppercase">
              Attribute headroom
            </h3>
            <ul className="space-y-1">
              {report.attributes.map((a) => (
                <li
                  key={a.attribute}
                  className={`flex flex-wrap items-baseline gap-x-2 px-3 py-1.5 text-[length:var(--fs-11)] ${
                    a.tight ? 'bg-warn/10 ring-1 ring-warn/30' : 'bg-surface-sunken'
                  }`}
                >
                  <span className="font-medium text-ink capitalize">{a.attribute}</span>
                  <span className="tabular text-ink-dim">
                    {fmt(a.have)} against {fmt(a.required)} required
                  </span>
                  <span className={`tabular ml-auto font-semibold ${a.tight ? 'text-warn' : 'text-ink-dim'}`}>
                    {a.headroom >= 0 ? '+' : ''}
                    {fmt(a.headroom)} spare
                  </span>
                  {a.tight ? (
                    <span className="w-full text-[length:var(--fs-11)] text-warn">
                      Losing one source of {a.attribute} would leave something unequippable.
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {report.spirit ? (
          <section>
            <h3 className="mb-1.5 text-[length:var(--fs-11)] font-medium tracking-wide text-ink-dim uppercase">Spirit</h3>
            <div className="bg-surface-sunken px-3 py-2">
              <div className="flex items-baseline justify-between text-[length:var(--fs-11)]">
                <span className="text-ink">
                  <span className="tabular font-semibold">{fmt(report.spirit.reserved)}</span> reserved of{' '}
                  <span className="tabular">{fmt(report.spirit.total)}</span>
                </span>
                <span className="tabular text-ink-dim">{report.spirit.unreservedPercent}% idle</span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden bg-surface">
                <div
                  className="h-full bg-accent/70"
                  style={{ width: `${100 - report.spirit.unreservedPercent}%` }}
                />
              </div>
              <p className="mt-1.5 text-[length:var(--fs-11)] leading-relaxed text-ink-mute">
                {fmt(report.spirit.unreserved)} spirit is unused. It&apos;s only worth spending if a buff you want fits.
              </p>
            </div>
          </section>
        ) : null}

        {report.unavailable.length ? (
          <section className="bg-surface-sunken p-3">
            <h3 className="text-[length:var(--fs-11)] font-medium text-ink-dim">Could not be checked</h3>
            <ul className="mt-1 space-y-1">
              {report.unavailable.map((u) => (
                <li key={u} className="text-[length:var(--fs-11)] leading-relaxed text-ink-mute">
                  {u}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </Panel>
  )
}

function JewelCard({ jewel }: { jewel: ItemAnalysis }) {
  return (
    <li className="border border-line bg-surface px-3 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-xs font-medium text-ink">{jewel.name}</span>
        <span className="text-[length:var(--fs-11)] text-ink-mute">
          {jewel.baseType}
          {jewel.tierProfile ? ` · avg T${jewel.tierProfile.mean}` : ''}
        </span>
      </div>
      <ul className="mt-1 space-y-0.5">
        {jewel.mods.map((mod, i) => (
          <li key={`${mod.id ?? i}`} className="flex flex-wrap items-baseline gap-x-2 text-[length:var(--fs-11)]">
            <span
              className={`tabular w-11 shrink-0 font-semibold ${mod.tier === 1 ? 'text-good' : 'text-ink-dim'}`}
            >
              {mod.tier !== null ? `T${mod.tier}/${mod.tiers}` : '—'}
            </span>
            <span className="min-w-0 flex-1 text-ink-dim">{mod.text}</span>
          </li>
        ))}
      </ul>
    </li>
  )
}
