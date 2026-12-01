/**
 * The recommendations engine.
 *
 * Each rule below must ground every number it emits in the payload — a
 * `breakdowns` contribution, a `defensiveStats` field, an item's own ilvl.
 * Where a number cannot be derived, the rule emits an `Unresolved` naming what
 * is missing instead of guessing.
 *
 * Rules are ranked by measured score gain per unit of cost (`rank.ts`), so a
 * free fix always outranks an equal-sized fix that costs an exalt.
 */

import type { CharModel, NinjaItem } from '../model/types.js'
import { analyzeDefense, resistanceShortfalls, spareResistances, type DefenseSummary } from '../defense/index.js'
import { analyzeDps, type AnalyzeDpsOptions, type DpsSummary } from '../dps/index.js'
import { NO_KEYSTONE_EFFECTS, type KeystoneEffects } from '../keystones/index.js'
import { indexBreakdowns, projectStat, statSources, type BreakdownIndex } from '../model/breakdowns.js'
import { normalizePassives, inactiveSetNodes, unspentPointsQuestion, type PassiveAllocation } from '../model/passives.js'
import { normalizeItems, type EquippedItem } from '../model/slots.js'
import { findEmptySockets } from '../gear/audit.js'
import { findCharmOverkill, type UtilityItemLines } from '../advice/charm-overkill.js'
import { OFFENCE_RULES } from './offence.js'
import { compareRecommendations, costScore, measureRecommendations } from './rank.js'
import {
  ANOINT_MIN_LEVEL,
  ARMOUR_DR_NEGLIGIBLE,
  EHP_OVERSTATEMENT_WARN,
  ONE_SHOT_GAP_RATIO,
  WEAK_HIT_RATIO,
  WEAPON_LAG_MIN_ILVL_GAP,
  WEAPON_LAG_MIN_ITEMS,
} from '../thresholds.js'
import type {
  Cost,
  Evidence,
  Impact,
  Recommendation,
  RecommendationReport,
  Suppressed,
  Unresolved,
} from './types.js'

export * from './types.js'
export * from './gear.js'
export * from './offence.js'
export * from './damage.js'
export * from './focus.js'
export * from './axis.js'
export * from './easy-wins.js'

export * from './rank.js'
export * from './pareto.js'

function score(impact: Impact | null, cost: Cost): number {
  // Findings without a quantifiable impact rank last among actionable items —
  // they are real, but a measured gain always outranks an unmeasured one.
  if (!impact) return 0
  return costScore(impact.significance, cost)
}

function make(
  r: Omit<Recommendation, 'score'>,
): Recommendation {
  return { ...r, score: score(r.impact, r.cost) }
}

interface Context {
  model: CharModel
  defense: DefenseSummary
  dps: DpsSummary
  breakdowns: BreakdownIndex
  passives: PassiveAllocation
  items: EquippedItem[]
  /**
   * Corrections from allocated keystones. A keystone can make a finding not
   * merely harsh but WRONG — "raise chaos resistance" on a Chaos Inoculation
   * build is advice to fix something that cannot be broken.
   */
  keystones: KeystoneEffects
  /**
   * Findings a keystone ruled out, collected as the rules run.
   *
   * Suppression is never silent. A finding that vanishes without explanation is
   * indistinguishable from one the engine failed to spot, and the difference
   * matters to anyone deciding whether to trust the list.
   */
  suppressed: Suppressed[]
  /** Allocated node counts for the live tree. `ascendancy` is null when no tree resolved them. */
  allocated: AllocatedCounts
}

/** Node counts read from the allocation: `mainTree` excludes ascendancy nodes only when a tree told which they are. */
export interface AllocatedCounts {
  mainTree: number
  ascendancy: number | null
}

// ---------------------------------------------------------------------------
// Rule: resistances below cap, especially while another is overcapped.
// ---------------------------------------------------------------------------
function resistanceRules(ctx: Context): Recommendation[] {
  const out: Recommendation[] = []
  // Unknown resistances are neither a shortfall nor a donor.
  const under = resistanceShortfalls(ctx.defense)
  // Spare only: an over-cap figure the max hits put under cap is not given away (HG1-10).
  const over = spareResistances(ctx.defense)

  for (const res of under) {
    // Chaos Inoculation grants outright immunity to chaos damage. A chaos
    // resistance figure on such a build is not low, it is meaningless.
    if (res.type === 'chaos' && ctx.keystones.chaosImmune) {
      ctx.suppressed.push({
        id: 'res-chaos-under-cap',
        finding: `Chaos resistance is ${res.value}% against a cap of ${res.max}%.`,
        reason:
          'Chaos Inoculation is allocated and corroborated by this character’s own stats, granting immunity to chaos damage. Raising chaos resistance would change nothing.',
        keystone: 'Chaos Inoculation',
      })
      continue
    }

    const capitalised = res.type[0]!.toUpperCase() + res.type.slice(1)
    const evidence: Evidence[] = [
      {
        kind: 'stat',
        stat: `${res.type}Resistance`,
        value: res.value,
        note: `${capitalised} resistance is ${res.value}% against a cap of ${res.max}%.`,
      },
    ]

    // A resistance sitting below cap while another is overcapped is pure
    // misallocation: the points already exist on the character sheet.
    const donor = over.find((o) => o.overCap >= res.underCap)
    const partialDonor = donor ?? over.slice().sort((a, b) => b.overCap - a.overCap)[0]

    let tradeoff: string | null = null
    let reallocated = false
    let cost: Cost = {
      kind: 'gear',
      amount: 1,
      currencyTier: 'low',
      detail: `Source ${res.underCap}% ${res.type} resistance from gear, a rune, or a passive.`,
    }

    if (partialDonor) {
      const covered = Math.min(partialDonor.overCap, res.underCap)
      evidence.push({
        kind: 'stat',
        stat: `${partialDonor.type}ResistanceOverCap`,
        value: partialDonor.overCap,
        note: `${partialDonor.type[0]!.toUpperCase()}${partialDonor.type.slice(1)} resistance is ${partialDonor.overCap}% above its cap — those points do nothing.`,
      })
      if (covered >= res.underCap) {
        reallocated = true
        cost = {
          kind: 'gear',
          amount: 1,
          currencyTier: 'trivial',
          detail: `Move ${covered}% from overcapped ${partialDonor.type} resistance with a gear or affix swap; no extra total resistance is needed.`,
        }
        tradeoff = `${partialDonor.overCap - covered}% of ${partialDonor.type} overcap remains as a buffer against resistance-reducing map modifiers.`
      } else {
        cost = {
          kind: 'gear',
          amount: 1,
          currencyTier: 'low',
          detail: `Reallocating the ${covered}% of overcapped ${partialDonor.type} resistance covers part of the gap; the remaining ${res.underCap - covered}% needs a new source.`,
        }
      }
    }

    // Contributing sources tell us what a swap would actually cost.
    const sources = statSources(ctx.breakdowns, `${res.type}Resistance`)
    for (const c of sources.slice(0, 3)) {
      if (!c.source.label) continue
      evidence.push({
        kind: 'breakdown',
        stat: `${res.type}Resistance`,
        source: c.source.itemName ?? c.source.label,
        value: c.value,
        note: `${c.value}% ${c.modKind === 'flat' ? 'from' : 'increased by'} ${c.source.itemName ?? c.source.label}.`,
      })
    }

    const impact: Impact = {
      stat: `${res.type}Resistance`,
      label: `${capitalised} Resistance`,
      from: res.value,
      to: res.max,
      delta: res.underCap,
      unit: 'percent',
      // A point of missing resistance matters more the closer it is to cap
      // being the only gap; normalise against the full 75-point cap.
      // The free-reallocation preference lives in COST_WEIGHT, not here.
      significance: Math.min(1, res.underCap / res.max),
    }

    out.push(
      make({
        id: `res-${res.type}-under-cap`,
        category: 'survivability',
        action: `Raise ${res.type} resistance by ${res.underCap}% to reach the ${res.max}% cap.`,
        rationale:
          reallocated
            ? `You have spare ${partialDonor!.type} resistance to move here. It needs a gear swap, not extra resistance.`
            : `Uncapped ${res.type} resistance means every ${res.type} hit lands harder.`,
        detail:
          reallocated
            ? `${capitalised} resistance is ${res.underCap}% short of cap while ${partialDonor!.type} resistance is ${partialDonor!.overCap}% over it. The points are already on the character — they are in the wrong place.`
            : `${capitalised} resistance is ${res.underCap}% short of the ${res.max}% cap, so every ${res.type} hit lands harder than it needs to.`,
        impact,
        cost,
        tradeoff,
        evidence,
        provenance: 'ninja',
      }),
    )
  }

  return out
}

// ---------------------------------------------------------------------------
// Rule: the lowest max hit is the weakest damage type, and EHP hides it.
// ---------------------------------------------------------------------------
function oneShotRule(ctx: Context): Recommendation[] {
  const d = ctx.defense
  if (d.lowestMaximumHit === null || d.maxHits.length < 2) return []

  // Chaos cannot kill a Chaos Inoculation character, so it cannot be the
  // one-shot vector — and on such a build it is routinely the smallest figure
  // poe.ninja reports, which would otherwise make it the headline finding every
  // single time.
  const hits = ctx.keystones.chaosImmune ? d.maxHits.filter((h) => h.type !== 'chaos') : d.maxHits
  const excludedChaos = hits.length < d.maxHits.length ? d.maxHits.find((h) => h.type === 'chaos') : undefined
  if (excludedChaos) {
    ctx.suppressed.push({
      id: 'one-shot-chaos',
      finding: `Chaos has the lowest maximum survivable hit at ${excludedChaos.value.toLocaleString()}.`,
      reason:
        'Chaos Inoculation is allocated and corroborated by this character’s own stats, so chaos damage cannot kill it.',
      keystone: 'Chaos Inoculation',
    })
  }
  if (hits.length < 2) return []

  const lowest = hits[0]!
  const highest = hits[hits.length - 1]!
  // Recomputed rather than read off `lowest.ratioToHighest`: that figure was
  // measured against every damage type, including any this rule just excluded.
  const ratio = lowest.value > 0 ? highest.value / lowest.value : 1
  // Only worth flagging when one vector is meaningfully thinner than the rest.
  if (ratio < ONE_SHOT_GAP_RATIO) return []

  const evidence: Evidence[] = [
    {
      kind: 'stat',
      stat: 'lowestMaximumHitTaken',
      value: lowest.value,
      note: `A single ${lowest.type} hit of ${lowest.value.toLocaleString()} kills. Your toughest type (${highest.type}) survives ${highest.value.toLocaleString()} — ${ratio.toFixed(1)}x more.`,
    },
  ]

  if (d.effectiveHealthPool !== null && d.ehpOverstatementRatio !== null && d.ehpOverstatementRatio > EHP_OVERSTATEMENT_WARN) {
    evidence.push({
      kind: 'stat',
      stat: 'effectiveHealthPool',
      value: d.effectiveHealthPool,
      note: `Effective health pool reads ${d.effectiveHealthPool.toLocaleString()}, overstating the largest hit you survive by ${d.ehpOverstatementRatio.toFixed(1)}x. Do not use it to judge this build's safety.`,
    })
  }

  const res = d.resistances.find((r) => r.type === lowest.type)
  const cost: Cost =
    res && (res.underCap ?? 0) > 0
      ? { kind: 'gear', amount: 1, currencyTier: 'low', detail: `Close the ${res.underCap}% ${lowest.type} resistance gap first — it is the cheapest way to survive this damage type.` }
      : {
          kind: 'gear',
          amount: 1,
          currencyTier: 'moderate',
          // Maximum life is fixed at 1 under Chaos Inoculation, so recommending
          // more of it would be advice that cannot be taken.
          detail: ctx.keystones.lifeIsNegligible
            ? `Add maximum energy shield or ${lowest.type}-specific mitigation. Maximum life is fixed at 1 by Chaos Inoculation and cannot be raised.`
            : `Add maximum life, energy shield, or ${lowest.type}-specific mitigation.`,
        }

  if (res && res.value !== null) {
    evidence.push({
      kind: 'stat',
      stat: `${lowest.type}Resistance`,
      value: res.value,
      note: `${lowest.type[0]!.toUpperCase()}${lowest.type.slice(1)} resistance is ${res.value}% (cap ${res.max}%).`,
    })
  }

  // A concrete change with a derived gain, never "the ceiling": when ninja's
  // physical maximum hit equals life + energy shield, nothing mitigates it, so
  // each point of either adds one point to it (audit item 7). The target is the
  // point where physical stops being flagged as weak (WEAK_HIT_RATIO of the best).
  const pool = ctx.keystones.lifeIsNegligible ? d.energyShield : d.life !== null && d.energyShield !== null ? d.life + d.energyShield : null
  const unmitigated =
    lowest.type === 'physical' && d.armour === 0 && !d.physicalDamageReduction && pool !== null && pool === lowest.value
  const target = Math.ceil(highest.value * WEAK_HIT_RATIO)
  const needed = target - lowest.value
  const poolWords = ctx.keystones.lifeIsNegligible ? 'energy shield' : 'life or energy shield'
  const Type = `${lowest.type[0]!.toUpperCase()}${lowest.type.slice(1)}`
  const concrete = unmitigated && needed > 0
  if (concrete) {
    evidence.push({
      kind: 'stat',
      stat: 'physicalMaximumHitTaken',
      value: lowest.value,
      note: `With no armour or physical damage reduction, the physical maximum hit equals ${poolWords} (${pool!.toLocaleString()}), so each point of ${poolWords} adds one.`,
    })
  }

  return [
    make({
      id: `one-shot-${lowest.type}`,
      category: 'survivability',
      action: concrete
        ? `Add ${needed.toLocaleString()} ${poolWords} — it raises your ${lowest.value.toLocaleString()} physical maximum hit to ${target.toLocaleString()}.`
        : `Toughen up against ${lowest.type} hits — ${lowest.value.toLocaleString()} is the largest ${lowest.type} hit you survive.`,
      rationale: `${Type} is your weakest defence: the largest hit you survive is smallest for ${lowest.type}.`,
      detail:
        `${Type} has the lowest maximum survivable hit of any damage type that can hurt this character, ` +
        `${ratio.toFixed(1)}x below the strongest. ` +
        (concrete
          ? `Nothing mitigates physical here, so every point of ${poolWords} is a point of physical maximum hit; ${target.toLocaleString()} is ${Math.round(WEAK_HIT_RATIO * 100)}% of your best (${highest.value.toLocaleString()}).`
          : `The gain of any one change is not measured: it depends on mitigation poe.ninja does not break down.`) +
        (lowest.type === 'chaos'
          ? ' Chaos drains energy shield at twice the rate, so a capped resistance can still leave it your weakest type.'
          : ''),
      impact: concrete
        ? {
            stat: 'physicalMaximumHitTaken',
            label: 'Physical maximum hit',
            from: lowest.value,
            to: target,
            delta: needed,
            unit: 'flat',
            significance: Math.min(1, needed / target),
          }
        : null,
      cost,
      tradeoff: null,
      evidence,
      provenance: concrete ? 'derived' : 'ninja',
    }),
  ]
}

// ---------------------------------------------------------------------------
// Rule: armour so low it provides almost no physical mitigation.
// ---------------------------------------------------------------------------
function armourRule(ctx: Context): Recommendation[] {
  const d = ctx.defense
  const dr = d.physicalDamageReduction
  if (dr === null || dr >= ARMOUR_DR_NEGLIGIBLE || d.armour === null) return []

  const evidence: Evidence[] = [
    {
      kind: 'stat',
      stat: 'armour',
      value: d.armour,
      note:
        d.physicalDamageReductionAgainstHit !== null
          ? `${d.armour.toLocaleString()} armour yields ${dr}% physical damage reduction against the ${d.physicalDamageReductionAgainstHit.toLocaleString()} hit poe.ninja models.`
          : `${d.armour.toLocaleString()} armour yields ${dr}% physical damage reduction.`,
    },
  ]

  const physHit = d.maxHits.find((m) => m.type === 'physical')
  if (physHit) {
    evidence.push({
      kind: 'stat',
      stat: 'physicalMaximumHitTaken',
      value: physHit.value,
      note: `Maximum survivable physical hit is ${physHit.value.toLocaleString()}${physHit.isLowest ? ' — the lowest of any type' : `, rank ${d.maxHits.indexOf(physHit) + 1} of ${d.maxHits.length}`}.`,
    })
  }

  for (const c of statSources(ctx.breakdowns, 'armour').slice(0, 3)) {
    if (!c.source.label) continue
    evidence.push({
      kind: 'breakdown',
      stat: 'armour',
      source: c.source.itemName ?? c.source.label,
      value: c.value,
      note: `${c.value}${c.modKind === 'increased' ? '% increased' : ' flat'} armour from ${c.source.itemName ?? c.source.label}.`,
    })
  }

  // What is left to lean on depends on what the keystones have converted away.
  // Under Iron Reflexes there is no evasion to rely on, and under Eldritch
  // Battery no energy shield — naming either would be advice to use a layer
  // this build does not have.
  const fallbacks = [
    ctx.keystones.evasionIsArmour ? null : 'evasion',
    ctx.keystones.esNotDefensive ? null : 'energy shield',
    'resistances',
  ].filter((s): s is string => s !== null)

  return [
    make({
      id: 'armour-negligible',
      category: 'survivability',
      action: `Your ${d.armour.toLocaleString()} armour barely helps — lean on ${fallbacks.join(', ')}, or invest in armour properly.`,
      rationale: `It only blocks ${dr}% of physical damage. Go all-in on armour or lean on other defences.`,
      detail: `${d.armour.toLocaleString()} armour reduces physical damage by only ${dr}%. Partial investment in armour is the worst of both worlds; the stat scales badly until it is large.`,
      // No impact figure: the honest target armour value cannot be derived from
      // this payload, and rendering the current 2% as a "gain" would read as
      // though the advice makes the build worse.
      impact: null,
      cost: {
        kind: 'unknown',
        amount: 1,
        currencyTier: 'unknown',
        detail:
          'Either drop armour from gear priorities entirely, or invest enough for the curve to matter. Which is right depends on the archetype, not on the sheet.',
      },
      tradeoff:
        'Abandoning armour concedes physical mitigation permanently; committing to it competes with evasion and energy shield for the same gear affixes.',
      evidence,
      provenance: 'ninja',
    }),
  ]
}

// ---------------------------------------------------------------------------
// Rule: unspent anoints. Free power sitting untouched.
// ---------------------------------------------------------------------------
function anointRule(ctx: Context): Recommendation[] {
  const counts = ctx.passives.counts
  if (typeof counts.anoints !== 'number' || counts.anoints > 0) return []
  const level = ctx.model.level
  if (typeof level !== 'number' || level < ANOINT_MIN_LEVEL) return []

  const amulet = ctx.items.find((i) => i.slotId === 4)

  const evidence: Evidence[] = [
    { kind: 'passive', count: 0, note: `poe.ninja reports 0 anoints allocated at level ${level}.` },
  ]
  if (amulet) {
    evidence.push({
      kind: 'item',
      slotId: amulet.slotId,
      slotLabel: amulet.slotLabel,
      itemName: amulet.name,
      note: `${amulet.name} (${amulet.baseType}) is equipped and can carry an anoint.`,
    })
  }

  // One anoint is one extra notable. Measure it against the passives the
  // character has allocated; with no passive count there is no scale, so the
  // impact stays unknown rather than invented.
  const allocated = counts.passives
  const impact: Impact | null =
    typeof allocated === 'number' && allocated > 0
      ? {
          stat: 'anoints',
          label: 'Anoints Used',
          from: 0,
          to: 1,
          delta: 1,
          unit: 'points',
          significance: Math.min(1, 1 / allocated),
        }
      : null

  return [
    make({
      id: 'anoint-unused',
      category: 'efficiency',
      action: 'Anoint the amulet — the slot is empty.',
      rationale: 'An anoint is a free passive notable. Leaving it empty wastes power.',
      detail: `No anoint is allocated at level ${level}. An anoint grants a passive notable without spending a skill point, so an empty one is strictly wasted power.`,
      impact,
      cost: {
        kind: 'currency',
        amount: 1,
        currencyTier: 'low',
        detail: 'Three distilled emotions applied to the amulet. Cost varies with the notable chosen.',
      },
      tradeoff: 'Anoints are replaceable, so the only real cost is the currency spent.',
      evidence,
      provenance: 'ninja',
    }),
  ]
}

// ---------------------------------------------------------------------------
// Rule: the weapon lags the rest of the kit. Weapon damage multiplies
// everything for martial builds.
// ---------------------------------------------------------------------------
function weaponTierRule(ctx: Context): Recommendation[] {
  const active = ctx.items.filter((i) => i.active && i.itemLevel !== null)
  if (active.length < WEAPON_LAG_MIN_ITEMS) return []

  const weapon = active.find((i) => i.slotId === 7 || i.slotId === 15)
  if (!weapon || weapon.itemLevel === null) return []

  const others = active.filter((i) => i.slotId !== weapon.slotId && i.itemLevel !== null)
  if (!others.length) return []

  const median = [...others.map((i) => i.itemLevel!)].sort((a, b) => a - b)[Math.floor(others.length / 2)]!
  const gap = median - weapon.itemLevel
  if (gap < WEAPON_LAG_MIN_ILVL_GAP) return []

  return [
    make({
      id: 'weapon-ilvl-lag',
      category: 'damage',
      action: `Upgrade your weapon — ${weapon.name} is item level ${weapon.itemLevel}, ${gap} below your other gear.`,
      rationale: 'Your weapon powers every attack. This one is too low-level to roll the best stats.',
      detail: `Weapon damage multiplies every skill that uses it, so the weapon is the highest-leverage slot on a martial build. At ilvl ${weapon.itemLevel} it cannot roll the top affix tiers the ilvl-${median} armour pieces already carry.`,
      impact: {
        stat: 'weaponItemLevel',
        label: 'Main Hand Item Level',
        from: weapon.itemLevel,
        to: median,
        delta: gap,
        unit: 'points',
        // The gap as a share of the kit's median item level.
        significance: Math.min(1, Math.max(0, gap / median)),
      },
      cost: {
        kind: 'gear',
        amount: 1,
        currencyTier: 'moderate',
        detail: `Replace or recraft the main hand at item level ${median} or above.`,
      },
      tradeoff: `${weapon.name}'s existing mods are lost. Check which of them the build depends on before replacing it.`,
      evidence: [
        {
          kind: 'item',
          slotId: weapon.slotId,
          slotLabel: weapon.slotLabel,
          itemName: weapon.name,
          note: `${weapon.name} (${weapon.baseType}), item level ${weapon.itemLevel}.`,
        },
        ...others.slice(0, 3).map(
          (i): Evidence => ({
            kind: 'item',
            slotId: i.slotId,
            slotLabel: i.slotLabel,
            itemName: i.name,
            note: `${i.slotLabel}: ${i.name}, item level ${i.itemLevel}.`,
          }),
        ),
        ...(ctx.dps.primary
          ? [
              {
                kind: 'skill' as const,
                skill: ctx.dps.primary.name,
                dps: ctx.dps.primary.totalDps,
                note: `${ctx.dps.primary.name} currently does ${Math.round(ctx.dps.primary.totalDps).toLocaleString()} DPS and scales directly with weapon damage.`,
              },
            ]
          : []),
      ],
      provenance: 'ninja',
    }),
  ]
}

// ---------------------------------------------------------------------------
// Rule: a swap weapon set that may be idle. ASK — a swap set can be deliberate.
// ---------------------------------------------------------------------------
function idleWeaponSetRule(ctx: Context): Recommendation[] {
  const idle = inactiveSetNodes(ctx.passives)
  if (!idle.length) return []

  const inactiveSet = ctx.passives.activeSet === 2 ? 1 : 2
  const inactiveItems = ctx.items.filter((i) => i.weaponSet === inactiveSet)

  const evidence: Evidence[] = [
    {
      kind: 'passive',
      count: idle.length,
      note: `${idle.length} passive points are allocated to weapon set ${inactiveSet}, which is not the active set.`,
    },
    ...inactiveItems.map(
      (i): Evidence => ({
        kind: 'item',
        slotId: i.slotId,
        slotLabel: i.slotLabel,
        itemName: i.name,
        note: `${i.slotLabel} (set ${inactiveSet}): ${i.name}${i.itemLevel !== null ? `, item level ${i.itemLevel}` : ''}.`,
      }),
    ),
  ]

  return [
    make({
      id: 'weapon-set-idle',
      category: 'question',
      action: `Confirm whether weapon set ${inactiveSet} is still in use — ${idle.length} passive points are committed to it.`,
      rationale: `Points spent on weapon set ${inactiveSet} do nothing unless you swap to it.`,
      detail: `Weapon set ${ctx.passives.activeSet} is active, but set ${inactiveSet} holds ${idle.length} allocated passives${inactiveItems.length ? ` and ${inactiveItems.length} equipped item${inactiveItems.length === 1 ? '' : 's'}` : ''}. This may be on purpose, so it's a question, not a finding.`,
      impact: null,
      cost: { kind: 'free', amount: 0, detail: 'Costs nothing to check.' },
      tradeoff:
        'If the set is genuinely unused those points can be reclaimed. If it is a real swap — for a movement skill, a boss-only setup, or a totem — leave it alone.',
      evidence,
      provenance: 'ninja',
    }),
  ]
}

// ---------------------------------------------------------------------------
// Rule: empty rune sockets on equipped gear. Free stats, but what they are
// worth is not measured: that would be a simulated swap, so no ΔDPS (CP-2).
// ---------------------------------------------------------------------------
function emptyRuneRule(ctx: Context): Recommendation[] {
  return findEmptySockets(ctx.items).map((s) =>
    make({
      id: `empty-rune-sockets-${s.slotId}`,
      category: 'efficiency',
      action: `Fill ${s.empty === 1 ? 'the empty rune socket' : `the ${s.empty} empty rune sockets`} in ${s.itemName}.`,
      rationale: 'An empty socket is a free stat left on the table.',
      detail: `${s.itemName} (${s.slotLabel}) has ${s.sockets} rune socket${s.sockets === 1 ? '' : 's'} and ${s.empty} ${s.empty === 1 ? 'is' : 'are'} empty. What a rune adds depends on the rune, so the gain is not measured here.`,
      impact: null,
      cost: { kind: 'currency', amount: s.empty, currencyTier: 'low', detail: `${s.empty} rune${s.empty === 1 ? '' : 's'} or soul core${s.empty === 1 ? '' : 's'}.` },
      tradeoff: null,
      evidence: [
        {
          kind: 'item',
          slotId: s.slotId,
          slotLabel: s.slotLabel,
          itemName: s.itemName,
          note: `${s.empty} of ${s.sockets} rune socket${s.sockets === 1 ? '' : 's'} empty.`,
        },
      ],
      provenance: ctx.model.pathOfBuildingExport ? 'pob-export' : 'ninja',
    }),
  )
}

// ---------------------------------------------------------------------------
// Rule: a charm or flask line that raises a resistance already at its cap (PB-15 row 1). Free stats are
// not at stake, but the line is wasted. The gain of a better line is not measured, so no impact.
// ---------------------------------------------------------------------------
function charmOverkillRule(ctx: Context): Recommendation[] {
  const utility: UtilityItemLines[] = (Array.isArray(ctx.model.flasks) ? (ctx.model.flasks as NinjaItem[]) : []).map((it, i) => {
    const d = it?.itemData ?? {}
    const name = d.name || d.typeLine || d.baseType || `Charm ${i + 1}`
    const lines = [d.implicitMods, d.explicitMods, d.craftedMods, d.fracturedMods, d.desecratedMods].flatMap((l) =>
      Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : [],
    )
    return { slot: /flask/i.test(`${d.typeLine ?? ''} ${d.baseType ?? ''}`) ? 'Flask' : 'Charm', name, lines }
  })
  return findCharmOverkill(utility, ctx.defense.resistances).map((f, i) =>
    make({
      id: `charm-overkill-${i + 1}`,
      category: 'efficiency',
      action: `Swap the resistance line on ${f.name}.`,
      rationale: f.reason.split('. ')[0] + '.',
      impact: null,
      cost: { kind: 'currency', amount: 1, currencyTier: 'low', detail: 'A new charm or a re-roll.' },
      tradeoff: null,
      evidence: [{ kind: 'item', slotId: 0, slotLabel: f.slot, itemName: f.name, note: f.line }],
      provenance: ctx.model.pathOfBuildingExport ? 'pob-export' : 'ninja',
    }),
  )
}

// ---------------------------------------------------------------------------
// Unresolved: things worth knowing that this payload cannot answer.
// ---------------------------------------------------------------------------
function collectUnresolved(ctx: Context): Unresolved[] {
  const out: Unresolved[] = []

  if (ctx.dps.unresolved) {
    out.push({ id: 'dps-missing', question: 'What does each skill actually do?', missing: ctx.dps.unresolved })
  }

  if (ctx.defense.physicalDamageReductionAgainstHit === null && ctx.defense.armour !== null && ctx.defense.armour > 0) {
    out.push({
      id: 'armour-hit-size',
      question: 'How much physical damage does armour actually stop?',
      missing:
        'poe.ninja did not report the hit size behind its armour figure. Armour depends on hit size, so that percentage cannot be applied to other hits.',
    })
  }

  if (ctx.breakdowns.unmappedIds.length) {
    out.push({
      id: 'unmapped-stat-ids',
      question: 'What are the remaining breakdown stats?',
      missing: `poe.ninja's breakdown carries stat ids ${ctx.breakdowns.unmappedIds.join(', ')} that this build reads as zero, so they cannot be identified from this character. They are reported as stat_<id> rather than guessed.`,
    })
  }

  if (!ctx.model.pathOfBuildingExport) {
    out.push({
      id: 'no-pob-export',
      question: 'Do poe.ninja and Path of Building agree on these numbers?',
      missing:
        'This character has no Path of Building export attached, so poe.ninja’s figures cannot be cross-checked against a second engine.',
    })
  }

  return out
}

/**
 * The offence rules read only `dps` and `items`, so they are declared against a
 * narrower context in their own module and widen to this one here.
 */
// ---------------------------------------------------------------------------
// Rule: unspent passive or ascendancy points (NI1 A3 row 4). A question: poe.ninja's counts are not the selection length.
// The anoint rule counts anoints, not points, so the two never report the same thing.
// ---------------------------------------------------------------------------
function unspentPointsRule(ctx: Context): Recommendation[] {
  const q = unspentPointsQuestion(ctx.passives.counts, ctx.allocated.mainTree, ctx.allocated.ascendancy)
  if (!q) return []
  return [
    make({
      id: 'passives-unspent',
      category: 'question',
      action: q.text,
      rationale: 'An unspent point is free power, but poe.ninja counts points differently from the tree.',
      detail: `${q.text} poe.ninja's count is not the number of allocated nodes, so this may be a counting difference. It is a question, not a defect.`,
      impact: null,
      cost: { kind: 'free', amount: 0, detail: 'Costs nothing to check in the tree.' },
      tradeoff: null,
      evidence: [{ kind: 'passive', count: q.main + q.ascendancy, note: q.text }],
      provenance: 'ninja',
    }),
  ]
}

const RULES: readonly ((ctx: Context) => Recommendation[])[] = [
  resistanceRules,
  oneShotRule,
  armourRule,
  anointRule,
  unspentPointsRule,
  weaponTierRule,
  idleWeaponSetRule,
  emptyRuneRule,
  charmOverkillRule,
  ...OFFENCE_RULES,
]

/**
 * `keystones` corrects findings an allocated keystone invalidates. Omitted, the
 * engine behaves exactly as it did before keystones were modelled: every rule
 * fires, and nothing is suppressed. That is the right default — a correction
 * that cannot be corroborated must not be applied.
 */
export function recommend(
  model: CharModel,
  keystones: KeystoneEffects = NO_KEYSTONE_EFFECTS,
  options: AnalyzeDpsOptions = {},
  allocated?: AllocatedCounts,
): RecommendationReport {
  const passives = normalizePassives(model)
  const ctx: Context = {
    model,
    defense: analyzeDefense(model),
    dps: analyzeDps(model, options),
    breakdowns: indexBreakdowns(model),
    passives,
    items: normalizeItems(model),
    keystones,
    suppressed: [],
    allocated: allocated ?? { mainTree: passives.main.length, ascendancy: null },
  }

  const recommendations = measureRecommendations(RULES.flatMap((rule) => rule(ctx)), ctx.defense, keystones).sort(
    compareRecommendations,
  )
  const unresolved = collectUnresolved(ctx)

  // Questions aren't findings — a build with only questions is a sound build.
  const actionable = recommendations.filter((r) => r.category !== 'question')
  // "Sound" names what was checked, so it needs those inputs. A rule that could
  // not run for lack of data found nothing; that is not a pass.
  const unchecked = uncheckedInputs(ctx)
  const buildIsSound = actionable.length === 0 && unchecked.length === 0

  return {
    recommendations,
    unresolved,
    suppressed: ctx.suppressed,
    buildIsSound,
    summary: actionable.length
      ? `${actionable.length} actionable ${actionable.length === 1 ? 'improvement' : 'improvements'} found, ranked by score gain per unit of cost.`
      : unchecked.length
        ? `Not fully checked: ${listOf(unchecked)} ${unchecked.length === 1 ? 'is' : 'are'} not in the payload. Nothing else needs fixing.`
        : 'No clear weaknesses found: resistances are capped, no damage type is far weaker than the rest and gear is consistent. This build is in good shape.',
  }
}

/** "a", "a and b", "a, b and c". */
function listOf(parts: string[]): string {
  return parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

/**
 * The inputs the "build is sound" summary rests on that the payload did not
 * carry: each resistance, the per-type maximum hits, and the equipped gear.
 */
function uncheckedInputs(ctx: Pick<Context, 'defense' | 'items'>): string[] {
  const out = ctx.defense.resistances.filter((r) => r.value === null).map((r) => `${r.type} resistance`)
  // The weakest-type rule needs two types to compare.
  if (ctx.defense.maxHits.length < 2) out.push('the maximum hit for each damage type')
  if (!ctx.items.some((i) => i.active)) out.push('equipped gear')
  return out
}

/** Re-exported so callers can project stats without reaching into model/. */
export { projectStat }
