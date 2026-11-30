import { looksLikePobCode } from '@poe2/core'
import type { ImportResult } from '@/components/ImportBar'

/**
 * A character handed over from a poe.ninja profile page, without pasting and without the proxy (NI1 phase 2).
 *
 * The userscript (`tools/userscript/poe2-companion.user.js`) reads what the poe.ninja page loaded and passes the payload
 * through Tampermonkey's GM storage. The companion tab opens on `/character/#handoff`, the same userscript reads GM
 * storage there, writes `localStorage['poe2-ninja-handoff']` and dispatches `poe2-ninja-handoff`. The site sends
 * `Cross-Origin-Opener-Policy: same-origin`, which cuts the opener link, so cross-tab postMessage can't do it. (The
 * bookmarklet and its `#handoff=<data>` links were removed on 2026-11-30, owner: "Disregard the bookmarklet and keep
 * the script".)
 *
 * The payload is the PoB code plus poe.ninja's full character model. Each entry is used once, and only while fresh.
 * Userscript 1.2.0 adds optional `extras` (every other poe.ninja JSON the page loaded, the page's text, item
 * tooltips). They are checked on their own: bad extras are dropped and never fail the hand-off. The analysis does not
 * read them yet (owner, 2026-11-30: "carry only, wire later"); the last ones are kept under `HANDOFF_EXTRAS_KEY`.
 */
export const HANDOFF_VERSION = 1
export const HANDOFF_STORAGE_KEY = 'poe2-ninja-handoff'
export const HANDOFF_EVENT = 'poe2-ninja-handoff'
export const HANDOFF_HASH = 'handoff'
/** The last hand-off's extras, kept for the analysis to read later. Overwritten by each hand-off that carries them. */
export const HANDOFF_EXTRAS_KEY = 'poe2-ninja-extras'
/** An older handoff is ignored. Long enough for a slow phone tab to open, short enough that a stale entry never loads. */
export const HANDOFF_MAX_AGE_MS = 10 * 60 * 1000
/** Clock skew between the poe.ninja tab and this one is zero on one device; allow a little. */
const HANDOFF_FUTURE_SLACK_MS = 60 * 1000

export interface NinjaHandoff {
  v: typeof HANDOFF_VERSION
  /** The character's PoB code (poe.ninja's `pathOfBuildingExport`). */
  code: string
  /** poe.ninja's character model, as its API returned it. Absent when the sender had only the code. */
  charModel?: Record<string, unknown>
  /** The poe.ninja profile page it came from. */
  url?: string
  /** When it was sent, in ms since the epoch. */
  at: number
  /** What else the poe.ninja page loaded and showed (userscript 1.2.0+). */
  extras?: HandoffExtras
}

/** One poe.ninja /api/ response the page made, read again by the userscript. `json` only when `status` is `ok`. */
export interface HandoffResource {
  url: string
  status: 'ok' | 'refused' | 'not-json' | 'too-large' | 'dropped'
  bytes?: number
  json?: unknown
}

export interface HandoffPage {
  /** The page's visible text. */
  pageText: string
  /** One entry per heading: its title and its block's text. */
  sections: Array<{ title: string; text: string }>
  /** Each item's hover tooltip as the page rendered it. */
  tooltips: Array<{ label: string; text: string }>
}

export interface HandoffExtras {
  /** e.g. "poe2-companion 1.2.0". */
  capturedWith?: string
  resources: HandoffResource[]
  page?: HandoffPage
  /** What the userscript left out to fit storage. */
  dropped?: string[]
}

export type HandoffRead = { ok: true; handoff: NinjaHandoff } | { ok: false; reason: 'invalid' | 'stale' }

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** A poe.ninja profile URL, or nothing: the url only names where the handoff came from, and it is kept for re-import. */
function ninjaUrl(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  try {
    const u = new URL(v)
    return u.protocol === 'https:' && u.hostname === 'poe.ninja' && u.pathname.startsWith('/poe2/profile/') ? u.toString() : undefined
  } catch {
    return undefined
  }
}

const RESOURCE_STATUS = new Set(['ok', 'refused', 'not-json', 'too-large', 'dropped'])
const MAX_RESOURCES = 50
const MAX_TEXT = 200_000

function shortText(v: unknown, max = MAX_TEXT): string | undefined {
  return typeof v === 'string' && v.length <= max ? v : undefined
}

function poeNinjaApiUrl(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  try {
    const u = new URL(v)
    return u.protocol === 'https:' && u.hostname === 'poe.ninja' ? u.toString() : undefined
  } catch {
    return undefined
  }
}

/** `[first, text]` for each entry carrying both as strings; others are left out. */
function textPairs(v: unknown, first: string): Array<[string, string]> {
  if (!Array.isArray(v)) return []
  const out: Array<[string, string]> = []
  for (const e of v.slice(0, 500)) {
    if (!isPlainObject(e)) continue
    const a = shortText(e[first], 1000)
    const text = shortText(e.text)
    if (a !== undefined && text !== undefined) out.push([a, text])
  }
  return out
}

/**
 * The extras a userscript sent, entry by entry: a bad resource or section is left out, not the rest. Undefined when
 * nothing usable is left.
 */
export function parseExtras(raw: unknown): HandoffExtras | undefined {
  if (!isPlainObject(raw)) return undefined
  const resources: HandoffResource[] = []
  if (Array.isArray(raw.resources)) {
    for (const r of raw.resources.slice(0, MAX_RESOURCES)) {
      if (!isPlainObject(r)) continue
      const url = poeNinjaApiUrl(r.url)
      if (!url || typeof r.status !== 'string' || !RESOURCE_STATUS.has(r.status)) continue
      const entry: HandoffResource = { url, status: r.status as HandoffResource['status'] }
      if (typeof r.bytes === 'number' && Number.isFinite(r.bytes) && r.bytes >= 0) entry.bytes = r.bytes
      if (r.status === 'ok') {
        if (r.json === undefined) continue
        entry.json = r.json
      }
      resources.push(entry)
    }
  }
  let page: HandoffPage | undefined
  if (isPlainObject(raw.page)) {
    const p = raw.page
    const candidate: HandoffPage = {
      pageText: shortText(p.pageText) ?? '',
      sections: textPairs(p.sections, 'title').map(([title, text]) => ({ title, text })),
      tooltips: textPairs(p.tooltips, 'label').map(([label, text]) => ({ label, text })),
    }
    if (candidate.pageText || candidate.sections.length || candidate.tooltips.length) page = candidate
  }
  if (!resources.length && !page) return undefined
  const extras: HandoffExtras = { resources }
  const by = shortText(raw.capturedWith, 100)
  if (by) extras.capturedWith = by
  if (page) extras.page = page
  if (Array.isArray(raw.dropped)) {
    const dropped = raw.dropped.filter((d): d is string => typeof d === 'string' && d.length <= 500).slice(0, 100)
    if (dropped.length) extras.dropped = dropped
  }
  return extras
}

/** Checks a handoff payload: version, a real PoB code, an object model if any, and a send time inside the window. */
export function parseHandoff(raw: unknown, now: number = Date.now()): HandoffRead {
  if (!isPlainObject(raw) || raw.v !== HANDOFF_VERSION) return { ok: false, reason: 'invalid' }
  const code = typeof raw.code === 'string' ? raw.code.replace(/\s+/g, '') : ''
  if (!looksLikePobCode(code)) return { ok: false, reason: 'invalid' }
  if (raw.charModel !== undefined && raw.charModel !== null && !isPlainObject(raw.charModel)) return { ok: false, reason: 'invalid' }
  const at = raw.at
  if (typeof at !== 'number' || !Number.isFinite(at)) return { ok: false, reason: 'invalid' }
  if (now - at > HANDOFF_MAX_AGE_MS || at - now > HANDOFF_FUTURE_SLACK_MS) return { ok: false, reason: 'stale' }
  const url = ninjaUrl(raw.url)
  const handoff: NinjaHandoff = { v: HANDOFF_VERSION, code, at }
  if (isPlainObject(raw.charModel)) handoff.charModel = raw.charModel
  if (url) handoff.url = url
  const extras = parseExtras(raw.extras)
  if (extras) handoff.extras = extras
  return { ok: true, handoff }
}

/** `#handoff`: the userscript has left a handoff in storage (or is about to). */
export function isHandoffHash(hash: string): boolean {
  return hash.replace(/^#/, '') === HANDOFF_HASH
}

type StorageLike = Pick<Storage, 'getItem' | 'removeItem'>

/**
 * Reads the stored handoff and removes it, whatever it holds, so it is used at most once. Null when there is none or
 * storage is blocked.
 */
export function consumeStoredHandoff(storage: StorageLike | null | undefined, now: number = Date.now()): HandoffRead | null {
  if (!storage) return null
  let text: string | null
  try {
    text = storage.getItem(HANDOFF_STORAGE_KEY)
  } catch {
    return null
  }
  if (text === null) return null
  try {
    storage.removeItem(HANDOFF_STORAGE_KEY)
  } catch {
    // Blocked removal: still read it once here; the freshness window retires it.
  }
  try {
    return parseHandoff(JSON.parse(text), now)
  } catch {
    return { ok: false, reason: 'invalid' }
  }
}

/**
 * The import a handoff stands for. With poe.ninja's model it is a poe.ninja import (source `poe.ninja`), with the code
 * attached as the model's `pathOfBuildingExport` when the model lacks it. With the code alone it is a PoB code
 * import (source `pob-export`) on poe.ninja's baseline config, like the poe.ninja box.
 */
export function handoffToImport(h: NinjaHandoff): ImportResult {
  if (h.charModel) {
    const data = typeof h.charModel.pathOfBuildingExport === 'string' && h.charModel.pathOfBuildingExport ? h.charModel : { ...h.charModel, pathOfBuildingExport: h.code }
    return { ok: true, kind: 'ninja', data, ...(h.url ? { url: h.url } : {}) }
  }
  return { ok: true, kind: 'pob', code: h.code, box: 'ninja', config: 'ninja' }
}

/**
 * Keeps a hand-off's extras under `HANDOFF_EXTRAS_KEY` for later analysis (one entry, the latest). False when there are
 * none or storage refuses them (full or blocked); the hand-off itself never depends on this.
 */
export function keepHandoffExtras(storage: Pick<Storage, 'setItem'> | null | undefined, h: NinjaHandoff): boolean {
  if (!storage || !h.extras) return false
  try {
    storage.setItem(HANDOFF_EXTRAS_KEY, JSON.stringify({ url: h.url ?? null, at: h.at, extras: h.extras }))
    return true
  } catch {
    return false
  }
}

/** The message shown when a handoff entry cannot be used. */
export function handoffError(reason: 'invalid' | 'stale'): string {
  return reason === 'stale'
    ? 'That poe.ninja hand-off is more than 10 minutes old. Press the button on the poe.ninja profile again.'
    : "That poe.ninja hand-off couldn't be read. Press the button on the poe.ninja profile again, or paste the PoB code."
}
