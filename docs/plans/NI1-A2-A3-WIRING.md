# NI1 phase 2: A2 findings and A3 wiring plan

Status: A2 closed 2026-12-01 from the page report (userscript 1.2.0). Rows 1, 2, 4 and 6 built (owner, 2026-11-30: "Approve rows 1, 2, 4, 6"); rows 3, 5 and 7 stay deferred, not never. Userscript stays 1.2.0 (no 1.2.1: see A2).

## A2: what the capture proved

Two inputs, both the owner's, both on a real character page: the **character sheet** (`Yykiuy-Forbidden_Rites-2026-11-29.md`,
"Save character sheet") and, since 2026-12-01, the **page report** ("Copy page report (structure only, no values)", 1.2.0:
`reportOf`, `page`, `resources[]`, `json[]`, `dom`). The report was saved as `.txt`, not `.md`. It is also the input for
`docs/plans/next-analysis.md`. The earlier readings "inferred from what the sheet omits" are replaced below by what the report shows.

### What the report shows (structure only, placeholders `<account>` / `<character>` kept)

| Field | Reading |
| --- | --- |
| `resources[]` | 222 entries by `initiatorType`: script 169, img 31, fetch 8, xmlhttprequest 7, link 6, css 1. Hosts: `assets.poe.ninja` 148, `web.poecdn.com` 29 (item icons), ads/analytics/consent the rest |
| `resources[]` fetch, same origin | One `/api/` request only: `/api/protected/characters/poe2/profile/characters/<account>/<league>/<character>/model/147`. No history, ladder, builds-search, account-list or `/api/lookup/` request. The `model/147` segment is a single numeric snapshot id, no other `/model/<n>` |
| `resources[]` fetch, other origin | Four `assets.poe.ninja/d/<hash>.json` (static, hashed names, change per deploy). Not same-origin `/api/`, so the userscript does not capture them |
| `json[]` | One entry, the model: `status` ok, `bytes` 522309. `shape` = `type` + `charModel` with the 26 keys A3 already reads (`keystones` is `array(0)`, `lastSeenUtc` is `null`) |
| `dom` | `headingCount` 16, `itemIcons` 115, `tooltipHits` 0, `tooltipLengths` [], `pageTextLength` 4425, `codeBox` true |

The report was taken on a touch device (its own analytics requests carry a mobile user agent), which matters for hover below.

### Candidate table (A2)

Verdict: **confirmed** (in the report), **absent** (the report shows it is not loaded), **new** (in the report, not on the candidate list).

| Candidate | Verdict | Evidence |
| --- | --- | --- |
| Structured item mods (ids), jewels, flasks, charms | **Confirmed** (sheet; shape in report) | `Mod ids (poe.ninja)` on 18 items in the sheet; report `charModel.items` array(15), `jewels` array(3), `flasks` array(5), each entry an object of 2 keys |
| Weapon-set split | **Present, empty for this character** | Report `passiveSelectionSet1/2` = `array(0)` each; `useSecondWeaponSet` boolean |
| Defensive stats and breakdowns | **Confirmed** | Report `defensiveStats` (incl. ward, deflect, max hit per type, EHP), `breakdowns.stats` 38 keys, `breakdowns.sources` array(142) |
| Per-skill DPS | **Confirmed** | Report `skills` array(15) |
| Keystones | **Absent** | Report `keystones` = `array(0)`; the page's "ASCENDANCY & KEYSTONES" heading holds ascendancy notables only |
| Passive counts, quest stats, bonded flag | **Confirmed** | Report `passiveCounts` (4 keys), `questStats` array(13), `enableBondedMods` boolean |
| League, updated, last checked | **Confirmed** | Report `league`, `updatedUtc`, `lastCheckedUtc` strings; `lastSeenUtc` is `null` (rank and last-seen are not there) |
| Character history (other snapshots) | **Absent** | `resources[]`: the only model request is `/model/147`; no other `/model/<n>` and no history request |
| Ladder context (build usage for the skill) | **Absent** | `resources[]`: no builds-search or ladder request |
| Account's other characters | **Absent** | `resources[]`: no list request; `dom.headings` has an "ACCOUNT" label only |
| Lookup dictionaries | **New, unread** | Not `/api/lookup/…`: four `assets.poe.ninja/d/<hash>.json` fetches (`resources[]`). Content is not in `json[]`, so whether they are id-to-name dictionaries is unconfirmed |
| Tooltips | **Absent** | `dom.tooltipHits` 0, `dom.tooltipLengths` [] |
| `itemIcons` | **Confirmed, over-matches** | `dom.itemIcons` 115 against 23 equipment, flask and jewel entries in the model: the selector also catches other icons |
| `tooltipHits` | **Confirmed 0** | `dom.tooltipHits` 0 with `itemIcons` > 0 |
| Page sections | **Confirmed** | `dom.headingCount` 16 (the sheet printed 14 non-empty blocks); `codeBox` true; `pageTextLength` 4425 |
| Other `/api/` resources (`extras.resources`) | **Confirmed empty** | The sheet's inference held: `resources[]` has one same-origin `/api/` request, the model |

### Selector tuning (step 2): decided, drop hover capture

`itemIcons` is 115 and `tooltipHits` is 0, so per the rule above: drop hover capture, do not tune the selector. Reasons:
`charModel.items[].itemData` already carries every mod, id and rune (the sheet proves it), `tooltipLengths` is empty, and
tuning without a DOM sample is the 1.0.x mistake. Caveat: the report came from a touch device, where hover never fires,
so 0 may be partly device-driven. It does not change the answer, because the hover text would repeat the model, but a
desktop re-run is the only way to know the hover itself is dead. Owner queue row NI1-7. No userscript change in this PR.

## A3: what core reads from charModel today

| Field | Read by | State |
| --- | --- | --- |
| `items[].itemData` mods, `mods` ids | `gear/validate`, `gear/audit`, `model/slots`, `gear/tiers` | Read |
| `jewels` | `gear/audit.ts:35` (tiered against base) | Read |
| `flasks` (and charms) | `advice/charm-overkill` only | Thin |
| `skills` | `dps`, `gems`, `analyze` | Read |
| `defensiveStats`, `breakdowns` | `defense`, `model/breakdowns`, `model/attribution` | Read |
| `passiveSelection`, `Set1/2`, `useSecondWeaponSet` | `model/passives`, `model/slots`, `offence/input` | Read |
| `passiveCounts` | `recommend` unspent-anoint rule; `passives.counts` carried | Partly (anoints only) |
| `level`, `class`, `league`, `passiveTreeName` | identity, progress | Read |
| `updatedUtc`, `lastCheckedUtc`, `lastSeenUtc` | `progress` (updated only); excluded from the cache key | Barely |
| `keystones`, `questStats`, `enableBondedMods`, `status` | nothing (`keystones` only lists-checked in `analyze.ts:160`) | **Ignored** |
| `bondedMods` text | `model/slots.ts:110` treats it as a mod group | **Check**: sheet shows bonded runes while `enableBondedMods` is false |
| `extras` (resources, pageText, sections, tooltips) | nothing, by owner decision ("carry only, wire later") | Carried only |

## A3 wiring proposal (best first)

| # | Change | Gain | Size | Notes |
| --- | --- | --- | --- | --- |
| 1 ✅ | **Bonded mods honoured**: read `enableBondedMods`; when false, exclude `bondedMods` from the text mini-calc and Gear fit and say so | Removes a possible over-count (helmet bonded +40 life/+40 mana here) | S | First verify in `slots.ts` / mod pipeline whether they currently count; red test with this character's helmet |
| 2 ✅ | **Freshness**: `updatedUtc` / `lastCheckedUtc` to an "as of" label on the Character tab and a re-import hint when older than the live character | Honest staleness, league-aware wording | S | Copy via `docs/COPY.md`; never call the code stale (code is truth) |
| 3 | **Quest-reward check** from `questStats`: list rewards present vs the act/interlude set for the level | Missing resistances, Spirit, passive-point rewards | M | Needs a reference list of rewards: **Needs-owner (data)**; recommended answer: hand-edit in `apps/web/src/data/` from this sheet's list |
| 4 ✅ | **Passive counts**: unspent points = `passives` − allocated main-tree nodes (113 vs 123 here) and unspent ascendancy points | Unspent-point finding beyond anoints | S | Counts are not `passiveSelection.length` (types.ts note); show as a question, not a defect |
| 5 | **Charms and flasks audit** with mod ids (`FlaskExtraCharges5`, `CharmGainLifeOnUse6`) | Tier-aware flask/charm advice | M | Reuse `gear/audit` tiering; needs charm/flask mod tiers in `packages/data` (**Needs-owner: data**) |
| 6 ✅ | **Name `stat_85`/`stat_87`** (ES recharge/s, recharge-delay reduction) in the breakdown id map | Attribution for recovery stats | S | Page text gives the anchor (353/s); one sample only, so confirm on a second character first |
| 7 | **Extras**: stop carrying `tooltips` (always empty); keep `pageText` and `sections` | Smaller hand-off, nothing lost | S | **Report answers it (2026-12-01).** `tooltips`: drop (`tooltipHits` 0). `pageText`: keep, it is 4425 characters against the 522309-byte model (under 1 %), so dropping saves nothing, and it was the only source that anchored `stat_85` (353 ES recharge/s). `resources`: nothing to carry beyond the model. Needs an Owner queue row (reverses "carry only" for one field): NI1-7 |
Not buildable: history, ladder context and account list (the report shows the page never loads them; they would need poe.ninja requests the page does not make, and `NINJA_IMPORT_BLOCKED` stays). Lookup dictionaries: four static `assets.poe.ninja/d/<hash>.json` files exist but are unread; reading one needs a fetch of its own and a decision on hash-named paths that change per deploy (not planned).

### Built (2026-11-30)

- **1 ✅** Bonded lines reached `EquippedItem.mods` (and so crit, ailment, leech, warning and attribution readers) whatever `enableBondedMods` said; gear fit and the gear audit never read them (they only read structured ids plus implicit, rune and enchant text). `normalizeItems` now counts them only when the flag is `true` (absent counts as off) and keeps the rest in `inactiveMods`; the Gear tab lists them "(inactive)" with the note `BONDED_INACTIVE_NOTE`. Test: `ni1-a3.test.ts` with the Yykiuy helmet.
- **2 ✅** `characterFreshness` (`model/freshness.ts`): "As of <updatedUtc day>, as poe.ninja has it." on Overview, plus a re-import hint when `lastCheckedUtc` is later than `updatedUtc`. A code carries neither time, so it shows nothing. The three timestamps stay out of the cache key (test added).
- **4 ✅** `unspentPointsQuestion` and the `passives-unspent` question: raised only when `passiveCounts` exceeds the allocated nodes (main tree without ascendancy nodes when the tree resolved; ascendancy wheel without its class node). Not raised on this character (123 allocated against 113 counted), when counts are absent, or without a tree for the ascendancy side. The anoint rule counts anoints, not points, so the two do not overlap (tested). Assumption: poe.ninja's ascendancy count excludes the class node; unconfirmed.
- **6 ✅** `STAT_IDS[85]` energy shield recharge rate and `[87]` recharge delay reduction, commented "confirmed on one character". 87's total (base 0, increased 14, total 14) does not follow `base x (1 + inc/100)`, so it is `unverifiedRule`: `verifyTotal` reports it unverifiable and reconcile shows it as given, never as a mismatch. Not added to `ATTRIBUTABLE_STATS`: those must match a defence-summary figure, and recharge has none. Two synthetic reconcile tests used 87 as a stand-in unmapped id and now use 88.

## Tests and docs when approved

Red-then-green per row: `packages/core/test` (cases from this character's decoded sheet, via a trimmed fixture), then
`apps/web/test/ninjaHandoff.test.ts` and `apps/web/e2e/ninja-handoff.spec.ts` only where the hand-off shape changes.
Docs: NI1 phase 2 section, `apps/web/CLAUDE.md` character-import paragraph, `docs/HISTORY.md`.

## Owner queue (recommended answer first)

1. ~~Run "Copy page report"~~ (done 2026-12-01, A2 closed).
2. ~~Approve rows 1, 2, 4, 6 now~~ (done); 3 and 5 are data Needs-owner rows; 7 your call.
3. Userscript parity (blocks the gate): `apps/web/test/handoffTools.test.ts` requires `STAT_NAMES` in `tools/userscript/poe2-companion.user.js` (and its `apps/web/public/tools/` copy) to equal core's `STAT_IDS`. Naming stats 85 and 87 (row 6) makes it fail. Recommended: add `"85": "Energy Shield Recharge Rate"` and `"87": "Recharge Delay Reduction"` to both copies and bump the script version. Not done: you said not to change the userscript.
4. **NI1-7**: userscript 1.2.1 that drops hover capture and stops carrying `tooltips` (row 7, selector tuning). Recommended: yes, and keep `pageText` and `sections`. Needs your Tampermonkey test before it is pushed; not done in this PR. Optional first: run "Copy page report" once on a desktop browser to rule out a touch-only 0.
