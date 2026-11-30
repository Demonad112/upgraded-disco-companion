/**
 * PoB's `<FullDPSSkill>` rows placed on socket groups. PoB writes the rows sorted by value and names them by skill
 * only, so a name alone cannot tell two groups with the same skill apart (a tree-granted copy of a socketed skill).
 * A row goes to the first group in the active skill set that is ticked for Full DPS and runs that skill; each group
 * takes a name once. Rows no group takes (a sub-skill such as Staggering Palm's Projectile) are `unattached`, shown on
 * their own so no code number is hidden. Totals (`Full DoT DPS`, `Best … DPS`) are left out.
 */

import { readPobSkillGroups } from './skill-groups.js'
import { activeSkillSet, type PobSnapshot } from './snapshot.js'

export interface FullDpsRow {
  name: string
  /** PoB's Full DPS contribution (dps × count). */
  value: number
  count: number
}

export interface FullDpsMatch {
  /** Group index (1-based, active skill set) → its rows, in PoB's order. */
  byGroup: Map<number, FullDpsRow[]>
  unattached: FullDpsRow[]
}

/** `2x Skill` → { name: 'Skill', count: 2 }. */
export function parseFullDpsLabel(stat: string): { name: string; count: number } {
  const m = /^(\d+(?:\.\d+)?)x (.+)$/.exec(stat.trim())
  return m ? { name: m[2]!.trim(), count: Number(m[1]) } : { name: stat.trim(), count: 1 }
}

export function matchFullDps(snap: PobSnapshot): FullDpsMatch {
  const raw = activeSkillSet(snap)?.groups ?? []
  const groups = readPobSkillGroups(snap).filter((g) => g.activeSkillSet && g.enabled)
  // Older codes carry no flag on any group: then every group may take a row.
  const anyFlag = raw.some((g) => g.includeInFullDPS)
  const eligible = groups.filter((g) => !anyFlag || raw[g.index - 1]?.includeInFullDPS)
  const byGroup = new Map<number, FullDpsRow[]>()
  const unattached: FullDpsRow[] = []
  for (const r of snap.fullDpsSkills) {
    if (r.value === null || !Number.isFinite(r.value) || /^(Full|Best) .*DPS$/.test(r.stat)) continue
    const { name, count } = parseFullDpsLabel(r.stat)
    const row = { name, value: r.value, count }
    const host = eligible.find((g) => g.skills.includes(name) && !(byGroup.get(g.index) ?? []).some((x) => x.name === name))
    if (host) byGroup.set(host.index, [...(byGroup.get(host.index) ?? []), row])
    else unattached.push(row)
  }
  return { byGroup, unattached }
}

/** The group's own figure: its row for the first skill it runs that has one. */
export function groupFullDps(match: FullDpsMatch, group: { index: number; skills: readonly string[] }): number | undefined {
  const rows = match.byGroup.get(group.index) ?? []
  for (const s of group.skills) {
    const r = rows.find((x) => x.name === s)
    if (r) return r.value
  }
  return undefined
}
