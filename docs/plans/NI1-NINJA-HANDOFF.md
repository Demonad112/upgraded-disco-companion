# NI1: get characters in without pasting

`NINJA_IMPORT_BLOCKED` stays `true`: the server proxy for poe.ninja characters remains dormant. These routes move the
character from poe.ninja to the companion in the user's own browser instead.

| Phase | Route | State |
| --- | --- | --- |
| 1 | Build-site links (pobb.in, Maxroll, poe2db, Pastebin, Rentry) via `/api/pob-link` | Done (#281, owner: "C + A now, B later") |
| 2 | Tampermonkey userscript → `#handoff` | Done (#282, #284); bookmarklet removed 2026-11-30 |
| 3 | MV3 browser extension | Docs only, not built |
| D–H | Other routes | Docs only, not built |

## Phase 2 (built)

- `tools/userscript/poe2-companion.user.js`: button on poe.ninja PoE2 character pages; reads what the page already
  loaded, so no API path is guessed: the model request the page made (Resource Timing, observed from document-start,
  fetched again same-origin), else the PoB code in the page's "Import code for Path of Building" box (code-only
  hand-off, imported on poe.ninja's baseline). Stores `{v:1, code, charModel?, url, at}` in GM storage and opens
  `<app>/character/#handoff`. On the companion it moves the entry to `localStorage['poe2-ninja-handoff']` and fires the
  `poe2-ninja-handoff` event. GM storage, not `postMessage`, because the site's COOP `same-origin` cuts `window.opener`.
  History: 1.0.0 guessed the API (event stream, then `/poe2/api/profile/characters/…/model/<v>`); the owner's first real
  click on 2026-11-30 got 404 because the model moved under `/api/protected/` on 2026-11-18 (NP1-1), and the protected
  path still failed on the phone, so 1.1.0 stopped calling the API. `@updateURL` lets Tampermonkey update itself.
- Bookmarklet: removed on 2026-11-30 with its `#handoff=<data>` links (owner: "Disregard the bookmarklet and keep the
  script"); the /character help panel now gives the userscript's setup and use instead.
- Next: hand over more than the code (structured mods, weapon-set split, history, ...): prompt in
  `NEXT-USERSCRIPT-AND-ANALYSIS.md` (part A).
- `apps/web/src/lib/ninjaHandoff.ts`: validation (version, PoB code shape, object `charModel`, 10-minute window, 60 s
  future slack), one-use storage read. With `charModel` it imports as a poe.ninja character; code only, as a
  PoB code on poe.ninja's baseline.

Limits: `APP_URL` is hard-coded to `upgraded-disco-companion.pages.dev` (previews and the GitHub Pages `basePath` need a
local edit and an `@match`); Chrome and Edge need Allow user scripts turned on for Tampermonkey; iOS has no
Tampermonkey route here.

## Phase 3: MV3 extension (not built)

Chrome/Edge/Firefox extension doing what the userscript does, without Tampermonkey.

- Content script on `https://poe.ninja/poe2/profile/*` adds the button and reads the API same-origin (host permission
  for poe.ninja only).
- Hand-off: `chrome.storage.session` + a content script on the companion origin that writes the same localStorage entry
  and event, so `ninjaHandoff.ts` needs no change. Alternative: `externally_connectable` + `chrome.runtime.sendMessage`
  from the page (adds an extension-id dependency to the app).
- Costs: store listings (Chrome Web Store fee, AMO review), a release pipeline, review delays on every poe.ninja change.
  Safari would need a separate Xcode wrapper.
- Decide after owner checks of phase 2 show whether Tampermonkey is a real barrier.

## Other routes (not built)

- **D. Share target from the poe.ninja page.** Web Share on Android sends the page URL only; the URL alone still needs
  the blocked proxy. Useful only once the proxy is unblocked.
- **E. Proxy unblock (B).** Turn `NINJA_IMPORT_BLOCKED` off once the proxy is reliable against poe.ninja's limits
  (owner: "B later"). No client work; the import box already exists.
- **F. PoB2 desktop export.** PoB2 builds share via pobb.in, already handled by phase 1.
- **G. Account-wide import via the official PoE API (OAuth).** Needs a registered GGG OAuth client and a server for
  the token exchange; biggest gain (all characters, no poe.ninja), biggest cost and approval risk.
- **H. Clipboard watch.** `navigator.clipboard.readText()` on focus to offer "Import copied code". Needs a permission
  prompt per visit in Chrome and is unavailable in Firefox; small win over pasting.
