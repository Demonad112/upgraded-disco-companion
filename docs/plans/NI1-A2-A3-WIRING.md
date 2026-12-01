# NI1 phase 2: A2 findings and A3 wiring plan

Status: rows 1, 2, 4 and 6 built (owner, 2026-11-30: "Approve rows 1, 2, 4, 6"); rows 3, 5 and 7 stay deferred, not never. Userscript stays 1.2.0 (no 1.2.1: see A2).

## A2: what the capture proved

This Yykiuy capture is also the input for `docs/plans/next-analysis.md` (what the Sheet now reads from it).

Input was the owner's **character sheet** (`Yykiuy-Forbidden_Rites-2026-11-29.md`, "Save character sheet", 1.2.0), not the
"Copy page report" JSON. The report (resource URLs, JSON shapes, `stats.headings/itemIcons/tooltipHits`) is still missing,
so everything about `/api/` resources and DOM counts below is **inferred from what the sheet omits**, not read.

| Evidence in the sheet | Reading |
| --- | --- |
| Model request found and refetched; every charModel table present | Model request path works on a real page (confirmed) |
| No "Other poe.ninja data the page loaded" section (`resourcesList` prints only a non-empty list) | `extras.resources` was empty: the page made no other same-origin `/api/` JSON besides the model (event streams and other characters' models are excluded by design). Inferred, unconfirmed until the report |
| No "Item tooltips as poe.ninja shows them" section | `tooltipHits` = 0: hover capture read nothing (inferred) |
| 14 "Page sections as shown", all short | Heading capture works; the blocks hold only what charModel already carries, plus the items below |

### Candidate table (A2)

| Candidate | Verdict | Evidence |
| --- | --- | --- |
| Structured item mods (ids), jewels, flasks, charms | **Confirmed** | `Mod ids (poe.ninja)` on 18 items: weapons, helmet, jewels 1-3, flasks, charms. Tiers via ids; runes and soul cores as `runeMods`; "Chakra" rune items listed |
| Weapon-set split | **Present, empty for this character** | `passiveSelectionSet1/2` = 0 nodes each, live set 1, set-2 weapon listed as inactive |
| Defensive stats and breakdowns | **Confirmed** | Ward, deflection, max hit per type, EHP, lowest max hit, per-stat sources; unnamed `stat_85` (353 = ES recharge/s on the page) and `stat_87` |
| Per-skill DPS | **Confirmed** | 15 skills with hit/DoT DPS, uses/s, crit, damage split. Supports all show "level 0": poe.ninja gives no support level |
| Keystones, passive counts, quest stats, bonded flag | **Counts, quests, flag confirmed; keystone list absent** | `passiveCounts` (113/8/0/1), `questStats` array (Spirit +100, +15% resists, life/mana), `enableBondedMods: false`. The sheet has no keystone list and "ASCENDANCY & KEYSTONES" holds only ascendancy notables |
| League, updated, last checked | **Confirmed** | `updatedUtc` 2026-11-28, `lastCheckedUtc` 2026-11-30, league "Forbidden Rites", tree `PassiveTree-0.5` |
| Character history, ladder context, account's other characters, lookup dictionaries | **Absent (inferred)** | No extra resources loaded on this page. Confirm with the page report; do not guess paths |

### Selector tuning (step 2): not done

No counts, no DOM sample: tuning now would be the 1.0.x mistake again. The tooltip hover is also redundant, since
`charModel.items[].itemData` already carries every mod, id and rune. Recommend (owner call, it changes what is carried):
leave 1.2.0 as is, get the page report, and if `itemIcons` > 0 with `tooltipHits` = 0 drop hover capture rather than tune it.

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
| 7 | **Extras**: stop carrying `pageText` and `tooltips` (redundant with charModel, largest payload); keep `resources` for history and ladder if the report shows any | Smaller hand-off, nothing lost | S | Owner call; reverses "carry only" for two fields. **2026-12-01: keep carrying both for now; decide after the A2 page report shows whether anything reads them** (owner: "the rest of the recommendations are good") |

Out of scope until the page report shows the data exists: history, ladder context, account list, lookup dictionaries.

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

1. Run "Copy page report" on the same page and paste the JSON: needed to close A2.
2. ~~Approve rows 1, 2, 4, 6 now~~ (done); 3 and 5 are data Needs-owner rows; 7 your call.
3. Userscript parity (blocks the gate): `apps/web/test/handoffTools.test.ts` requires `STAT_NAMES` in `tools/userscript/poe2-companion.user.js` (and its `apps/web/public/tools/` copy) to equal core's `STAT_IDS`. Naming stats 85 and 87 (row 6) makes it fail. Recommended: add `"85": "Energy Shield Recharge Rate"` and `"87": "Recharge Delay Reduction"` to both copies and bump the script version. Not done: you said not to change the userscript.
