/**
 * Flask and charm mod tiers (PB-14), from `generated/utility-mods.json` (PoB's `data.itemMods.Flask` / `.Charm`).
 *
 * A tier is a mod's rank among the mods of its group by level, best first (the same reading as the item ladders).
 * Pure: the data is passed in. PoB carries no stat ids for these mods, so a line is tiered one of two ways:
 *   - by poe.ninja's mod id, where a hand-off names it (`tierOfId`, and `tierOfLine` with `ids`);
 *   - else by its text and roll, only when exactly one group's text and range fit.
 * Anything else is left untiered with the reason, never guessed.
 */

export type UtilityKind = 'flask' | 'charm'

export interface UtilityMod {
  t: 'p' | 's'
  affix: string | null
  lvl: number
  g: string
  /** PoB's text, ranges kept: `(23-30)% increased Charges gained`. */
  lines: string[]
}

export interface UtilityModData {
  version: number
  generatedFrom: string
  flask: Record<string, UtilityMod>
  charm: Record<string, UtilityMod>
}

export interface UtilityTier {
  id: string
  /** 1 is best. */
  tier: number
  /** Mods in this group. */
  of: number
  affix: string | null
  group: string
}

export type UtilityTierResult = { ok: true; tier: UtilityTier } | { ok: false; reason: string }

/** A mod line without its numbers or `(min-max)` ranges and PoB's `[Tag|Shown]` markup, case and spacing ignored. */
export function modShape(s: string): string {
  return s
    .replace(/\(?-?\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?\)?/g, '#')
    .replace(/\[(?:[^\]|]+\|)?([^\]]+)\]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

const RANGE = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/
const NUM = /-?\d+(?:\.\d+)?/

export class UtilityTiers {
  private readonly byKind: Record<UtilityKind, Record<string, UtilityMod>>
  private readonly groups = new Map<string, { id: string; lvl: number }[]>()

  constructor(data: UtilityModData) {
    this.byKind = { flask: data.flask, charm: data.charm }
    for (const kind of ['flask', 'charm'] as const) {
      for (const [id, m] of Object.entries(data[kind])) {
        const key = `${kind}:${m.g}`
        const list = this.groups.get(key) ?? []
        list.push({ id, lvl: m.lvl })
        this.groups.set(key, list)
      }
    }
    for (const list of this.groups.values()) list.sort((a, b) => b.lvl - a.lvl || a.id.localeCompare(b.id))
  }

  tierOfId(kind: UtilityKind, id: string): UtilityTier | null {
    const m = this.byKind[kind][id]
    if (!m) return null
    const list = this.groups.get(`${kind}:${m.g}`)!
    // Mods of equal level share a tier (the ladder has one rung per level).
    const levels = [...new Set(list.map((e) => e.lvl))]
    return { id, tier: levels.indexOf(m.lvl) + 1, of: levels.length, affix: m.affix, group: m.g }
  }

  /**
   * The tier of one rolled line. `ids`: poe.ninja's ids for the item(s), when a hand-off names them; a candidate whose
   * id is named wins, and then the roll is not needed (the id proves the rung).
   */
  tierOfLine(kind: UtilityKind, text: string, ids?: ReadonlySet<string> | null): UtilityTierResult {
    const shape = modShape(text)
    const roll = NUM.exec(text.replace(RANGE, ''))
    const candidates: { id: string; line: string }[] = []
    for (const [id, m] of Object.entries(this.byKind[kind])) {
      for (const line of m.lines) if (modShape(line) === shape) candidates.push({ id, line })
    }
    if (candidates.length === 0) return { ok: false, reason: `this ${kind} line is not in the ${kind} mod data` }
    const value = roll ? Number(roll[0]) : null
    const holds = (c: { line: string }): boolean => {
      if (value === null) return false
      const r = RANGE.exec(c.line)
      return r ? value >= Math.min(Number(r[1]), Number(r[2])) && value <= Math.max(Number(r[1]), Number(r[2])) : Math.abs(value - Number(NUM.exec(c.line)?.[0] ?? NaN)) < 1e-9
    }
    const named = ids ? candidates.filter((c) => ids.has(c.id)) : []
    const groupsOf = (list: { id: string }[]) => new Set(list.map((c) => this.byKind[kind][c.id]!.g))
    // The id proves the rung only together with the roll, or alone when it is the one named mod this text can be
    // (a shown unit may differ from the data's: 0.25 per second is 15 per minute).
    const namedFits = named.filter(holds)
    if (namedFits.length > 0 && groupsOf(namedFits).size === 1) return { ok: true, tier: this.tierOfId(kind, namedFits[0]!.id)! }
    if (namedFits.length === 0 && new Set(named.map((c) => c.id)).size === 1) return { ok: true, tier: this.tierOfId(kind, named[0]!.id)! }
    if (value === null) return { ok: false, reason: 'the line has no roll to place' }
    const fits = candidates.filter(holds)
    const groups = groupsOf(fits)
    if (fits.length === 0) return { ok: false, reason: 'the roll is outside every rung of the ladder (a shown unit may differ from the data’s)' }
    if (groups.size > 1) return { ok: false, reason: 'more than one mod fits this line; poe.ninja’s mod id would tell them apart' }
    // One group; the rung is the one whose range holds the roll (a shared range is the same rung).
    const best = fits.map((c) => this.tierOfId(kind, c.id)!).sort((a, b) => a.tier - b.tier)[0]!
    return { ok: true, tier: best }
  }
}
