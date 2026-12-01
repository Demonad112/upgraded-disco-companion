'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { preconnect } from 'react-dom'
import dynamic from 'next/dynamic'
import {
  analyzeCharacter,
  buildNinjaFill,
  pobToCharModel,
  snapshotKey,
  type Analysis,
  type AnalysisSource,
  type CharModel,
} from '@poe2/core'
import { NinjaHandoffHelp } from '@/components/NinjaHandoffHelp'
import { ImportBar, fetchableSiteLink, fetchSiteCode, importProfile, sharedProfileUrl, type ImportResult } from '@/components/ImportBar'
import { Skeleton } from '@/components/Skeleton'
import type { OutlineInput } from '@/components/character/CharacterSheet'
import { pobLinkFromHash } from '@/lib/pobLink'
import { HANDOFF_EVENT, consumeStoredHandoff, handoffError, handoffToImport, isHandoffHash, keepHandoffExtras, type HandoffRead } from '@/lib/ninjaHandoff'
import { useCharacterHistory } from '@/lib/useCharacterHistory'
import { CODE_ACCOUNT, recentCharacters, recordRecent, topFixOf } from '@/lib/recentCharacters'
import { gradeText } from '@/lib/grade'
import { useLadder } from '@/lib/useLadder'
import { usePobEngine } from '@/lib/usePobEngine'
import { EMPTY_PROMPT, IMPORT_PROMPT, NINJA_IMPORT_BLOCKED, PROXY_BASE } from '@/lib/proxy'
import { PageHeader } from '@/components/layout/PageHeader'
import { analysisNeedsDisplay, useModTiers } from '@/lib/useModTiers'
import { useBaseCatalog } from '@/lib/useBaseCatalog'
import { useGemLevelRequirements } from '@/lib/useGemLevelRequirements'
import { useSupportCatalog } from '@/lib/useSupportCatalog'
import { usePassiveTree } from '@/lib/usePassiveTree'
import { useCharacterTab } from '@/lib/characterTab'
import { characterName } from '@/lib/characterName'
import { SHIPPED_DATA_VERSION } from '@/lib/constants'

// Everything below the import box only renders once a character is loaded, so it is its own chunk. Overview (build card,
// Top 3) is in it; every other tab is a chunk of its own, fetched when the tab opens. The chunk is requested when an
// import starts, in parallel with the proxy, not after the first analysis.
const loadResults = () => import('@/components/character/CharacterResults')
const CharacterResults = dynamic(() => loadResults().then((m) => m.CharacterResults), {
  ssr: false,
  loading: () => <Skeleton />,
})

/** How long Top 3 waits for the ladder sample once the tiers and the tree are in. It then lands as one more run. */
const LADDER_GRACE_MS = 600
/** An `?import=` link opened while poe.ninja blocks URL imports: the fetch cannot work, so say what to ask for. */
const SHARED_IMPORT_BLOCKED = 'This link asks poe.ninja for the character, and poe.ninja blocks those requests now. Ask the sender for a new link (Copy link now carries the build itself) or their PoB code, and paste it below.'

export default function Home() {
  // The proxy origin is known at build time, so the connection can be opened while the page is still parsing.
  preconnect(PROXY_BASE)
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  // A Path of Building code is converted into the parts of a character model it carries and runs through the same
  // analysis (NP1-6); whatever a code lacks shows as missing. `source` keeps it from being reconciled against itself.
  const [source, setSource] = useState<AnalysisSource>('poe.ninja')
  // Kept so the analysis can be re-derived as each optional input lands. Every
  // one only makes the result MORE specific, and re-running is cheap — it is
  // pure computation over already-parsed data.
  const [raw, setRaw] = useState<unknown>(null)
  const { tab, target, opened, select: selectTab } = useCharacterTab()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The profile URL of the current import, when it came from one.
  const [sourceUrl, setSourceUrl] = useState<string | null>(null)
  // The pasted code behind a named code import, kept for its recents row so it re-opens without pasting again.
  const [sourceCode, setSourceCode] = useState<string | null>(null)
  // The code behind the loaded character, named or not, for its `#pob=` share link.
  const [pobCode, setPobCode] = useState<string | null>(null)
  // The paste behind the sheet: its box and config toggle. Recents and `#pob=` links store both (absent: poe.ninja's baseline).
  const [outlineInput, setOutlineInput] = useState<OutlineInput | null>(null)
  // Whether "Load another character" is open while the import box is collapsed.
  const [boxOpen, setBoxOpen] = useState(false)
  // An import starting closes the box, so the skeleton sits where the panels will land (no shift when they do).
  const setImportBusy = useCallback((b: boolean) => {
    setBusy(b)
    if (b) {
      setBoxOpen(false)
      void loadResults()
    }
  }, [])

  // One fetch each, for the whole page. The gear panel and the findings list must agree about what is wasted and what
  // would fix it; the tree drawing and the keystone corrections must agree about what is allocated.
  //
  // What loads when: the affix ladders on import (Top 3 needs them); the passive tree once the build card has painted,
  // when the browser is idle (keystones can change the card's pool and the findings, and the history snapshot waits for
  // it); the support-gem catalogue with the tree, once the card has painted (the gear grade on the Overview needs the main skill's tags); the implicit/unique mod text when Gear, Damage or Advanced opens.
  const [treeWanted, setTreeWanted] = useState(false)
  const [tiersBase, setTiersBase] = useState(false)
  const displayTab = opened.has('gear') || opened.has('damage') || opened.has('advanced')
  const tiersState = useModTiers(raw !== null, tiersBase && displayTab, analysis?.identity.className === 'Martial Artist')
  const treeState = usePassiveTree(treeWanted)
  const wantsDisplay = useMemo(() => analysisNeedsDisplay(analysis, tiersState), [analysis, tiersState])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-way latch for the hook
    if (wantsDisplay) setTiersBase(true)
  }, [wantsDisplay])
  // Needs the character's league and ascendancy, so it starts once the first analysis has painted. Failure is silent:
  // the assessment already knows how to leave damage unscored and say why.
  const { ladder, settled: ladderSettled } = useLadder(analysis?.identity.league ?? null, analysis?.identity.className ?? null)

  const treeSettled = treeState.status === 'ready' || treeState.status === 'error'
  const tiersSettled = tiersState.status === 'ready' || tiersState.status === 'error'
  const [grace, setGrace] = useState(false)
  const tiersIn = raw !== null && tiersSettled
  // Starts once the card has painted and the browser is idle; the Overview grades Gear from it.
  const catalogState = useSupportCatalog(treeWanted && tiersIn)
  useEffect(() => {
    if (!tiersIn || ladderSettled) return
    const t = window.setTimeout(() => setGrace(true), LADDER_GRACE_MS)
    return () => window.clearTimeout(t)
  }, [tiersIn, ladderSettled])
  // Which pass the inputs allow: the card pass (raw data alone); the fixes pass once the tiers are in (and the ladder,
  // if it answered in time), which writes Top 3; the full pass once the tree is in too. The tree changes Top 3 only for
  // keystone builds, so it is not worth holding Top 3 for (PX9 measurement, docs/HISTORY.md: identical rows with and without it on both
  // reference characters).
  // PoB's engine on a pasted code: every skill group's damage, which the code stores for its main group only. It
  // answers in ~10 s; whichever pass runs after that includes it, and its arrival re-runs the current pass.
  const engine = usePobEngine(source === 'pob-export' ? pobCode : (outlineInput?.code ?? null))
  const want: 'card' | 'fixes' | 'full' = tiersIn && (ladderSettled || grace) ? (treeSettled ? 'full' : 'fixes') : 'card'

  // One options object for the main analysis and the what-if re-runs. Keyed on the tiers as first loaded, so the
  // display text arriving later does not re-run the analysis.
  const baseTiers = tiersState.status === 'ready' ? tiersState.base : null
  const tree = treeState.status === 'ready' ? treeState.tree : null
  // The skills catalogue lets the full pass flag dead stats (CF1-2). It loads with Damage, so the finding joins then.
  const catalog = catalogState.status === 'ready' ? catalogState.catalog : null
  // Item bases for the requirement check on a pasted code (PB-15).
  const bases = useBaseCatalog(treeWanted && tiersIn && source === 'pob-export')
  // Per-level gem requirements for "N levels behind" on a pasted code (PB-16).
  const gemLevelRequirements = useGemLevelRequirements(treeWanted && tiersIn && source === 'pob-export')
  const analysisOptions = useMemo(
    () => ({
      ...(baseTiers ? { tiers: baseTiers } : {}),
      ...(tree ? { tree } : {}),
      ...(catalog ? { catalog } : {}),
      ...(bases ? { bases } : {}),
      ...(gemLevelRequirements ? { gemLevelRequirements } : {}),
      ladder,
      source,
      engine,
      dataVersion: SHIPPED_DATA_VERSION,
    }),
    [baseTiers, tree, catalog, bases, gemLevelRequirements, ladder, source, engine],
  )
  // The card pass's options: one object per source, so inputs arriving before the fixes pass do not re-run it.
  const cardOptions = useMemo(() => ({ source, engine, dataVersion: SHIPPED_DATA_VERSION }), [source, engine])

  // Three passes per import: card, fixes, full (above). Each runs once; the ladder landing after the grace window is
  // the only reason for another. A result from a run that has since been superseded is dropped.
  const passOptions = useMemo(
    () => (want === 'card' ? cardOptions : want === 'fixes' ? { ...(baseTiers ? { tiers: baseTiers } : {}), ladder, source, engine, dataVersion: SHIPPED_DATA_VERSION } : analysisOptions),
    [want, cardOptions, baseTiers, ladder, source, engine, analysisOptions],
  )
  const runId = useRef(0)
  const [stage, setStage] = useState<'card' | 'fixes' | 'full'>('card')
  useEffect(() => {
    const id = ++runId.current
    if (!raw) return
    const pass = want
    void analyzeCharacter(raw, passOptions)
      .then((next) => {
        if (id !== runId.current) return
        setAnalysis(next)
        setStage(pass)
      })
      .catch((err: Error) => {
        if (id !== runId.current) return
        setError(`Could not analyse that data: ${err.message}`)
        setAnalysis(null)
      })
      .finally(() => {
        if (id === runId.current) setBusy(false)
      })
  }, [raw, want, passOptions])

  // The tree is asked for once the card is on screen, when the browser is idle. A first analysis alone is not enough:
  // the results chunk can still be loading, so wait for it, then two frames (the card's paint), then idle time.
  const cardReady = analysis !== null
  useEffect(() => {
    if (!cardReady) return
    let cancel = () => {}
    let live = true
    void loadResults().then(() => {
      if (!live) return
      let f = requestAnimationFrame(() => {
        f = requestAnimationFrame(() => {
          const ric = typeof window.requestIdleCallback === 'function'
          const h = ric ? window.requestIdleCallback(() => setTreeWanted(true), { timeout: 1000 }) : window.setTimeout(() => setTreeWanted(true), 200)
          cancel = () => (ric ? window.cancelIdleCallback(h) : window.clearTimeout(h))
        })
      })
      cancel = () => cancelAnimationFrame(f)
    })
    return () => {
      live = false
      cancel()
    }
  }, [cardReady])

  // Only recorded from the full pass. A snapshot taken before then carries an uncorrected pool, and would be followed
  // by a corrected one — two rows for one import, showing a change nobody made.
  const settled = stage === 'full' ? analysis : null
  const history = useCharacterHistory(settled)

  // A recent-characters row carries no figures the tree could correct, but it
  // is recorded in the same commit as the snapshot anyway: recorded earlier, a
  // visitor who left in that gap got a recents chip (and a Compare candidate)
  // with no snapshot behind it, and no "Last character" card on the home page.
  useEffect(() => {
    if ((!sourceUrl && !sourceCode) || !settled) return
    const { identity } = settled
    if (!identity.account || !identity.name) return
    recordRecent({
      url: sourceUrl ?? '',
      ...(sourceCode ? { code: sourceCode } : {}),
      ...(sourceUrl && outlineInput?.code ? { ninjaCode: outlineInput.code } : {}),
      ...(sourceCode && outlineInput?.box === 'pob' ? { box: outlineInput.box, config: outlineInput.config } : {}),
      key: snapshotKey(identity),
      name: identity.name,
      className: identity.className ?? null,
      level: identity.level ?? null,
      grade: gradeText(settled)?.letter ?? null,
      topFix: topFixOf(settled.recommendations.recommendations),
      at: new Date().toISOString(),
    })
  }, [sourceUrl, sourceCode, settled, outlineInput])

  const handleResult = useCallback(async (r: ImportResult) => {
    if (!r.ok) {
      // The bar shows the error next to the URL that failed; repeating it here showed it twice.
      setError(null)
      setBoxOpen(true)
      return
    }
    setError(null)
    setImportBusy(true)
    // A named code is saved like an imported character (CP-3); unnamed, it stays out of history and recents. A '/'
    // would split its history key.
    const named = r.kind === 'pob' && r.name ? r.name.replaceAll('/', ' ').trim() || null : null
    try {
      // A code decodes here (it throws only when it will not decode); everything after is the same for both sources.
      const decoded = r.kind === 'pob' ? await pobToCharModel(r.code) : r.data
      // The class keys it too, so two builds given the same name keep separate history and recents rows.
      const cls = (decoded as { class?: string }).class
      const next = named ? { ...(decoded as object), name: named, account: cls ? `${CODE_ACCOUNT}:${cls}` : CODE_ACCOUNT } : decoded
      // Set with the cleared analysis, after the await: set before it, the recents effect saw the new source with the
      // previous character still settled and saved this code onto that character's row.
      setSourceUrl(r.kind === 'ninja' ? (r.url ?? null) : null)
      setSourceCode(named && r.kind === 'pob' ? r.code : null)
      setPobCode(r.kind === 'pob' ? r.code : null)
      // A poe.ninja hand-off carries its own code: the Sheet reads that, and fills the rows the code lacks from the model.
      const ninjaCode = r.kind === 'ninja' ? (decoded as { pathOfBuildingExport?: unknown }).pathOfBuildingExport : null
      setOutlineInput(
        r.kind === 'pob'
          ? { code: r.code, box: r.box ?? 'ninja', config: r.config ?? 'ninja', name: named, ...(r.ninja ? { ninja: r.ninja } : {}) }
          : typeof ninjaCode === 'string' && ninjaCode
            ? { code: ninjaCode, box: 'ninja', config: 'ninja', name: null, ninja: buildNinjaFill(decoded as CharModel) }
            : null,
      )
      setAnalysis(null)
      setStage('card')
      setGrace(false)
      setSource(r.kind === 'pob' ? 'pob-export' : 'poe.ninja')
      // The effects above own analysis from here: the card pass now, the full pass once its inputs are in.
      setRaw(next)
    } catch (err) {
      setError(`Could not analyse that data: ${(err as Error).message}`)
      setAnalysis(null)
      setBusy(false)
    }
  }, [setImportBusy])

  // A character handed over from a poe.ninja profile by the userscript (lib/ninjaHandoff.ts).
  const applyHandoff = useCallback(
    (read: HandoffRead | null) => {
      if (!read) return
      if (!read.ok) {
        setError(handoffError(read.reason))
        return
      }
      void loadResults()
      try {
        keepHandoffExtras(window.localStorage, read.handoff)
      } catch {
        // Blocked storage: the extras are only kept for later; the import goes ahead.
      }
      void handleResult(handoffToImport(read.handoff))
    },
    [handleResult],
  )

  // The userscript writes the handoff into localStorage and dispatches this event, also into a tab that is already open.
  useEffect(() => {
    const onHandoff = () => {
      let storage: Storage | null = null
      try {
        storage = window.localStorage
      } catch {
        // Blocked storage: nothing was handed over.
      }
      applyHandoff(consumeStoredHandoff(storage))
    }
    window.addEventListener(HANDOFF_EVENT, onHandoff)
    return () => window.removeEventListener(HANDOFF_EVENT, onHandoff)
  }, [applyHandoff])

  // `?import=<poe.ninja URL>` — from the home page's "Re-import" link, a
  // reload, or a shared link. Read here, once per visit to the page.
  useEffect(() => {
    // `#handoff`: the userscript left a handoff in storage. Cleared once read, like `#pob=`. With nothing stored yet it
    // waits for the userscript's event (the effect above).
    if (isHandoffHash(window.location.hash)) {
      let cancelled = false
      void loadResults()
      try {
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
      } catch {
        // Cosmetic only.
      }
      const read: Promise<HandoffRead | null> = Promise.resolve().then(() => {
        // Checked before reading: the entry is removed when read, so a cancelled run must leave it for the next.
        if (cancelled) return null
        try {
          return consumeStoredHandoff(window.localStorage)
        } catch {
          return null
        }
      })
      void read.then((r) => {
        if (!cancelled) applyHandoff(r)
      })
      return () => {
        cancelled = true
      }
    }
    // `#pob=<code>`: a shared link (lib/pobLink.ts). Cleared once read, so the hash names the open tab again.
    const linked = pobLinkFromHash(window.location.hash)
    if (linked) {
      let cancelled = false
      void loadResults()
      try {
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
      } catch {
        // Cosmetic only.
      }
      void Promise.resolve().then(() => {
        if (!cancelled) void handleResult({ ok: true, kind: 'pob', code: linked.code, box: linked.box, config: linked.config, ...(linked.ninja ? { ninja: linked.ninja } : {}) })
      })
      return () => {
        cancelled = true
      }
    }
    // `?recent=<key>`: a saved, named PoB code from the home page or the companion (CP-3).
    const recentKey = new URLSearchParams(window.location.search).get('recent')
    const saved = recentKey ? recentCharacters.get().find((r) => r.key === recentKey && r.code) : undefined
    if (saved?.code) {
      const code = saved.code
      let cancelled = false
      void loadResults()
      // After this effect, like the `?import=` fetch below: handleResult sets state.
      void Promise.resolve().then(() => {
        if (!cancelled) void handleResult({ ok: true, kind: 'pob', code, name: saved.name, box: saved.box, config: saved.config })
      })
      return () => {
        cancelled = true
      }
    }
    // `?url=` / `?text=` come from the PWA share target (Android, Samsung); iOS has none.
    const target = new URLSearchParams(window.location.search).get('import') ?? sharedProfileUrl(window.location.search)
    if (!target) return
    let cancelled = false
    // The effect starts a fetch; the page has to show it is busy for its length.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBusy(true)
    void loadResults()
    // A shared build-site link (pobb.in, Maxroll…) resolves to its code; anything else is a poe.ninja profile URL.
    const siteLink = fetchableSiteLink(target)
    // This device imported it before: open the code that hand-off carried instead of the fetch poe.ninja blocks.
    const known = siteLink ? undefined : recentCharacters.get().find((x) => x.url === target && x.ninjaCode)?.ninjaCode
    const run: Promise<ImportResult> = known
      ? Promise.resolve({ ok: true, kind: 'pob', code: known, box: 'ninja' })
      : siteLink
      ? fetchSiteCode(siteLink).then(
          (c): ImportResult => (c.ok ? { ok: true, kind: 'pob', code: c.code, box: 'ninja' } : { ok: false, error: c.error, canPaste: true }),
        )
      : importProfile(target)
    void run.then((r) => {
      if (cancelled) return
      setBusy(false)
      void handleResult(r)
      // Opened from a link, there is no bar to show the error beside: say why instead of an empty box.
      if (!r.ok) setError(siteLink ? r.error : NINJA_IMPORT_BLOCKED ? SHARED_IMPORT_BLOCKED : r.error)
    })
    return () => {
      cancelled = true
    }
  }, [handleResult, applyHandoff])

  const a = analysis
  const collapsed = Boolean(a || busy)

  return (
    <>
      {/* Once a character is loaded the title folds into the import bar below, so the build card is the first thing on the
          phone screen. The h1 stays for headings and screen readers. */}
      {collapsed ? (
        <h1 className="sr-only">Character Analysis</h1>
      ) : (
        <PageHeader
          tool="character"
          eyebrow="Character import"
          title="Character"
          accent="Analysis"
          source={NINJA_IMPORT_BLOCKED ? 'PoB code' : 'poe.ninja'}
          description={IMPORT_PROMPT}
        />
      )}

      {/* Once an import starts the box steps aside, so the verdict sits near the top. One element either way: the bar
          stays mounted and keeps a failed URL and its error. Open and summary-less until then. */}
      <details
        data-surface={collapsed ? 'data' : undefined}
        className={collapsed ? 'card ct-import group' : 'group'}
        open={collapsed ? boxOpen : true}
        onToggle={(e) => {
          if (collapsed) setBoxOpen(e.currentTarget.open)
        }}
      >
        <summary
          className={`${collapsed ? 'flex' : 'hidden'} min-h-[var(--tap-min)] cursor-pointer list-none items-center gap-3 text-sm text-ink-dim [&::-webkit-details-marker]:hidden`}
        >
          <svg
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
            className="size-3.5 text-accent transition-transform group-open:rotate-90"
          >
            <path d="M7.5 5l5 5-5 5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="shrink-0">Load another character</span>
          {a ? (
            <span className="tabular ml-auto min-w-0 truncate font-mono text-[length:var(--fs-11)] text-ink-mute">
              {[characterName(a), a.identity.level != null ? `Lv ${a.identity.level}` : null].filter(Boolean).join(' · ')}
            </span>
          ) : null}
        </summary>
        <div className={collapsed ? 'dbody border-t border-line' : undefined}>
          <ImportBar onResult={handleResult} busy={busy} setBusy={setImportBusy} />
          <NinjaHandoffHelp />
        </div>
      </details>

      {error ? (
        <p role="alert" className="mt-4 border border-danger/40 px-4 py-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      <div className="mt-2">
        {busy ? <Skeleton /> : null}

        {!busy && !a ? (
          <div className="border border-dashed border-line-strong bg-surface-raised/40 px-6 py-16 text-center">
            <p className="text-sm text-ink-dim">{EMPTY_PROMPT}</p>
            <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-ink-mute">
              Survival is judged by the smallest hit that kills you, because average health figures often overstate safety by 3× or more.
            </p>
          </div>
        ) : null}

        {!busy && a ? (
          <CharacterResults
            analysis={a}
            sourceUrl={sourceUrl}
            pobCode={pobCode}
            outlineInput={outlineInput}
            history={history}
            tiersState={tiersState}
            treeState={treeState}
            catalogState={catalogState}
            analysisOptions={analysisOptions}
            fixesReady={stage !== 'card'}
            tab={tab}
            target={target}
            onTab={selectTab}
          />
        ) : null}
      </div>

      <footer className="mt-12 border-t border-line pt-5 text-[length:var(--fs-11)] leading-relaxed text-ink-mute">
        Character data from your Path of Building code (poe.ninja&apos;s character page exports one; its URL import is paused). Path of Exile 2 is a trademark of Grinding Gear Games; this is an unofficial
        fan-made tool.
      </footer>
    </>
  )
}
