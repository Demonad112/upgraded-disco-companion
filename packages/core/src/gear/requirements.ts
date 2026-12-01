/**
 * Per-item requirements (PB-15 row 8): "Sage Robe needs 120 Int, you have 98".
 *
 * Needs come from the item's base (`generated/bases.json`, PoB's own table); what you have comes from the code's
 * `Str`/`Dex`/`Int` and level. Only a shortfall is reported. Silent when the base is unknown, the code lacks the
 * figure, the item is in the inactive weapon set, or the item changes its own requirements (the base figure would
 * be wrong, so nothing is claimed).
 */

import type { EquippedItem } from '../model/slots.js'
import type { BaseCatalog } from './bases.js'
import type { Recommendation } from '../recommend/types.js'

export type RequirementKind = 'str' | 'dex' | 'int' | 'level'

export interface RequirementShortfall {
  slotId: number
  slotLabel: string
  itemName: string
  kind: RequirementKind
  needs: number
  have: number
}

export interface RequirementInput {
  items: readonly EquippedItem[]
  bases: BaseCatalog | null
  /** The code's `Str`/`Dex`/`Int`. Null when it carries none. */
  attributes: { str: number; dex: number; int: number } | null
  level: number | null
}

const CHANGES_REQUIREMENTS = /requirements?/i

export function checkItemRequirements(input: RequirementInput): RequirementShortfall[] {
  const { bases, attributes, level } = input
  if (!bases) return []
  const out: RequirementShortfall[] = []
  for (const item of input.items) {
    if (!item.active) continue
    if (item.mods.some((m) => CHANGES_REQUIREMENTS.test(m))) continue
    const base = bases.get(item.baseType)
    if (!base) continue
    const checks: [RequirementKind, number | undefined, number | null | undefined][] = [
      ['level', base.req.level, level],
      ['str', base.req.str, attributes?.str],
      ['dex', base.req.dex, attributes?.dex],
      ['int', base.req.int, attributes?.int],
    ]
    for (const [kind, needs, have] of checks) {
      if (needs === undefined || have === null || have === undefined || have >= needs) continue
      out.push({ slotId: item.slotId, slotLabel: item.slotLabel, itemName: item.name, kind, needs, have })
    }
  }
  return out
}

const ATTR_LABEL: Record<RequirementKind, string> = { str: 'Str', dex: 'Dex', int: 'Int', level: 'level' }

/** The finding for one shortfall: copy per `docs/COPY.md` (action first, one reason). */
export function requirementRecommendation(s: RequirementShortfall, provenance: Recommendation['provenance']): Recommendation {
  const need = s.kind === 'level' ? `level ${s.needs}` : `${s.needs} ${ATTR_LABEL[s.kind]}`
  const have = s.kind === 'level' ? `you are level ${s.have}` : `you have ${s.have}`
  return {
    id: `item-req-${s.slotId}-${s.kind}`,
    category: 'gear',
    action: `${s.itemName} needs ${need}, ${have}.`,
    rationale: 'Gear you cannot meet the requirement for gives no stats.',
    impact: null,
    cost: { kind: 'unknown', amount: 0, detail: 'More attributes, or a different item.' },
    tradeoff: null,
    evidence: [{ kind: 'item', slotId: s.slotId, slotLabel: s.slotLabel, itemName: s.itemName, note: `Needs ${need}; ${have}.` }],
    provenance,
    score: 0,
  }
}
