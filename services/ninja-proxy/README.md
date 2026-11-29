# ninja-proxy

A single serverless function that fetches a poe.ninja PoE2 character server-side
and returns it with CORS headers (allowlisted origins only).

## Why it's needed

Measured against the live API on 2026-07-24:

```
$ curl -sI -H "Origin: https://upgraded-disco-companion.pages.dev" \
    "https://poe.ninja/poe2/api/profile/characters/.../model/43"
HTTP/2 200
content-type: application/json; charset=utf-8
# ...and no access-control-allow-origin header at all

$ curl -sI -X OPTIONS -H "Origin: https://upgraded-disco-companion.pages.dev" \
    "https://poe.ninja/poe2/api/data/index-state"
HTTP/2 405
```

No CORS header, and preflight is rejected. **A browser cannot call poe.ninja
directly.** Generic CORS proxies don't solve it either: reading a character
requires first consuming a Server-Sent Events stream to learn the model version,
and public proxies buffer that stream instead of streaming it, so the request
hangs.

This function does the two-step read server-side and hands back the raw payload.

## Contract

```
GET /api/character?account=Name-1234&league=runesofaldur&character=Athrynas
→ 200 { "type": "found", "charModel": { … } }
→ 404 { "error": "…" }   character unknown, private, or unindexed; or poe.ninja withheld the model (NP1-1)
→ 502 { "error": "…" }   poe.ninja failed
→ 504 { "error": "…" }   poe.ninja timed out
```

```
GET /api/pob-link?site=pobbin&id=_f7tT-Q58NvD      site: pobbin | maxroll | poe2db | pastebin | rentry
→ 200 { "code": "eNr…" }   the raw PoB code behind a build-site link
→ 400 { "error": "…" }     unknown site or an id outside [A-Za-z0-9_-]{1,40}
→ 404 { "error": "…" }     the site has no such build
→ 422 { "error": "…" }     the answer was not a base64url-like code of 100+ characters, or was over 256 KB
→ 502 / 503 / 504          site failed / busy (Retry-After) / timed out
```

The upstream URL comes from a fixed table (`SITES` in `api/pob-link.js`), never from the caller, and redirects are
not followed. poe.ninja's own `/poe2/pob/raw/<id>` answered 403 `cf-mitigated: challenge` on 2026-11-29, so it is not
in the table. Cached 60 s per site and id, like `/api/character`.

All data is public. No authentication, no secrets, nothing persisted.

## Deployed at

**https://poe2-v3-ninja-proxy.vercel.app** — this is the app's default, built from this directory.

Use the bare production alias. The team-scoped alias
(`poe2-v3-ninja-proxy-obsidian-intelligenceyyc.vercel.app`) sits behind Vercel SSO
and answers `302` to anonymous requests, so the app would silently fail to
import through it. Same trap applies to preview deployment URLs — only the
production alias is public.

Measured 2026-10-20:

```
$ curl -sI -H "Origin: https://upgraded-disco-companion.pages.dev" \
    "https://poe2-v3-ninja-proxy.vercel.app/api/character?account=Demonad112-2589&league=runesofaldur&character=Athrynas"
HTTP/2 200
access-control-allow-origin: https://upgraded-disco-companion.pages.dev
vary: Origin
content-type: application/json; charset=utf-8   # 442 KB charModel
```

## CORS

`Access-Control-Allow-Origin` echoes the request's `Origin` only when it matches
`https://(<label>.)upgraded-disco-companion.pages.dev` (production and preview
hosts) or `http://localhost:<port>`; otherwise the header is omitted. Every
response carries `Vary: Origin`. To allow another site, edit `ALLOWED_ORIGIN` in
`api/_upstream.js`. Non-browser callers send no `Origin` and are unaffected.

## Deploying from this repository

The Vercel project **`poe2-v3-ninja-proxy`** (team `obsidian-intelligenceyyc`,
Root Directory `services/ninja-proxy`) is linked to this repository through
the Vercel GitHub integration. Pushes deploy automatically, and the app's
default proxy is its production alias, `https://poe2-v3-ninja-proxy.vercel.app`.
After a deploy, `GET /api/health` confirms the functions actually built.

Keep deployment protection on **previews only**. The team default,
`all_except_custom_domains`, walls the production `.vercel.app` alias behind
Vercel login, and every anonymous browser request would get a 302.

## Redeploying elsewhere

Deploy it anywhere that runs a JS function, then point the web app at it.

### Vercel

1. Import this repository as a new Vercel project.
2. Set **Root Directory** to `services/ninja-proxy`.
3. Deploy. Test the **production alias** — preview URLs are SSO-walled and
   return 302.

### Cloudflare Workers

Not supported. poe.ninja answers the character `model` and builds `search`
endpoints with a Cloudflare managed challenge (403) when the request comes from
Cloudflare Workers egress, so the proxy has to run elsewhere (Vercel here).

Re-measured 2026-11-18 with a probe Worker (colo IAD): `data/index-state`,
`data/snapshot-versions` and the `events/character` stream answer 200, but
every `/poe2/api/profile/*` and `/poe2/api/builds/*` request gets
`403` with `cf-mitigated: challenge`. A Pages Function uses the same egress,
so it is blocked as well. See RV1-4.

### Checking a deployment

`node scripts/verify-live.mjs <base URL>` calls health, the ladder for each app
league and the Athrynas import with the app's `Origin`, and exits 1 on any
failure. Every unit test mocks poe.ninja, so this is the only check that sees
an upstream move (2026-11-18: the snapshot list moved to
`/poe2/api/data/snapshot-versions?league=<slug>`, and the model and builds
search moved under `/api/protected/`, which needs browser cookies; see NP1-1 in `docs/remaining/REMAINING-WORK.md`).

### Wiring it up

Set `NEXT_PUBLIC_NINJA_PROXY_BASE` (no trailing slash) as a build environment
variable for the web app (Cloudflare Pages: Settings → Variables and Secrets):

```
NEXT_PUBLIC_NINJA_PROXY_BASE = https://your-proxy.vercel.app
```

Optional: if it is unset, the web app uses `https://poe2-v3-ninja-proxy.vercel.app`
(`apps/web/src/lib/proxy.ts`). A different host must also be added to
`connect-src` in `apps/web/public/_headers`, or the CSP blocks it. Pasting
character JSON always works without any proxy.

## Being a polite client

Every call to poe.ninja goes through `api/_upstream.js`: a descriptive `User-Agent` (the public repo URL, overridable with `UPSTREAM_CONTACT` for a fork; never put a personal address here), and a bounded retry on 429/502/503/504 that honours `Retry-After` up to 2 s. The character response is edge-cached for 60 s (`s-maxage=60, stale-while-revalidate=120`) and also held in memory per instance for 60 s; identical in-flight requests share one upstream call. An upstream 429 or 5xx is answered `503` with `Retry-After` (upstream's value, capped at 30 s, default 5 s) and is never cached. There is no ETag handling: the function keeps no state between invocations, and the edge cache already absorbs repeat reads.
