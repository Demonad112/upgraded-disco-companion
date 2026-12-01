# Next analysis: coverage plan (PB-8)

Status (2026-12-01): plan complete (`NEXT-USERSCRIPT-AND-ANALYSIS.md` part B, steps 1–4). §4 rows 1, 8, 10, 11 are built and
row 9 is built (PB-15 code half, PB-16 "levels behind"); the rest is not built. §3a keeps the 2026-11-30 poe.ninja gap audit (P0–P3 built). The build order is §4.

Sources walked: `packages/core/src/analyze.ts`, `pob/` (snapshot, analyze gaps, engine, to-model, full-dps, config),
`recommend/`, `gear/audit.ts`, `advice/`, `progress/targets.ts`, and the web tabs in
`apps/web/src/components/character/`. XML shape: both reference codes decoded with core's own `decodePobExport` +
`parseXml`, element and attribute names only (no numbers taken; `decoded.md` stays the number source).

## 1. What the analysis reviews today after a code is pasted

Provenance: `pob-export` = read from the code; `pob-calc` = PoB engine; `estimate` = text mini-calc ("≈ est.");
`ninja` = poe.ninja hand-off only; `missing` = shown with a reason.

| # | Check / finding | Looks at | Where (core) | Code input | Provenance | UI |
|---|---|---|---|---|---|---|
| 1 | Identity (class, ascendancy, level, tree version) | Build/Spec attrs | `analyze.ts:434`, `pob/to-model.ts` | `Build@className,ascendClassName,level`, `Spec@treeVersion` | pob-export | Overview header, Sheet |
| 2 | Defence summary (life, ES, mana, armour, evasion, resists, max hit, EHP, spirit) | PlayerStat | `defense/index.ts` via `analyze.ts:377` | `PlayerStat` | pob-export (missing when absent, CA2) | `DefenceTab`, `DefensePanel` |
| 3 | Implied resistances from max hit | max hit vs pool | `defense/implied.ts:63` | `PlayerStat` | estimate | `DefensePanel` |
| 4 | What-if defence | overrides on the summary | `defense/whatif.ts:23` | — | estimate | `WhatIfPanel` (Defence) |
| 5 | Ailment immunities | item + node text | `defense/ailments.ts`, `analyze.ts:448` | `Item` text, `Spec@nodes` | pob-export | `CharacterNotes` (Advanced), defence checklist |
| 6 | Main-skill DPS | PlayerStat totals, main group | `dps/index.ts`, `analyze.ts:378`, `pob/main-skill.ts` | `Build@mainSocketGroup`, `Skill@mainActiveSkill`, `PlayerStat` | pob-export | `DamageTab` |
| 7 | Full DPS rows per group | `<FullDPSSkill>` + `includeInFullDPS` | `pob/full-dps.ts` | `FullDPSSkill@stat,value,source,skillPart` | pob-export | `DamageTab`, Sheet |
| 8 | Other groups' damage, damage splits | engine run | `pob/engine.ts` | whole code | pob-calc | `DamageTab`, `EngineStatus` |
| 9 | Skills with no row | text mini-calc | `offence/` | gems, items, tree | estimate | `DamageEstimates` |
| 10 | Support link check | supports vs skill types | `gems/link-check.ts:26` | `Gem@gemId,skillId,enabled` | pob-export + catalog | `DamageEstimates` |
| 11 | Config the numbers assume | ConfigSet inputs, Calcs inputs | `pob/config.ts:174` | `Config@activeConfigSet`, `ConfigSet>Input/Placeholder`, `Calcs>Input` | pob-export | `DamageTab`, `DpsMatrix` |
| 12 | Passive allocation, weapon-set split | Spec nodes | `model/passives`, `analyze.ts:382`, `pob/snapshot.ts:410` | `Spec@nodes`, `WeaponSet1/2@nodes` | pob-export | Sheet, Advanced |
| 13 | Tree version check | allocated vs tree data | `analyze.ts:393` | `Spec@nodes,treeVersion` | pob-export | `CouldntCheck` |
| 14 | Keystone effects | resolved keystones | `keystones/index.ts`, `analyze.ts:396` | `Spec@nodes` | pob-export (trusted only when tree `current`) | Advanced |
| 15 | Items and mod tiers | item text, ModRange | `pob/items.ts`, `gear/tiers.ts`, `analyze.ts:383` | `Item` text, `ModRange@id,range`, `ItemSet>Slot`, `Sockets` | pob-export (tier by text match) | `GearTab` |
| 16 | Inactive weapon set | set-2 slots, groups | `analyze.ts:446` | `Items@useSecondWeaponSet`, `Slot@active` | pob-export | `CharacterNotes` |
| 17 | Breakdowns from code lines | item/passive/quest/base lines | `pob/code-breakdowns.ts` | items, tree, level | pob-export (tree data needed) | Advanced, Sheet "Why this number" |
| 18 | Attribution (what each item holds up) | breakdowns | `model/attribution`, `analyze.ts:450` | as 17 | pob-export | `GearTab`, `EasyWins`, Advanced |
| 19 | Reconciliation (code vs own calc) | PlayerStat vs computed | `reconcile/index.ts`, `analyze.ts:412` | `PlayerStat` | pob-export vs estimate | `DamageTab`, Advanced |
| 20 | Recommendations: `res-<type>-under-cap`, `res-chaos-under-cap`, `one-shot-<type>`, `one-shot-chaos`, `armour-negligible`, `armour-hit-size`, `anoint-unused`, `weapon-ilvl-lag`, `weapon-set-idle`, `empty-rune-sockets-<slot>`, `dps-missing`, `unmapped-stat-ids`, `no-pob-export`, `passives-unspent` | defence, items, passives | `recommend/index.ts:112–693` | PlayerStat, items, Spec | pob-export | `CharacterResults`, `EasyWins` |
| 21 | Offence recs: `dps-accuracy`, `dps-crit-uninvested`, `dps-dot-dominant` | main skill | `recommend/offence.ts:189,285,331` | PlayerStat, gems | pob-export | same |
| 22 | Gear recs: `gear-open-affixes`, `gear-dead-stat` | item mods vs archetype | `recommend/gear.ts:211,332` | items | pob-export | `GearTab` |
| 23 | Gear fit per item | tiers vs base ceiling | `gear/fit.ts`, `analyze.ts:455` | items | pob-export + data | `GearFitReadout` |
| 24 | Character audit: jewels, empty sockets, soul-core limits/changes, gem quality, attribute headroom, spirit | items, PlayerStat | `gear/audit.ts:463` | items, `Gem@quality,level`, `PlayerStat@Spirit,SpiritUnreserved,Str/Dex/Int` | pob-export | `AuditPanel` (Advanced) |
| 25 | Stat swaps and gear review | items vs sheet | `advice/swaps.ts:67`, `advice/gear-review.ts:43` | items | pob-export | `useGearReview` (Gear) |
| 26 | Assessment / build score | defence and damage axes | `score/`, `analyze.ts:464` | all above | pob-export | `BuildScore`, `Showcase` |
| 27 | Build summary, next steps | assessment | `advice/build-summary.ts:25,50` | — | derived | `Showcase`, `CharacterResults` |
| 28 | Character outline (poe.ninja sections) | snapshot | `outline/build.ts` | snapshot | pob-export (+ ninja fill) | `SheetTab`, Compare |
| 29 | Compare with another code | two outlines | `apps/web/src/lib/outlineDiff.ts:26` | two codes | pob-export | Sheet "Compare with another build" (`CharacterSheet.tsx:393`) |
| 30 | Targets and readiness | analysis fields | `progress/targets.ts:64–116`, `progress/readiness.ts:54` | life, ES, pool, 4 resists, lowest max hit, block, evade, DPS, level | pob-export | `ProgressTab`, `TargetsCard`, `ReadinessPanel` |
| 31 | Freshness "as of" | `updatedUtc` | `model/freshness.ts` | none (code carries no time) | ninja | `FreshnessLine` |
| 32 | Card warnings (mods, supports) | text | `warnings/index.ts`, `upgrade/warn.ts` | items, gems | pob-export | upgrade cards |

### 1b. `sourceGaps` for a pasted code (`pob/analyze.ts:115–139`)

| Gap | When | Reason shown |
|---|---|---|
| Per-skill damage | engine did not run | the code carries the selected skill and the N Full DPS rows only |
| Gear findings and trade searches | no items / unmapped slot / text-only lines | no items in the active set; slot has no poe.ninja slot; N lines matched no single mod, so no tier |
| Stat attribution | no tree data, or lines don't reproduce PoB's total | needs per-stat breakdowns / named stats don't add up, so no item is credited |
| Ward | `Ward` absent | not among exported PlayerStat values |
| Block chance | `BlockChance` and `EffectiveBlockChance` absent | not exported |
| Raised maximum resistances | no max stated, over-cap 0 | cap assumed at the game default |

## 2. What a PoB2 code carries that is not reviewed

Elements in both reference codes (`FullDPSSkill`, `TradeSearchWeights` only in `pob2-own`; no `<MinionStat>` in either).

| Element / attribute | State | Note |
|---|---|---|
| `Build@className,ascendClassName,level,mainSocketGroup,targetVersion` | read | |
| `Build@characterLevelAutoMode,viewMode` | unread | UI state |
| `Build>PlayerStat` | read | 214 rows across both codes |
| `Build>FullDPSSkill` | read | per-group rows (`pob/full-dps.ts`) |
| `Build>MinionStat` | **parsed, not reviewed** | `analysis.pobMinionStats` is filled (`analyze.ts:358`) and no UI or check reads it |
| `Build>Buffs@buffList,combatList,curseList` | parsed, not reviewed | no consumer outside `snapshot.ts` |
| `Build>TimelessData` | unread | timeless jewel search state |
| `Calcs>Input` | read (`pob/config.ts:174`) | |
| `Calcs>Section` | unread | UI collapse state |
| `Config@activeConfigSet`, `ConfigSet>Input/Placeholder` | read | only the active set; other config sets are not compared |
| `Import@lastRealm,lastLeague,lastCharacterHash,exportParty` | **unread** | league and character hash: freshness/league label for a pasted code |
| `Items@activeItemSet,useSecondWeaponSet`, `Item`, `ModRange`, `ItemSet>Slot` | read | only the active item set; other item sets unread |
| `ItemSet>SocketIdURL`, `Slot@itemPbURL` | unread | links only |
| `Items>TradeSearchWeights` | unread | the user's own trade weights: could seed "Find on trade" |
| `Notes` | parsed, not reviewed | build notes never shown |
| `Party` | unread | |
| `Skills@activeSkillSet` | read | other skill sets: `pobSkillGroups` lists both |
| `Skills@defaultGemLevel,defaultGemQuality,show*,sort*` | unread | UI defaults |
| `Skill@enabled,includeInFullDPS,label,mainActiveSkill,source,slot` | read | |
| `Gem@gemId,skillId,level,quality,enabled,count,variantId` | read | |
| `Gem@corrupted,corruptLevel,enableGlobal1/2,statSetIndex*` | **unread** | corrupted gem levels; alt stat sets |
| `Tree>Spec@nodes,classId,ascendClassId,treeVersion,masteryEffects` | read | |
| `Spec@secondaryAscendClassId,ascendancyInternalId,classInternalId` | unread | |
| `Spec>Sockets>Socket` | read (jewel sockets) | |
| `Spec>Overrides>AttributeOverride@str/dex/intNodes` | **unread** | attribute-node choices: which +attribute picks were taken |
| `Spec>URL`, `TreeView` | unread | links / view state |

Expected unread areas, confirmed or struck:

| Area | Verdict |
|---|---|
| `<FullDPSSkill>` | struck: read |
| `<MinionStat>` | confirmed: parsed, never reviewed or shown |
| Config sets and inputs | partly: active set read; other sets unread |
| Item sets | confirmed: inactive item sets unread |
| Jewel sockets | struck: read (`gear/audit.ts:34`) |
| Flasks and charms | confirmed thin: listed only; `findCharmOverkill` (`advice/charm-overkill.ts:30`) is exported but **never called** |
| Gem levels/quality vs character level | partly: quality audited (`gear/audit.ts:128`); level vs character level, corrupted levels not |
| Support gem fit and conflicts | struck: `gems/link-check.ts` |
| Spirit reservation | struck: `auditSpirit` (total, reserved, unreserved) |
| Rune sockets and soul cores | struck: empty-socket rec, soul-core limit/change audit |
| Ascendancy and attribute-node choices | confirmed: `AttributeOverride` unread |
| Unspent passive points | partly: ninja path only (`passives-unspent`); a code carries no point total |
| Unmet requirements | partly: attribute headroom audited; per-item level/attribute requirement not checked |
| Notes | confirmed: parsed, not shown |
| Tree version | struck: read, checked |

Derived checks the read values allow but nothing reviews:

| Check | Inputs already read | Note |
|---|---|---|
| Mana sustain (cost/s vs regen) | PlayerStat mana, regen, skill cost (`outline/build.ts` reads cost) | no finding raised |
| Life/ES recovery sustain (leech, regen, recoup vs max hit) | PlayerStat | parsed in offence, no defence finding |
| Stun threshold / heavy stun | PlayerStat | stun appears only as an ailment immunity |
| Ailment thresholds (freeze/shock buildup) | PlayerStat | none |
| DoT vs hit balance for defence (degen taken) | PlayerStat | `dps-dot-dominant` covers offence only |
| Minion survivability | `MinionStat` | blocked by row above |
| Tree suggestions per stat | tree data | `suggestNodesForStat` (`tree/suggest.ts:92`) exported, **never called** |

## 3. What userscript extras add (Part A)

Hand-off fields available today (userscript 1.2.0; A2 evidence in `NI1-A2-A3-WIRING.md`). The page report (A2) is
still missing, so history, ladder context, account list and lookup dictionaries stay out until it shows them.

| Extra | Unlocks | State |
|---|---|---|
| Structured mod ids on 18 items | exact tiers (PB-14), charm/flask tiers (A3 row 5) | ids used on the hand-off path; Sheet joins by text |
| `questStats` | quest-reward gap (PB-13) | Needs-owner data |
| `passiveCounts` | unspent points | built (A3 row 4) |
| `enableBondedMods` | bonded-mod over-count | built (A3 row 1) |
| `updatedUtc`, `lastCheckedUtc` | freshness | built (A3 row 2) |
| `defensiveStats` Ward, ES recharge, deflect, max resists | fills `sourceGaps` Ward / raised max resist | built (§3a row 1) |
| Per-skill stats | per-group stats without the engine | built (§3a row 2) |
| Chakra runes / Runic Meridians | gear completeness | waits on the raw `itemSlot` from a fresh hand-off |
| `extras.pageText/tooltips` | nothing beyond charModel | carry-only (owner); A3 row 7 proposes dropping them |

### 3a. 2026-11-30 poe.ninja gap audit (kept)


Root gap found: `buildCharacterOutline` reads only the PoB code, and before this session a poe.ninja hand-off never reached the Sheet at all ("needs code"). Now the hand-off's code feeds the Sheet and `buildNinjaFill(charModel)` (`packages/core/src/outline/ninja-fill.ts`) supplies rows the code cannot carry. The code always wins; with no model the rows say "missing" with the old reasons. Provenance `ninja` shows as "observed"; `pob-calc` where PoB calc produced the split.

#### Gap table (capture: Yykiuy, Martial Artist L90, Forbidden Rites, 2026-11-30)

| # | Data in the poe.ninja model | Sheet before | State now |
|---|---|---|---|
| 1 | Ward 854, ES recharge 353/s, recharge delay (4 s ÷ (1 + stat 87) = 3.51 s), item rarity 15%, deflect effect 40%, max resists F75/C80/L76/Ch75, account, league, last fetched, name | missing | **Built** (P1) |
| 2 | Per-skill uses/s, crit, multiplier, hit chance, AoE, hit and DoT split (Hollow Resonance L44/C32/P17/F7) | damage mix missing; no per-group stats | **Built** (P2): main-skill `damageMix`, per-group `stats` |
| 3 | Chakra runes, Runic Meridians | not shown | **Verified, not wired**: the reference code (Storm Wave) has none and Yykiuy's own code has no Chakra/Meridian items, so they are ninja-only. Wiring needs the raw `itemSlot` of those entries in `charModel.items`, which no capture shows. Next: read it from a fresh hand-off |
| 4 | Quest rewards the character has taken vs the full reward list | compared for a PoB code (`config.questGaps`, Sheet "Quest rewards not taken"); `questStats` (ninja, dormant) not used | done (PB-13, 2026-12-01) |
| 5 | Exact tiers from poe.ninja mod ids | text-matched tiers (4 of 9 rares carry a wrong-class id, PB-12) | **Built** (PB-14): a hand-off's `modIds` tier lines by id; text match is the fallback |
| 6 | Flask and charm sustain (uptime from charges, duration) | listed only | Not started |
| 7 | Passive node names (`passiveSelectionSet`, keystones) | Attribution shows ids | Not started |

#### Ranking

1. Sheet fills code-absent rows from the ninja model (done).
2. Per-skill stats and `damageMix` (done).
3. Chakra runes / Runic Meridians: verify, then wire (verified; wiring waits on the slot id).
4. Quest-reward gap check from `vendor/pob2` `QuestRewards.lua` (Needs-owner data).
5. Exact tiers from poe.ninja mod ids (Needs-owner data).
6. Flask / charm sustain.
7. Passive node names in Attribution.

Not recommended: wiring `extras` page text and tooltips (owner said "carry only"); changing the userscript.

#### Deviations to know

- `DamageEstimates` now also runs for poe.ninja hand-offs (it takes the code as the baseline).
- The ES delay base (4 s) is verified on this one capture only.
- This capture is the A2 input for `docs/plans/NI1-A2-A3-WIRING.md`.

## 4. Merged: what could be reviewed but isn't, best first

Order = value to the recommendations list (a new finding the user can act on beats a new readout), then effort.

| # | Item | Source | What the user gets | Effort | Risk | Depends on | Needs owner |
|---|---|---|---|---|---|---|---|
| 1 | **Built (PB-15)**: wire `findCharmOverkill` into recommendations | code + ninja | "charm resist is wasted, swap the charm mod" | S | low: code exists and is tested | none | no |
| 2 | Mana sustain finding (cost/s vs regen + leech) | code | "you run out of mana in N s of casting" | M | config-dependent (buff mode); label with `pobConfig` | 11 in §1 | no |
| 3 | Recovery vs max hit (life/ES regen, leech, recoup) | code | "you recover X% of your pool per second" | M | thresholds new: copy needs `docs/COPY.md` | none | thresholds: no (new rule, no existing threshold lowered) |
| 4 | Show `MinionStat` and minion damage/life | code | minion builds get a Damage and Defence view at all | M | none for the reference codes (no minion); need a minion fixture | a minion PoB code | **yes (data)**: a minion reference code is a new fixture |
| 5 | Exact tiers from mod ids | ninja | right tiers on 4/9 rares that text-match wrongly | M | ids vs `mod-tiers.json` 57/59 match | PB-14 | **yes (PB-14)** |
| 6 | Quest-reward gap | ninja | "you skipped +10% cold res from Act 2" | M | needs reward list | PB-13 | **yes (PB-13)** |
| 7 | Stun threshold / heavy stun check | code | "heavy stun threshold below a boss slam" | M | game rules for 0.5 must be confirmed in `vendor/pob2` | none | no |
| 8 | **Built (PB-15)**: per-item requirement check | code | "item X needs 120 Int, you have 98" | S | bases data has requirements | none | no |
| 9 | **Built (PB-15, PB-16)**: gem level vs character level, corrupted levels, levels behind | code | "Skill gem 3 levels behind what your level allows" | S | `Gem@corruptLevel`; `levelRequirement` from `skill-levels.json` | none | no |
| 10 | **Built (PB-15)**: `Import@lastLeague` freshness/league for a pasted code | code | league label on a pasted code (never "stale", code is truth) | S | none | none | no |
| 11 | **Built (PB-15)**: build notes shown in Sheet | code | author's notes beside the analysis | S | user text: render as text, no HTML | none | no |
| 12 | `TradeSearchWeights` seeds "Find on trade" | code | trade search uses the user's own weights | M | weights map to trade ids | B4-1 | **yes (data)**, with B4-1 |
| 13 | Attribute-node choices (`AttributeOverride`) | code | which +attribute picks were taken, swaps that free a requirement | M | node data | 8 | no |
| 14 | Other item/config/skill sets compared | code | "your set 2 has 20% more DPS" style notes | L | engine needed per set | engine | no |
| 15 | Flask/charm tiers and sustain | ninja (ids) + code | tier-aware flask/charm advice, uptime | M | charm/flask tiers in `packages/data` | A3 row 5 | **yes (data)**; tiers **built** (PB-14, Sheet lines); sustain/advice not started |
| 16 | Tree suggestions per stat (`suggestNodesForStat`) | code + tree | "take node N for +X% fire res" | M | built but untested on real trees | tree data | design: **yes** if it adds a new UI section (`apps/web/CLAUDE.md`) |
| 17 | Passive node names in Attribution | ninja/code + tree | names instead of ids | S | none | tree data | no |
| 18 | Chakra runes / Runic Meridians | ninja | complete gear list | S | slot id unknown: the 2026-12-01 page report is structure only (`charModel.items` array(15) of 2-key objects, no values), so it cannot show a slot id; the page has a "RUNES" section (`dom.headings`) | a fresh hand-off, or the character sheet's item list | no |
| 19 | History, ladder context, account list | ninja | progress over time, popular picks | L | **absent on a real page** (2026-12-01 report: the only `/api/` request is `/model/147`; no history, ladder, builds-search or list request) | none: do not build; history stays the Checklist's own progress export | no (not buildable) |
| 20 | Drop `tooltips` (not `pageText`) from the hand-off | userscript | smaller hand-off | S | report: `tooltipHits` 0; `pageText` is 4425 chars, under 1 % of the model, so keep it | owner (NI1-7) | **yes** (A3 row 7) |

Why this order: 1 is a dead-code wire-up with a finished test; 2–3 add the two sustain questions every build asks and
use values the code already carries; 4 opens a whole build type; 5–6 are queued owner data; the rest are readouts or
depend on data not yet confirmed.

PB-15 built rows 1, 8, 10, 11 and the code-only half of row 9 (2026-12-01):

- Row 1: `charmOverkillRule` in `recommend/index.ts` (ids `charm-overkill-N`, from the code's `flasks`).
- Row 8: `gear/requirements.ts`: a base's level and Str/Dex/Int against the code's `Str`/`Dex`/`Int` and level. Findings
  `item-req-<slot>-<kind>` and the Detail checks list "Items you cannot equip". Silent for an unknown base, an item that
  changes its own requirements, or the inactive weapon set. Needs `AnalyzeOptions.bases` (the web page loads `bases.json`).
- Row 9: `gear/gem-levels.ts` reads `Gem@corruptLevel` (PoB calculates at `level + corruptLevel`) and lists corrupted gems and
  gems above the character's level (Detail checks, "Gem levels").
- Row 9, PB-16 (2026-12-01): `skill-levels.json` keeps PoB's `levelRequirement` as the 5th entry of each level row.
  `auditGemLevels` adds `levelsBehind` (shown level vs the highest level the character level allows, capped at 20: PoB's
  table runs to 40 for item-granted levels) with provenance `pob-export`. It covers the 125 attack skills; every other
  gem (spells, supports) is listed under "not checked", never guessed. Needs `AnalyzeOptions.gemLevelRequirements`.
- Row 10: the Sheet's League row reads `Import@lastLeague` (label "League (last import)", `pob-export`); a code without
  it still lists League as missing. The code is never called stale.
- Row 11: `outline.notes` (`<Notes>` verbatim) shows in a "Build notes" group on the Sheet as a text node. The Markdown and HTML
  downloads do not carry it yet.
