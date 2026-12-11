# Remaining work register

Owner decisions waiting: § Owner queue below. Session process: `docs/SESSION-PROTOCOL.md`; finished work: `docs/HISTORY.md`; the 2026-11-16 audit plan is the owner's (not in the repo).

This file lists the Owner queue and open rows only (HG1-6). Closed and parked rows (`done` · `answered` · `parked`) are in `archive/REGISTER-CLOSED.md`, with their reopen triggers. Steps only the owner can do are in `OWNER-STEPS.md`.
When a row lands, update its Status (`open` · `answered` · `asked` · `parked` · `done`) and move it to the archive. IDs are stable; never renumber them.
Class codes:

| Class | Meaning |
|---|---|
| **A** | Needs the owner's hardware or accounts |
| **D** | Decision; a session may answer it with the recommendation |
| **C** | Code or data work a session can do |
| **W** | Waiting on an external event |
| **P** | Parked |

## Owner queue
One row per Needs-owner item, with the recommended answer. Answer by ID in a prompt's `Owner notes`.
Answers of 2026-11-27 (MC-1 "Yes, do MC-1") are applied; row in `archive/REGISTER-CLOSED.md`.
Answers of 2026-12-01: CA-1 applied (CI step "Reference decodes match the codes"); CA-3 applied (bound 10%, measured max 0.12% on both codes); perf-import median of 3 (owner: "go ahead with this recommendation if you validate it first"). NI1-7 deferred ("disregard this for now").
Answer of 2026-12-01 (PB-13, "yes, as a new generated data file") is applied without a new file: `passive-tree.json` already carries PoB's 17 configurable rewards (`characterBase.questRewards`, from `QuestRewards.lua` via `tools/pob2/export/constants.lua`); the Sheet's "Quest rewards not taken" lists the gaps. Passive-point quests (`useConfig = false`) are not compared.
Answer of 2026-11-27 (mini-calc parity, Tempest Bell / Whirling Assault): owner chose "Yes, extend the skill exporters". `skill-levels.json` carries per-level cooldown and stored uses and each gem's quality stats; `pob-skills.json` mod rows carry PoB's tags (`neg`, `threshold`, DistanceRamp `ramp`). All four estimated skills on both reference codes were measured within 0.3% of PoB's TotalDPS; `offence-accuracy.test.ts` asserts 2% for these skills and 25% for the main-skill self-check.
Answers of 2026-11-25 (V1-1 signed off, B2-4a keep S–D) are applied; rows in `archive/REGISTER-CLOSED.md`.
Answers of 2026-11-24 are applied: the code is the source of truth; the oracle is a CI guard that must reproduce it; there is no `pob-sim`. ("No browser or server engine" was superseded 2026-11-26 by "Build the headless engine" and 2026-11-27 by "Yes, browser engine + fallback path".) Estimates are allowed only from the mini-calc, labelled "≈ est." (`docs/intent/simple-code-analysis.md`).
Answers of 2026-11-17 (HG1-1, -2, -4, -5, -6) are applied. Answers of 2026-11-15 are applied and the rows cleared: PRO1-3, WQA3-9b, WQA1-1 (do in Batch 3), UXS-1 (variant branch, Batch 3), R60 (Yykiuy only), PXA-7 accept, PXA-8 keep, CF1-1 keep the deny, WQA1-5 (`lang: "en"` only), WQA1-6 skip. PRO1-1, PRO1-2, PRO1-4 and PRO1-5 are closed by the same plan.

| ID | Question | Recommended answer | Source |
|---|---|---|---|
| PB-15 | PoE2 1.0 bump (PoB2 v0.25.0 @ `9a094f8`, tree `1_0`): the 0.5 reference codes now compute differently (TotalDPS 186,706 to 203,790, main group stays 15) and their tree is `0_5`, so ~20 core test files pin old numbers (hard-coded 186,706 / 372,908, `app.expected.json` 0.23.1 screenshots, 0_5 tree counts). Re-pin them to the 0.25.0 oracle, keep the screenshot comparisons as 0.23.1 history, and replace the tree tests' 0_5 allocation checks with the 1.0 reference code when it arrives? | Yes: re-pin numbers to the oracle in the same PR (golden diff), move `reference-app` to a `0.23.1` historical block that is asserted against the stored 0.23.1 stats not the oracle, and get a real 1.0 code for the tree tests (plan step 6 needs it anyway) | `docs/POB2-SYNC.md` § Re-saving |
| NI1-7 | Userscript 1.2.1: drop hover capture and stop carrying `tooltips` (A3 row 7; keep `pageText` and `sections`). Page report: `tooltipHits` 0 of 115 icons, `pageText` 4425 chars vs a 522309-byte model | Yes, after your Tampermonkey test; optionally re-run the report once on desktop to rule out a touch-only 0 | `docs/plans/NI1-A2-A3-WIRING.md` |
| CA-2 | Make `pob2-oracle` a required check (PB-2a). Owner said yes 2026-12-01; a session cannot write rulesets (proxy 403) | Owner: Settings → Rules → "main: required checks" → add status check `pob2-oracle` (skipped runs count as passing) | character-analysis PR |
| CA-4 | Design review of the downloaded HTML sheet and the Sheet's collapsible sections and Find box. Code-read suggestions given 2026-12-01 (in chat) | Look on the PR preview | character-analysis PR |

Superseded NP1 rows and answered GF1-1..3 are in `archive/REGISTER-CLOSED.md`. NP1-3 was never used (gap left as is).

## Open rows (class C)
| ID | Item | Size | Origin | Notes | Status |
|---|---|---|---|---|---|
| DATA-2 | Soul Cores for 0.5.5 (13 Jiquani's, 4 Atziri's): `mod-tiers.json` already takes its 33 cores from `vendor/pob2`, but the pinned v0.23.1 release (`7d6f530`, 2026-07-28) predates 0.5.5, so the new cores are not in it. The fork's `dev` (`601768b`) has all 17 | S | B4 | Answered 2026-11-27 (owner: "answer anything with your best recommendations"): wait for a PoB2 release that carries 0.5.5 data, then re-pin (`docs/POB2-SYNC.md`) and `npm run build:pob -w @poe2/data`. Not from `dev`: one pin for code and data (a `dev` pin stopped reproducing the code on 2026-11-25), and the cores are display only | W: next PoB2 release |
| B4-1 | Gear "Find on trade" for a weapon: weigh its own mods. Today a base that can't roll resists gets no resist weights and falls back to the trade page; weighing weapon lines needs trade ids for those mods in `trade-map.json` (sync-data) | M | B4 (B1-1) | `packages/data` / sync-data scope. Plan: `docs/plans/trade-site.md` (T1–T6, with GF1 item 7) | open: 2026-11-17 check, `MAPPED_STATS` holds the four resist pseudo ids only, so weapon ids need a sync-data change (data, Needs owner) |
| AL1-1 | `routeLegs` counts a leg for a step whose target nodes are already reached, so "leg L" can step on a no-op | S | #212 check | `apps/web/src/lib/atlasLegs.ts:63`: skip the leg (keep L) when the BFS frontier already holds every target. | done 2026-12-01: a step whose target is already reached keeps the current leg (`atlasLegs.test.ts`) |
| NP1-7 | The proxy answers 404 for both "character not found" and "poe.ninja moved the endpoint", so the app can't tell a typo from a route change | S | #214 check | Only matters once URL import returns (NP1-1); split the message by upstream body then | open (waits on NP1-1) |
| GF1-4 | Show Gear fit per item in the UI (labelled readout, `GEAR_FIT_BASIS` copy) and the veto notes | M | GF1 | Built: `GearFitReadout.tsx` in each Gear card (score, best on base, not-rolled/wasted/unscored under Pro detail; "If you swap this item" notes from `planReplacement`). Rows keep their replace-first order. Decision: `paretoView` and `compareTarget` get no UI. `compareTarget` needs a candidate item and the site has no trade-search or paste-an-item flow to supply one. `paretoView` would show a second ordering beside the ranked list and most findings have unknown cost or unmeasured gain, so it would mostly list `unplaced` rows. Revisit only if an item-paste flow is built. Verify the built readout on a real character in GF1-6 | built, verify in GF1-6 |

## PoB2 alignment (PB-1..PB-8)
Plan: `docs/plans/pob2-alignment.md` (batch log inside). Run order: B1 → B2 → { B3 ‖ B4 } → B5 → B6 → { B7 ‖ B8 }.

Owner answers (2026-11-22, applied; do not re-ask):
- `vendor/pob2` is a committed byte-identical copy of fork Demonad112/PathOfBuilding-PoE2, pinned to the commit of the PoB2 release the codes were written by (v0.23.1, `7d6f530`; `docs/POB2-SYNC.md`).
- Fork sync is the manual GitHub "Sync fork" button; bumps are manual.
- No PoB in the browser or on a server (2026-11-24). CI keeps the oracle as a guard that must reproduce the code. *Superseded for the server 2026-11-26 (owner: "Build the headless engine"):* `services/pob-engine` runs the pinned PoB2 server-side and adds the figures a code does not carry, provenance `pob-calc` ("PoB calc"); the code's own numbers are still shown as read. Still no PoB in the browser. *Superseded for the browser 2026-11-27 (owner, decision card "Lift 'no PoB in the browser' and implement the browser engine plan?": "Yes, browser engine + fallback path"):* PoB2 in WebAssembly (`Demonad112/disco-pob-calc`) runs in the visitor's browser and gives the same `pob-calc` figures; `services/pob-engine` stays as the fallback transport where it is deployed. Reason: $0 with no host to run (the owner rules out paid plans and Hugging Face).
- poe.ninja UI is hidden and its code dormant (`NINJA_IMPORT_BLOCKED`).
- The core model is `PobSnapshot`, with a temporary adapter to `CharModel`.
- Athrynas and Yykiuy fixtures are removed; fixtures are archived per league; the owner pastes the main build code.
- Site labels and formats are unchanged; only values come from PoB.
- Estimates come only from the mini-calc (2026-11-24) and are labelled "≈ est." (provenance `estimate`); a number the code carries is always shown as read.
- Local Lua: CI's PoB Docker image is the source of truth; sessions install LuaJIT ad hoc with no environment change.

| ID | Item | Size | Origin | Notes | Status |
|---|---|---|---|---|---|
| PB-3 | B3: `PobSnapshot` reader, oracle test, fixture swap to the owner's main code | L | pob2-alignment | Opus, wave 3; closes NP1-6b's weapon-set half. Owner answer (this session): the three poe.ninja captures stay until B5 (51 of 103 core test files and the e2e suite load them; gear tests need items) | in review (this PR). Rec 1 done: a code is inflated and parsed once (`readPobSnapshotFromCode`, 2-entry cache). `perf-import` local (mobile, 4x CPU, fixture proxy, 5 runs, median): main 3,208 ms, branch before 3,122, after 2,945; the parse is 1-2 ms in core, and CI's 5,010 ms was not reproduced locally. Rec 5 is PB-3a |
| PB-3b | `scripts/core-weight.mjs`: esbuild-bundle what the character page imports from core, brotli it, compare to a baseline in seconds instead of a full Next build | S | PB-3 rec 2 | Recommended: build it only if budget overruns recur | parked |
| PB-3d | Process: batches of about one PR of change, or run the gate in a cheap subagent that reports only pass/fail and failures, to avoid mid-batch context compaction | S | PB-3 rec 4 | Recommended: yes | open |
| PB-6 | B6: analysis on `PobSnapshot`, PoB-only import UX | M | pob2-alignment | Sonnet, wave 5; import-UX half done in CP-3. Core half: `analyzeSnapshot(snapshot, opts)` in `packages/core/src/analyze-snapshot.ts` (delegates to the existing pipeline through `snapshotToCharModel`; same `Analysis` as `analyzeCharacter` on the reference builds, plus `figures`: each headline number as `pob-export`, `pob-calc` or missing with a reason). Tests `analyze-snapshot.test.ts`; goldens `snapshot-{ninja-default,pob2-own}`; no existing golden changed | core half done; web wiring + CharModel removal open |
| PB-6a | Web wiring: `apps/web` calls `analyzeSnapshot` (character page, `WhatIfPanel`) instead of `pobToCharModel` + `analyzeCharacter`; render `figures` labels | M | PB-6 | Recommended: first, it is the only step that changes what users see. Needs the web gate and e2e; `whatIfModel` still edits a `CharModel` until PB-6b | open |
| PB-6b | Remove `CharModel` for codes: port defence, dps, passives, items, keystones, recommendations to read `PobSnapshot` directly, then delete `snapshotToCharModel` and `model` on `Analysis` | L | PB-6 | One module per PR, goldens unchanged at each step (`sameAsAnalyze` in the snapshot goldens is the guard). poe.ninja path keeps `CharModel` while `NINJA_IMPORT_BLOCKED` stays | open (after PB-6a) |
| PB-6c | Mini-calc `estimate` figures in `Analysis.figures` (today only upgrade cards carry `estimate`) | S | PB-6 | Needs an owner-visible decision on which stats get an estimate row; labelled "≈ est.", never beside a number the code carries | open |
| PB-7 | B7: one-command `pob2:bump`, league-rollover runbook | S | pob2-alignment | Haiku, wave 6; merges first of B7/B8 | done |
| PB-14 | Exact mod tiers from poe.ninja mod ids (`next-analysis.md` §4 row 5); then charm/flask tiers in `packages/data` (row 15, NI1 A3 row 5) | M | Owner queue, answered 2026-12-01 | Owner: "the rest of the recommendations are good" (approves data work, PB-14 first). Use the model's ids, fall back to text matching where an id is missing; 57/59 Yykiuy ids already in `mod-tiers.json`. Generated data only via `npm run build:<name> -w @poe2/data` | tiers by id done (hand-off `modIds` → `analyzeItemByIds`, text fallback; 2026-12-01); charm/flask tiers done (`utility-mods.json`, `UtilityTiers`; 2026-12-01) |

## Standing rules (no work)
- Route, lazy and per-chunk budgets live in `scripts/route-weight.mjs` (source of truth; brotli, first load). It exits 1 when one is over and runs in CI (`ci.yml`). Raise one only on purpose, with the reason in the PR. Any change to home JS reports before and after.
- Perf bar: keep a change only if it saves ≥ 5 % br on its file or route, or removes real runtime work.
- New tokens go in `tokens.css`. Canvas code reads only colours from tokens.
- A bare `.card` outside home needs `data-surface="data"`.
- SB1-1: add a proxy lockfile, `npm ci` and audit only if `services/ninja-proxy` gains runtime deps.


## Parked
| ID | Item | Reopen when |
|---|---|---|
| VR1-3 | Busy-countdown sits inside the collapsed import box | URL import returns (NP1-1): the 21 s backoff runs only on 429/503, which the blocked path never sends |
| RV1-1 | Cloudflare Pages build caching | Owner says go (on hold 2026-11-21). Free, no code |
| RV1-2 | Cloudflare Web Analytics | Owner says go (on hold 2026-11-21). The CSP already allows the beacon |
| RV1-3 | Custom domain | Owner says go (on hold 2026-11-21). The same PR must update the proxy `ALLOWED_ORIGIN`, the OG/sitemap base and `connect-src` |
| GF1-9c | Currency prices from a scheduled poe.ninja snapshot (GF1 item 9, third bullet) | Owner reverses "disregard" (2026-11-21); poe.ninja access (NP1-1) would be needed anyway |

Decided and closed (not work): HSTS preload, CORP and JSON-LD skipped; Dependabot removed on purpose; design, light theme and cursor effects change only with the owner; patch-day / 1.0 data refresh is the owner's; no guessed DPS thresholds. Details of older rows: `archive/REGISTER-CLOSED.md`.
