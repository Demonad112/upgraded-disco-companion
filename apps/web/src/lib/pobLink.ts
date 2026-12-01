import { looksLikePobCode, type OutlineBox, type OutlineConfigMode, type OutlineNinjaFill } from '@poe2/core'
import { importUrl } from './recentCharacters'
import { NINJA_IMPORT_BLOCKED } from './proxy'

/**
 * A link that opens a character from its Path of Building code: `/character#pob=<code>`. The code rides in the URL
 * fragment, which the browser never sends to a server, so the static site needs no lookup and the code is not logged
 * anywhere (a query string would be, and a 12 KB+ code can exceed a host's URL limit). The page reads it once, imports
 * it like a pasted code, then clears it so the hash goes back to naming the open tab.
 *
 * A code pasted into the PoB2 box adds `&box=pob&config=<mode>`, so the link re-opens with the same config toggle.
 * A link without them (the poe.ninja box, or one made before they existed) opens with poe.ninja's baseline.
 *
 * A poe.ninja hand-off adds `&nf=<base64url JSON>`: poe.ninja's values for the rows the code cannot carry
 * (`OutlineNinjaFill`). They only fill rows the code leaves empty, so a link cannot override a code number.
 */
export const POB_HASH_PREFIX = 'pob='

export interface PobLink {
  code: string
  box: OutlineBox
  config: OutlineConfigMode
  ninja?: OutlineNinjaFill
}

const CONFIG_MODES: readonly OutlineConfigMode[] = ['ninja', 'own', 'none']

/** The code, box and config toggle in a `#pob=` hash, or null for a tab hash, an empty link or text that is not a code. */
export function pobLinkFromHash(hash: string): PobLink | null {
  const raw = hash.replace(/^#/, '')
  if (!raw.startsWith(POB_HASH_PREFIX)) return null
  const [first, ...rest] = raw.slice(POB_HASH_PREFIX.length).split('&')
  let code = first ?? ''
  try {
    code = decodeURIComponent(code)
  } catch {
    // A base64url code has no '%'; keep it as written.
  }
  code = code.replace(/\s+/g, '')
  if (!looksLikePobCode(code)) return null
  const params = new URLSearchParams(rest.join('&'))
  const box: OutlineBox = params.get('box') === 'pob' ? 'pob' : 'ninja'
  const asked = params.get('config') as OutlineConfigMode | null
  const config: OutlineConfigMode = box === 'pob' && asked && CONFIG_MODES.includes(asked) ? asked : 'ninja'
  const ninja = decodeNinjaFill(params.get('nf'))
  return ninja ? { code, box, config, ninja } : { code, box, config }
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 200

/** Base64url JSON of the fill, or '' when it holds nothing. */
export function encodeNinjaFill(fill: OutlineNinjaFill | undefined): string {
  if (!fill || Object.keys(fill).length === 0) return ''
  const bytes = new TextEncoder().encode(JSON.stringify(fill))
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** The fill in an `nf` param, keeping only fields of the expected type; null when absent or unreadable. */
export function decodeNinjaFill(raw: string | null): OutlineNinjaFill | null {
  if (!raw) return null
  let parsed: unknown
  try {
    const bin = atob(raw.replace(/-/g, '+').replace(/_/g, '/'))
    parsed = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))))
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const p = parsed as Record<string, unknown>
  const out: OutlineNinjaFill = {}
  for (const k of ['ward', 'esRecharge', 'esRechargeDelay', 'itemRarity', 'deflectEffect'] as const) if (num(p[k])) out[k] = p[k]
  for (const k of ['account', 'league', 'lastFetched', 'name'] as const) if (str(p[k])) out[k] = p[k]
  if (p.maxResist && typeof p.maxResist === 'object') {
    const m = p.maxResist as Record<string, unknown>
    const mr: NonNullable<OutlineNinjaFill['maxResist']> = {}
    for (const k of ['fire', 'cold', 'lightning', 'chaos'] as const) if (num(m[k])) mr[k] = m[k]
    if (Object.keys(mr).length) out.maxResist = mr
  }
  if (Array.isArray(p.skills)) {
    const skills = p.skills.filter((s): s is NonNullable<OutlineNinjaFill['skills']>[number] => !!s && typeof s === 'object' && str((s as { name?: unknown }).name))
    if (skills.length) out.skills = skills
  }
  if (p.modIds && typeof p.modIds === 'object' && !Array.isArray(p.modIds)) {
    const modIds: NonNullable<OutlineNinjaFill['modIds']> = {}
    for (const [slot, buckets] of Object.entries(p.modIds as Record<string, unknown>)) {
      if (!/^\d+$/.test(slot) || !buckets || typeof buckets !== 'object') continue
      const kept: Record<string, string[]> = {}
      for (const [b, ids] of Object.entries(buckets as Record<string, unknown>)) {
        if (!['implicit', 'explicit', 'crafted', 'desecrated'].includes(b) || !Array.isArray(ids)) continue
        const good = ids.filter((i): i is string => typeof i === 'string' && i.length > 0 && i.length < 120)
        if (good.length) kept[b] = good
      }
      if (Object.keys(kept).length) modIds[slot] = kept
    }
    if (Object.keys(modIds).length) out.modIds = modIds
  }
  if (Array.isArray(p.utilityIds)) {
    const ids = p.utilityIds.filter((i): i is string => typeof i === 'string' && i.length > 0 && i.length < 120).slice(0, 80)
    if (ids.length) out.utilityIds = ids
  }
  return Object.keys(out).length ? out : null
}

/** The PoB code in a `#pob=` hash, or null for a tab hash, an empty link or text that is not a code. */
export function pobCodeFromHash(hash: string): string | null {
  return pobLinkFromHash(hash)?.code ?? null
}

/** The link that opens `code` on the page at `href` (its own hash is replaced), with the PoB2 box's toggle when given. */
export function pobShareUrl(
  href: string,
  code: string,
  opts: { box?: OutlineBox; config?: OutlineConfigMode; ninja?: OutlineNinjaFill | undefined } = {},
): string {
  const url = new URL(href)
  url.hash = ''
  const nf = encodeNinjaFill(opts.ninja)
  const extra = (opts.box === 'pob' ? `&box=pob&config=${opts.config ?? 'ninja'}` : '') + (nf ? `&nf=${nf}` : '')
  return `${url.toString().replace(/#$/, '')}#${POB_HASH_PREFIX}${code.replace(/\s+/g, '')}${extra}`
}

/**
 * The link that re-opens a character. A code (pasted, or carried by a poe.ninja hand-off) gives `#pob=`, which needs
 * no lookup; `?import=<poe.ninja URL>` only when there is no code and poe.ninja imports work (they are blocked now, so
 * such a link would open on an empty page).
 */
export function characterShareLink(
  href: string,
  src: { url: string | null; code?: string | null; box?: OutlineBox | undefined; config?: OutlineConfigMode | undefined; ninja?: OutlineNinjaFill | undefined },
): string | null {
  if (src.code) return pobShareUrl(href, src.code, { box: src.box, config: src.config, ninja: src.ninja })
  if (src.url && !NINJA_IMPORT_BLOCKED) return importUrl(src.url, new URL(href).origin)
  return null
}
