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
- 1.2.0 (2026-11-30; owner picked "Full text + data", "Both", "Carry only, wire later"): reads three layers, all
  from what the page loaded or shows: the model (as before), every other poe.ninja `/api/` JSON in Resource Timing
  (not other characters' models, not event streams), and the rendered page (visible text, one block per heading, each
  item icon's hover tooltip; capped, never fails the hand-off). Hand-off gains optional `extras: {capturedWith,
  resources[], page{pageText, sections, tooltips}, dropped?}`, capped at 1.5 MB (largest resource first, then
  tooltips, sections, page text). "Save character sheet" downloads `<char>-<league>-<date>.md` (defences, skills with
  gems/supports/DPS and damage split, gear by slot with every mod group, sockets and weapon set, jewels, flasks/charms,
  passives, stat breakdowns with sources, page text, tooltips, PoB code) and `.json` (everything, uncapped). Menu:
  Copy character sheet; Copy page report (URLs with account/character replaced, JSON shapes, DOM counts, no values)
  for tuning the DOM capture, which is heuristic until a real report comes back. The app keeps the last extras in
  `localStorage['poe2-ninja-extras']`; the analysis doesn't read them yet.
- A2/A3 (2026-11-30): findings from the owner's character sheet and the wiring plan: `NI1-A2-A3-WIRING.md`. Rows 1, 2, 4, 6 built on the owner's approval (bonded mods follow `enableBondedMods`, "as of" line, unspent-points question, stat 85/87 named); rows 3, 5, 7 deferred. The page report is still needed to close A2.
- Next: wire the extras into the analysis once a real page report shows what poe.ninja loads; the coverage plan is
  `NEXT-USERSCRIPT-AND-ANALYSIS.md` part B.
- `apps/web/src/lib/ninjaHandoff.ts`: validation (version, PoB code shape, object `charModel`, 10-minute window, 60 s
  future slack; `extras` checked entry by entry, a bad one dropped), one-use storage read. With `charModel` it imports as a poe.ninja character; code only, as a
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
