# Next analysis: gap audit (PB-8)

Status: P0–P3 of the 2026-11-30 session built where noted; rows 4–7 wait for the owner or a later session.

## poe.ninja-only data

Root gap found: `buildCharacterOutline` reads only the PoB code, and before this session a poe.ninja hand-off never reached the Sheet at all ("needs code"). Now the hand-off's code feeds the Sheet and `buildNinjaFill(charModel)` (`packages/core/src/outline/ninja-fill.ts`) supplies rows the code cannot carry. The code always wins; with no model the rows say "missing" with the old reasons. Provenance `ninja` shows as "observed"; `pob-calc` where PoB calc produced the split.

### Gap table (capture: Yykiuy, Martial Artist L90, Forbidden Rites, 2026-11-30)

| # | Data in the poe.ninja model | Sheet before | State now |
|---|---|---|---|
| 1 | Ward 854, ES recharge 353/s, recharge delay (4 s ÷ (1 + stat 87) = 3.51 s), item rarity 15%, deflect effect 40%, max resists F75/C80/L76/Ch75, account, league, last fetched, name | missing | **Built** (P1) |
| 2 | Per-skill uses/s, crit, multiplier, hit chance, AoE, hit and DoT split (Hollow Resonance L44/C32/P17/F7) | damage mix missing; no per-group stats | **Built** (P2): main-skill `damageMix`, per-group `stats` |
| 3 | Chakra runes, Runic Meridians | not shown | **Verified, not wired**: the reference code (Storm Wave) has none and Yykiuy's own code has no Chakra/Meridian items, so they are ninja-only. Wiring needs the raw `itemSlot` of those entries in `charModel.items`, which no capture shows. Next: read it from a fresh hand-off |
| 4 | Quest rewards the character has taken (`questStats`) vs the full reward list | not compared | Needs-owner data (Owner queue PB-13) |
| 5 | Exact tiers from poe.ninja mod ids | text-matched tiers (4 of 9 rares carry a wrong-class id, PB-12) | Needs-owner data (Owner queue PB-14) |
| 6 | Flask and charm sustain (uptime from charges, duration) | listed only | Not started |
| 7 | Passive node names (`passiveSelectionSet`, keystones) | Attribution shows ids | Not started |

### Ranking

1. Sheet fills code-absent rows from the ninja model (done).
2. Per-skill stats and `damageMix` (done).
3. Chakra runes / Runic Meridians: verify, then wire (verified; wiring waits on the slot id).
4. Quest-reward gap check from `vendor/pob2` `QuestRewards.lua` (Needs-owner data).
5. Exact tiers from poe.ninja mod ids (Needs-owner data).
6. Flask / charm sustain.
7. Passive node names in Attribution.

Not recommended: wiring `extras` page text and tooltips (owner said "carry only"); changing the userscript.

### Deviations to know

- `DamageEstimates` now also runs for poe.ninja hand-offs (it takes the code as the baseline).
- The ES delay base (4 s) is verified on this one capture only.
- This capture is the A2 input for `docs/plans/NI1-A2-A3-WIRING.md`.
