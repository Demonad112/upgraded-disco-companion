/**
 * Build-site link resolver: `GET /api/pob-link?site=<key>&id=<id>` answers `{ code }`, the raw Path of Building code
 * behind a pobb.in, Maxroll, poe2db, Pastebin or Rentry link.
 *
 * WHY THIS EXISTS
 * These hosts send no CORS headers, so a browser cannot read them. Unlike poe.ninja's character page they are not
 * behind a challenge (measured 2026-11-29: pobb.in, Maxroll and poe2db returned the same build). poe.ninja's own
 * `/poe2/pob/raw/<id>` IS challenged (403 `cf-mitigated: challenge`), so it is deliberately not in the table.
 *
 * SSRF: the upstream URL is built here from a fixed table and an id that matches `ID`. A caller-supplied URL is never
 * fetched, and a redirect is never followed.
 */

import { applyCors, badQueryParam, busyResult, coalesced, isBusyStatus, politeFetch } from './_upstream.js'

/** `%` is replaced by the id. Keys match `BuildSiteKey` in `@poe2/core` (pob/export.ts). */
export const SITES = {
  pobbin: 'https://pobb.in/pob/%',
  maxroll: 'https://maxroll.gg/poe2/api/pob/%',
  poe2db: 'https://poe2db.tw/pob/%/raw',
  pastebin: 'https://pastebin.com/raw/%',
  rentry: 'https://rentry.co/paste/%/raw',
}

/** The same whitelist as `BUILD_SITE_ID` in core. */
const ID = /^[A-Za-z0-9_-]{1,40}$/
export const MAX_BODY_BYTES = 256 * 1024
export const MIN_CODE_LENGTH = 100
const TIMEOUT_MS = 10_000
/** base64url, or standard base64 with padding: what a PoB code looks like once whitespace is trimmed. */
const CODE = /^[A-Za-z0-9_+/=-]+$/

export const NOT_A_CODE_MESSAGE = 'That link did not return a Path of Building code. Copy the code from the page and paste it instead.'

/** Reads at most MAX_BODY_BYTES; null when the body is larger. */
async function readCapped(res) {
  const declared = Number(res.headers?.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    await res.body?.cancel?.().catch(() => {})
    return null
  }
  if (!res.body?.getReader) {
    const text = await res.text()
    return text.length > MAX_BODY_BYTES ? null : text
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_BODY_BYTES) {
      reader.cancel().catch(() => {})
      return null
    }
    text += decoder.decode(value, { stream: true })
  }
  return text + decoder.decode()
}

export default async function handler(req, res) {
  applyCors(req, res, 'Content-Type')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed.' })

  const { site, id } = req.query ?? {}
  if (!site || !id) return res.status(400).json({ error: 'site and id are both required.' })
  const bad = badQueryParam(req.query, ['site', 'id'])
  if (bad) return res.status(400).json({ error: `${bad} is too long or repeated.` })
  if (!Object.hasOwn(SITES, site)) return res.status(400).json({ error: 'site is not one this proxy can read.' })
  if (!ID.test(id)) return res.status(400).json({ error: 'id has characters a build link never has.' })

  const result = await coalesced(`pob\n${site}\n${id}`, () => loadCode(site, id))
  for (const [k, v] of Object.entries(result.headers ?? {})) res.setHeader(k, v)
  return res.status(result.status).json(result.json)
}

/** One upstream read as `{ status, json, headers, store? }`. Never throws. `fetchImpl` is for tests. */
export async function loadCode(site, id, { fetchImpl } = {}) {
  const url = SITES[site].replace('%', id)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const upstream = await politeFetch(url, { signal: controller.signal, redirect: 'manual' }, { fetchImpl })
    if (upstream.status === 404 || upstream.status === 410) {
      await upstream.body?.cancel?.().catch(() => {})
      return {
        status: 404,
        json: { error: 'That link has no build. Check it, or copy the code from the page and paste it.' },
        headers: { 'Cache-Control': 'public, s-maxage=60' },
      }
    }
    if (isBusyStatus(upstream.status)) return busyResult(upstream)
    if (!upstream.ok) {
      await upstream.body?.cancel?.().catch(() => {})
      return { status: 502, json: { error: `The build site returned ${upstream.status}.` }, headers: { 'Cache-Control': 'no-store' } }
    }
    const text = await readCapped(upstream)
    const code = text?.trim()
    if (!code || code.length < MIN_CODE_LENGTH || !CODE.test(code)) {
      return { status: 422, json: { error: NOT_A_CODE_MESSAGE }, headers: { 'Cache-Control': 'no-store' }, store: false }
    }
    return { status: 200, json: { code }, headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' } }
  } catch (err) {
    console.error('pob-link fetch failed', err)
    const aborted = err?.name === 'AbortError'
    return {
      status: aborted ? 504 : 502,
      json: { error: aborted ? 'The build site took too long to respond.' : 'Upstream request failed.' },
      headers: { 'Cache-Control': 'no-store' },
    }
  } finally {
    clearTimeout(timer)
  }
}
