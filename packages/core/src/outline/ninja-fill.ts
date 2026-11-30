/**
 * `buildNinjaFill`: the few Sheet rows a PoB code cannot carry but poe.ninja's character model does. Pure; reads the
 * model only, never the code. The outline uses these only where the code has no value (code is truth).
 */

import { characterFreshness } from '../model/freshness.js'
import { analyzeDps, type SkillDamage } from '../dps/index.js'
import type { CharModel } from '../model/types.js'

export interface OutlineNinjaFill {
  ward?: number
  /** Energy shield recharge rate per second (stat 85 total). */
  esRecharge?: number
  /** Seconds. Derived: 4 s base ÷ (1 + recharge delay reduction, stat 87 total). Matches poe.ninja's 3.51 s for 14%. */
  esRechargeDelay?: number
  itemRarity?: number
  deflectEffect?: number
  maxResist?: { fire?: number; cold?: number; lightning?: number; chaos?: number }
  account?: string
  league?: string
  /** "As of YYYY-MM-DD, as poe.ninja has it." (`characterFreshness`). */
  lastFetched?: string
  name?: string
  /** Every named skill's computed block (`analyzeDps`): split, uses/s, crit, hit chance, AoE. Matched by name. */
  skills?: SkillDamage[]
}

/** The game's base energy shield recharge delay in seconds. */
export const ES_BASE_RECHARGE_DELAY_S = 4

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

export function buildNinjaFill(model: CharModel | null | undefined): OutlineNinjaFill {
  if (!model) return {}
  const d = model.defensiveStats ?? {}
  const out: OutlineNinjaFill = {}
  const set = <K extends keyof OutlineNinjaFill>(k: K, v: OutlineNinjaFill[K] | undefined) => {
    if (v !== undefined) out[k] = v
  }
  set('ward', num(d.ward))
  set('itemRarity', num(d.itemRarity))
  set('deflectEffect', num(d.deflectEffect))
  const recharge = num(model.breakdowns?.stats?.['85']?.total)
  set('esRecharge', recharge)
  const reduction = num(model.breakdowns?.stats?.['87']?.total)
  if (recharge !== undefined && reduction !== undefined) {
    set('esRechargeDelay', Math.round((ES_BASE_RECHARGE_DELAY_S / (1 + reduction / 100)) * 100) / 100)
  }
  const max = {
    ...(num(d.fireResistanceMax) !== undefined ? { fire: num(d.fireResistanceMax)! } : {}),
    ...(num(d.coldResistanceMax) !== undefined ? { cold: num(d.coldResistanceMax)! } : {}),
    ...(num(d.lightningResistanceMax) !== undefined ? { lightning: num(d.lightningResistanceMax)! } : {}),
    ...(num(d.chaosResistanceMax) !== undefined ? { chaos: num(d.chaosResistanceMax)! } : {}),
  }
  if (Object.keys(max).length) out.maxResist = max
  set('account', text(model.account))
  set('league', text(model.league))
  set('name', text(model.name))
  const skills = analyzeDps(model).skills
  if (skills.length) out.skills = skills
  set('lastFetched', characterFreshness(model).asOf ?? undefined)
  return out
}
