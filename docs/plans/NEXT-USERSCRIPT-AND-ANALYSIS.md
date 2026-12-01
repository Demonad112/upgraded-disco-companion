# Next chat: userscript enrichment + analysis coverage plan

Owner, 2026-11-30: "build a prompt for fine tuning this tampermonkey script to gain more info then just the POB2 code
and detail out what else could be fetched. Also have the prompt for the next chats plan to review what the character
analysis currently reviews in these codes and list everything, then list everything it could review and go into that
isn't listed after the code is inputted and include that into the plan."

Same day, the PoB comparison plan (`pob-character-analysis.md`, `scripts/pob-sheet.mjs`, owner steps 11 and 15) was
removed (owner: "Disregard and remove the POB character analysis plan and anything similar. And keep this how this is
currently set"). Don't bring back a PoB2-MCP comparison run.

Part A status, 2026-11-30: userscript 1.2.0 built (`NI1-NINJA-HANDOFF.md` phase 2): generic capture of every
page-loaded `/api/` JSON, page text and tooltips as hand-off `extras`, Save character sheet, Copy page report (step
A1). Owner tested it on a real character page the same day ("the report as it worked", #285). A3 rows 1, 2, 4, 6 built (`NI1-A2-A3-WIRING.md`); rows 3, 5, 7 wait on the owner (PB-13, data, NI1-7).

Part A status, 2026-12-01: A2 closed from the real "Copy page report" (`NI1-A2-A3-WIRING.md`). The page loads one `/api/` request, the model; history, ladder context and account list are absent, tooltips are 0 of 115 icons, four static `assets.poe.ninja/d/<hash>.json` files are new and unread. Nothing further is buildable in Part A except the userscript 1.2.1 in NI1-7 (owner Tampermonkey test).

Part B status, 2026-12-01: done, `docs/plans/next-analysis.md` §1–4 (PB-8 closed; build follow-up PB-15).

Paste everything inside the fence into a new session on this repo.

````text
Two parts. Part A builds, Part B is a plan only (stop after writing it). Read CLAUDE.md, apps/web/CLAUDE.md and
docs/plans/NI1-NINJA-HANDOFF.md first. Don't change what the site shows today except where Part A says so.

## Part A: the poe.ninja userscript hands over more than the PoB code

Today (tools/userscript/poe2-companion.user.js 1.1.0, owner-tested 2026-11-30) the script hands over
{v:1, code, charModel?, url, at}. charModel comes only if the page's own /model/<n> request is found in Resource
Timing and the same-origin refetch works; otherwise only the code box. apps/web/src/lib/ninjaHandoff.ts validates it.

Goal: hand over everything useful the character page already loaded, so the analysis gets data a PoB code does not
carry.

Rules:
- Read only what the page itself loaded or shows (Resource Timing entries, same-origin refetch in the page, DOM). Never
  guess API paths: 1.0.x guessed and got 404 (the API moved under /api/protected/ on 2026-11-18). Never send anything
  to a server; never replay cookies outside the browser.
- Backwards compatible: v:1 hand-offs keep working. New fields are optional and each is validated on its own; a bad
  extra is dropped, never fails the whole hand-off. Bump the handoff version only if the shape needs it.
- Size: GM storage and localStorage are ~5 MB. Cap the payload, drop the largest optional fields first, and say so.
- Red-then-green in apps/web/test/handoffTools.test.ts and test/ninjaHandoff.test.ts. Stubs must model the real page
  (what it loads, what is refused), not answer any URL; that mistake hid the 1.0.1 bug.
- The owner tests the script in Tampermonkey before anything is pushed: put the built script in the scratchpad and send
  it with SendUserFile, wait for "that worked", then commit, push and open a draft PR.

Step A1, discovery (you can't open poe.ninja from the cloud: Cloudflare challenge). Add a "Copy page report" action to
the userscript menu (GM_registerMenuCommand) that copies a JSON report to the clipboard:
every resource the page loaded (URL with account/character names replaced by placeholders, initiatorType,
transferSize), and for each same-origin JSON response its top-level keys, array lengths and one level of nested keys.
No values. Send the script to the owner, ask them to run it on one of their character pages and paste the report back.

Step A2, pick fields from the report. Candidates to look for (confirm each in the report; drop what isn't there):

| Candidate | Where it may come from | What the analysis gains |
|---|---|---|
| Structured item mods (mod ids, tiers, rolls), jewels, flasks/charms | charModel.items / jewels / flasks | Exact mod ids and tiers instead of matching the code's item text (gear/text-mods, PB-5): sharper Gear fit, "Worth replacing" and trade links; jewels and charms the code path skips |
| Weapon-set passive split | charModel.passiveSelectionSet1/2, useSecondWeaponSet | Correct live vs inactive tree; removes the weapon-set gap |
| poe.ninja's own defensive stats and breakdowns | charModel.defensiveStats / breakdowns | Block, ward, movement speed and other values the code's PlayerStat lacks; cross-check against PoB's numbers |
| Per-skill DPS as poe.ninja shows it | charModel.skills | Per-skill damage when the PoB engine can't run (iOS, low-memory phones) |
| Keystones, passive counts, quest stats, bonded mods | charModel.keystones / passiveCounts / questStats / enableBondedMods | Unspent points, missing quest rewards (resistances, spirit, passive points) |
| Character history (other snapshot versions) | other /model/<n> requests or a history request the page made | Progress over time without manual re-imports |
| Ladder context: build usage for this class/skill | a builds search request, only if the page loaded it | Popular items/supports/keystones for the same skill (the blocked ladder grade, NP1) |
| Account's other characters | the profile page's character list | Pick a character to hand over from one page |
| League, rank, last seen, updated time | charModel fields or DOM | Freshness label, league-aware advice |
| poe.ninja lookup dictionaries | /api/lookup/... (not protected) | Names for ids in the above |

Step A3, build: read the chosen fields, extend ninjaHandoff.ts validation and the import path so they reach the
analysis (core already reads charModel; check what it ignores), update the help panel text only if use changes, docs
(NI1 plan phase 2, apps/web/CLAUDE.md character import paragraph), HISTORY. npm run gate, then e2e for
apps/web/e2e/ninja-handoff.spec.ts.

## Part B: plan only, analysis coverage (this is register row PB-8; write docs/plans/next-analysis.md)

1. Everything the analysis reviews today after a code is pasted. Walk packages/core/src/analyze.ts (Analysis:
   identity, source, sourceGaps, engine, defense, dps, passives, items, inactiveSet, ailments, pobSkillGroups,
   breakdowns, attribution, keystones, treeCheck, recommendations, gearFit, assessment, reconciliation, pobStats) and
   packages/core/src/pob/ (export.ts, to-model.ts, analyze.ts gaps, engine.ts), plus progress/targets.ts. One table
   row per check or finding: name, what it looks at, file:line, input fields from the code, provenance
   (pob-export / pob-calc / estimate / missing), where it shows in the UI (apps/web/src/components/character/tabs/).
   Include every sourceGaps entry and its reason.

2. Everything in a PoB2 code that is not reviewed. Decode the reference codes (packages/core/test/reference/,
   skill reference-build; don't decode a code by hand again) and list every XML element and attribute, marking read /
   unread. Expected unread areas to confirm or strike: <FullDPSSkill>, <MinionStat>, config sets and inputs, item sets,
   jewel sockets, flasks and charms, gem levels/quality vs character level, support gem fit and conflicts, spirit
   reservation, rune sockets and soul cores, ascendancy and attribute-node choices, unspent passive points, unmet
   requirements, notes, tree version. Also derived checks the read values allow but nothing reviews (examples:
   stun and ailment thresholds, recoup/leech/regen sustain, mana sustain, accuracy, DoT vs hit balance, minion
   survivability).

3. Everything the userscript extras from Part A would add (structured mods, history, ladder context, ...), each tied
   to the checks it unlocks.

4. One merged table of what could be reviewed but isn't: item, source (code / PoB engine / userscript), what the user
   gets, effort S/M/L, risk, dependencies. Order by value to the recommendations, best first, with the reason.
   Mark anything that is a Needs-owner kind (docs/SESSION-PROTOCOL.md).

5. Stop after the plan. Add the plan to docs/remaining/REMAINING-WORK.md (PB-8 row) and open a draft PR with only the
   docs. Closeout: each part done/partial/not done with evidence.
````
