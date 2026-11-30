import { looksLikePobCode } from '@poe2/core'
import type { ImportResult } from '@/components/ImportBar'

/**
 * A character handed over from a poe.ninja profile page, without pasting and without the proxy (NI1 phase 2).
 *
 * poe.ninja answers its own pages, so a script running there can read the character API same-origin. Then:
 *  - The userscript (`tools/userscript/poe2-companion.user.js`) passes the payload through Tampermonkey's GM storage.
 *    The companion tab opens on `/character/#handoff`, the same userscript reads GM storage there, writes
 *    `localStorage['poe2-ninja-handoff']` and dispatches `poe2-ninja-handoff`. The site sends
 *    `Cross-Origin-Opener-Policy: same-origin`, which cuts the opener link, so cross-tab postMessage can't do it.
 *  - The bookmarklet (`tools/userscript/bookmarklet.js`), for phones and browsers without Tampermonkey, opens
 *    `/character/#handoff=<base64url(deflate-raw(JSON))>`. The fragment never reaches a server.
 *
 * The payload is the PoB code plus poe.ninja's full character model. Each entry is used once, and only while fresh.
 */
export const HANDOFF_VERSION = 1
export const HANDOFF_STORAGE_KEY = 'poe2-ninja-handoff'
export const HANDOFF_EVENT = 'poe2-ninja-handoff'
export const HANDOFF_HASH = 'handoff'
/** An older handoff is ignored. Long enough for a slow phone tab to open, short enough that a stale entry never loads. */
export const HANDOFF_MAX_AGE_MS = 10 * 60 * 1000
/** Clock skew between the poe.ninja tab and this one is zero on one device; allow a little for a hash typed elsewhere. */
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
  return { ok: true, handoff }
}

/**
 * What the page's hash asks for. `#handoff` means a handoff is in storage (the userscript writes it), `#handoff=<data>`
 * carries one inline (the bookmarklet), anything else is not a handoff.
 */
export function handoffHashKind(hash: string): { kind: 'storage' } | { kind: 'inline'; data: string } | null {
  const raw = hash.replace(/^#/, '')
  if (raw === HANDOFF_HASH) return { kind: 'storage' }
  if (!raw.startsWith(`${HANDOFF_HASH}=`)) return null
  return { kind: 'inline', data: raw.slice(HANDOFF_HASH.length + 1) }
}

function base64UrlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** The base64url, deflate-raw JSON the bookmarklet puts after `#handoff=`. Rejects anything that will not decode. */
export async function decodeInlineHandoff(data: string, now: number = Date.now()): Promise<HandoffRead> {
  let text: string
  try {
    let s = data
    try {
      s = decodeURIComponent(s)
    } catch {
      // base64url has no '%'; keep it as written.
    }
    if (!/^[A-Za-z0-9_-]+={0,2}$/.test(s)) return { ok: false, reason: 'invalid' }
    const stream = new Blob([base64UrlToBytes(s.replace(/=+$/, ''))]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    text = await new Response(stream).text()
  } catch {
    return { ok: false, reason: 'invalid' }
  }
  try {
    return parseHandoff(JSON.parse(text), now)
  } catch {
    return { ok: false, reason: 'invalid' }
  }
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

/** The message shown when a handoff link or entry cannot be used. */
export function handoffError(reason: 'invalid' | 'stale'): string {
  return reason === 'stale'
    ? 'That poe.ninja hand-off is more than 10 minutes old. Press the button on the poe.ninja profile again.'
    : "That poe.ninja hand-off couldn't be read. Press the button on the poe.ninja profile again, or paste the PoB code."
}
