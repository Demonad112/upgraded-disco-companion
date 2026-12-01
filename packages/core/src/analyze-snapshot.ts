/**
 * The analysis of a read Path of Building snapshot (PB-6, core half).
 *
 * `analyzeSnapshot` takes a `PobSnapshot`, the code read once, and answers with the same `Analysis` as
 * `analyzeCharacter(await pobToCharModel(code), { source: 'pob-export' })`, plus `figures`: the headline numbers,
 * each with where it came from.
 *
 *   - A number the code carries (`<PlayerStat>`) is read from the snapshot as given: provenance `pob-export`.
 *   - A number the code does not carry, which PoB's engine answered (`options.engine`): `pob-calc`.
 *   - A number only the text mini-calc can give: `estimate`. The analysis itself produces none (the mini-calc
 *     runs in the upgrade cards), so no figure here carries it today; the type allows it for the web wiring.
 *   - Anything none of them answers is `value: null` with a `missing` reason, never a guess or a zero.
 *
 * What is not ported yet is delegated, not copied: the snapshot goes through `snapshotToCharModel` and the existing
 * pipeline (`analyzeModel`), which is handed the snapshot so the code is not decoded twice. `CharModel` stays until
 * the web wiring and its removal (the follow-up rows of PB-6).
 */

import { analyzeModel, type Analysis, type AnalyzeOptions } from './analyze.js'
import type { Provenance } from './model/types.js'
import { readPlayerStats } from './pob/export.js'
import { snapshotToCharModel } from './pob/to-model.js'
import type { PobSnapshot } from './pob/snapshot.js'

/** One headline number with its source, or the reason it is missing. */
export interface SnapshotFigure {
  /** Stable id: the `<PlayerStat>` name for a code figure (`Life`), `skill:<name>` for a skill's damage. */
  key: string
  label: string
  /** Null when no source answers; `missing` then says why. */
  value: number | null
  provenance: Provenance | null
  /** Why `value` is null. Absent when there is a value. */
  missing?: string
}

export interface SnapshotAnalysis extends Analysis {
  figures: SnapshotFigure[]
}

export interface AnalyzeSnapshotOptions extends AnalyzeOptions {
  /** The code the snapshot was read from, kept on the model (`pathOfBuildingExport`) as `pobToCharModel` does. */
  code?: string
}

/** The code's own headline stats, in reading order. */
const HEADLINE: ReadonlyArray<readonly [key: string, label: string]> = [
  ['Life', 'Life'],
  ['EnergyShield', 'Energy shield'],
  ['Mana', 'Mana'],
  ['Spirit', 'Spirit'],
  ['Armour', 'Armour'],
  ['Evasion', 'Evasion'],
  ['FireResist', 'Fire resistance'],
  ['ColdResist', 'Cold resistance'],
  ['LightningResist', 'Lightning resistance'],
  ['ChaosResist', 'Chaos resistance'],
  ['TotalEHP', 'Effective health pool'],
]

const NOT_IN_CODE = 'Not among the PlayerStat values this code carries, so it is shown as missing, not as zero.'

function figuresOf(snapshot: PobSnapshot, analysis: Analysis): SnapshotFigure[] {
  const stats = readPlayerStats(snapshot)
  const out: SnapshotFigure[] = HEADLINE.map(([key, label]) => {
    const value = stats[key]
    return value === undefined
      ? { key, label, value: null, provenance: null, missing: NOT_IN_CODE }
      : { key, label, value, provenance: 'pob-export' }
  })
  for (const s of analysis.dps.skills) {
    out.push({ key: `skill:${s.name}`, label: `${s.name} damage per second`, value: s.totalDps, provenance: s.provenance })
  }
  if (!analysis.dps.skills.length) {
    out.push({
      key: 'skill:main',
      label: 'Main skill damage per second',
      value: null,
      provenance: null,
      missing: analysis.dps.unresolved ?? 'The code carries no damage figure and PoB’s engine did not answer.',
    })
  }
  return out
}

export async function analyzeSnapshot(snapshot: PobSnapshot, options: AnalyzeSnapshotOptions = {}): Promise<SnapshotAnalysis> {
  const { code, ...rest } = options
  const model = snapshotToCharModel(snapshot, code)
  // The snapshot is passed along, so the code is read once; without `code` the model carries no export text.
  const analysis = await analyzeModel(model, { ...rest, source: 'pob-export' }, snapshot)
  return { ...analysis, figures: figuresOf(snapshot, analysis) }
}
