import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { clearResponseCache } from '../api/_upstream.js'
import handler, { loadCode, SITES, MAX_BODY_BYTES } from '../api/pob-link.js'

const fakeRes = () => {
  const headers = {}
  return {
    headers,
    statusCode: null,
    setHeader(k, v) { headers[k] = v },
    status(c) { this.statusCode = c; return this },
    json(b) { this.body = b; return this },
    end() { return this },
  }
}
const req = (q, origin) => ({ method: 'GET', headers: origin ? { origin } : {}, query: q })
const CODE = 'eNr' + 'A'.repeat(150)
const reply = (status, body, headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: (k) => headers[k.toLowerCase()] ?? null },
  body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(body)); c.close() } }),
})

let realFetch
beforeEach(() => {
  clearResponseCache()
  realFetch ??= globalThis.fetch
  globalThis.fetch = realFetch
})

test('builds the upstream URL from the fixed table only, per site', async () => {
  const seen = []
  globalThis.fetch = async (url) => (seen.push(String(url)), reply(200, CODE))
  for (const site of Object.keys(SITES)) {
    const res = fakeRes()
    await handler(req({ site, id: 'AbC_-1' }), res)
    assert.equal(res.statusCode, 200, site)
    assert.deepEqual(res.body, { code: CODE })
  }
  assert.deepEqual(seen, [
    'https://pobb.in/pob/AbC_-1',
    'https://maxroll.gg/poe2/api/pob/AbC_-1',
    'https://poe2db.tw/pob/AbC_-1/raw',
    'https://pastebin.com/raw/AbC_-1',
    'https://rentry.co/paste/AbC_-1/raw',
  ])
})

test('rejects unknown sites (poe.ninja is challenged and not in the table), bad ids and missing params with 400', async () => {
  globalThis.fetch = async () => assert.fail('must not fetch')
  for (const q of [
    { site: 'poeninja', id: 'abc' },
    { site: '__proto__', id: 'abc' },
    { site: 'https://evil.example/', id: 'abc' },
    { site: 'pobbin', id: '../x' },
    { site: 'pobbin', id: 'a/b' },
    { site: 'pobbin', id: 'a'.repeat(41) },
    { site: 'pobbin', id: ['a', 'b'] },
    { site: 'pobbin' },
    {},
  ]) {
    const res = fakeRes()
    await handler(req(q), res)
    assert.equal(res.statusCode, 400, JSON.stringify(q))
  }
})

test('does not follow redirects and maps an upstream 3xx to 502', async () => {
  let init
  globalThis.fetch = async (_u, i) => ((init = i), reply(302, '', { location: 'http://169.254.169.254/' }))
  const out = await loadCode('pobbin', 'abc')
  assert.equal(init.redirect, 'manual')
  assert.equal(out.status, 502)
})

test('404 from upstream is a 404; 429 and 5xx are a busy 503 with Retry-After', async () => {
  globalThis.fetch = async () => reply(404, 'no')
  assert.equal((await loadCode('pobbin', 'abc')).status, 404)
  globalThis.fetch = async () => reply(503, '', { 'retry-after': '7' })
  const out = await loadCode('pobbin', 'abc', { fetchImpl: async () => reply(503, '', { 'retry-after': '1' }) })
  assert.equal(out.status, 503)
  assert.ok(out.headers['Retry-After'])
})

test('422 unless the body is a base64url-like string of at least 100 characters', async () => {
  for (const body of ['short', '<html>' + 'a'.repeat(200) + '</html>', 'a b '.repeat(60), '']) {
    globalThis.fetch = async () => reply(200, body)
    const out = await loadCode('pobbin', 'abc')
    assert.equal(out.status, 422, body.slice(0, 20))
    assert.equal(out.store, false)
  }
})

test('422 when the body is over the 256 KB cap, declared or streamed', async () => {
  globalThis.fetch = async () => reply(200, 'a'.repeat(MAX_BODY_BYTES + 1))
  assert.equal((await loadCode('pobbin', 'abc')).status, 422)
  globalThis.fetch = async () => reply(200, 'a', { 'content-length': String(MAX_BODY_BYTES + 1) })
  assert.equal((await loadCode('pobbin', 'abc')).status, 422)
})

test('trims whitespace around the code', async () => {
  globalThis.fetch = async () => reply(200, `\n${CODE}\r\n`)
  assert.deepEqual((await loadCode('pastebin', 'abc')).json, { code: CODE })
})

test('a network error is 502 and an abort is 504', async () => {
  globalThis.fetch = async () => { throw new Error('boom') }
  assert.equal((await loadCode('pobbin', 'abc')).status, 502)
  globalThis.fetch = async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }) }
  assert.equal((await loadCode('pobbin', 'abc')).status, 504)
})

test('identical requests are answered from the 60 s cache; CORS follows the allowlist', async () => {
  let calls = 0
  globalThis.fetch = async () => (calls++, reply(200, CODE))
  const a = fakeRes()
  await handler(req({ site: 'maxroll', id: 'zzz' }, 'https://upgraded-disco-companion.pages.dev'), a)
  const b = fakeRes()
  await handler(req({ site: 'maxroll', id: 'zzz' }, 'https://evil.example'), b)
  assert.equal(calls, 1)
  assert.equal(a.headers['Access-Control-Allow-Origin'], 'https://upgraded-disco-companion.pages.dev')
  assert.equal(b.headers['Access-Control-Allow-Origin'], undefined)
  assert.equal(b.headers.Vary, 'Origin')
})

test('OPTIONS is 204 and other methods are 405', async () => {
  const o = fakeRes()
  await handler({ method: 'OPTIONS', headers: {}, query: {} }, o)
  assert.equal(o.statusCode, 204)
  const p = fakeRes()
  await handler({ method: 'POST', headers: {}, query: {} }, p)
  assert.equal(p.statusCode, 405)
})
