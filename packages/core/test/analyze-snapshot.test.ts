/**
 * PB-6 (core half): `analyzeSnapshot` on the reference builds.
 *
 * It must answer exactly what `analyzeCharacter(pobToCharModel(code), { source: 'pob-export' })` answers today, and
 * label each headline figure by where it came from: the code (`pob-export`), PoB's engine (`pob-calc`), or missing
 * with a reason.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { analyzeCharacter } from '../src/analyze.js'
import { analyzeSnapshot } from '../src/analyze-snapshot.js'
import { readPobSnapshotFromCode } from '../src/pob/export.js'
import { pobToCharModel } from '../src/pob/to-model.js'
import type { PobEngineResult } from '../src/pob/engine.js'
import { mainTiers } from './helpers/main-build.js'

const REFERENCES = ['ninja-default', 'pob2-own'] as const

function load(name: string) {
  const dir = new URL(`./reference/${name}/`, import.meta.url)
  const code = readFileSync(new URL('code.txt', dir), 'utf8').trim()
  const oracle = JSON.parse(readFileSync(new URL('oracle.json', dir), 'utf8'))
  const groups = JSON.parse(readFileSync(new URL('groups.oracle.json', dir), 'utf8'))
  const engine: PobEngineResult = { pobVersion: oracle.pobVersion, pinCommit: oracle.pinCommit, snapshot: { loadError: null, stats: oracle.stats }, groups }
  return { code, engine }
}

describe.each(REFERENCES)('analyzeSnapshot: %s', (name) => {
  const { code, engine } = load(name)

  for (const withEngine of [false, true]) {
    it(`matches analyzeCharacter on the converted model${withEngine ? ' with the engine' : ''}`, async () => {
      const options = { tiers: mainTiers, ...(withEngine ? { engine } : {}) }
      const snapshot = await readPobSnapshotFromCode(code)
      const { figures, ...got } = await analyzeSnapshot(snapshot, { ...options, code })
      const want = await analyzeCharacter(await pobToCharModel(code), { ...options, source: 'pob-export' })
      expect(got).toEqual(want)
      expect(figures.length).toBeGreaterThan(0)
    })
  }

  it('reads the code’s numbers as pob-export and the engine’s additions as pob-calc', async () => {
    const snapshot = await readPobSnapshotFromCode(code)
    const withEngine = await analyzeSnapshot(snapshot, { code, engine })
    const life = withEngine.figures.find((f) => f.key === 'Life')!
    expect(life).toMatchObject({ provenance: 'pob-export' })
    expect(life.value).toBe(snapshot.playerStats.Life)
    const main = withEngine.figures.find((f) => f.key === `skill:${withEngine.dps.primary!.name}`)!
    expect(main.provenance).toBe('pob-export')
    const calc = withEngine.figures.filter((f) => f.key.startsWith('skill:') && f.provenance === 'pob-calc')
    expect(calc.length).toBeGreaterThan(0)
    // Without the engine nothing is labelled pob-calc.
    const plain = await analyzeSnapshot(snapshot, { code })
    expect(plain.figures.some((f) => f.provenance === 'pob-calc')).toBe(false)
  })

  it('reads the code once: without `code` the analysis still has the code’s stats', async () => {
    const snapshot = await readPobSnapshotFromCode(code)
    const a = await analyzeSnapshot(snapshot)
    expect(a.model.pathOfBuildingExport).toBeUndefined()
    expect(a.pobStats?.Life).toBe(snapshot.playerStats.Life)
    expect(a.source).toBe('pob-export')
  })

  it('shows a stat the code lacks as missing with a reason, never zero', async () => {
    const snapshot = await readPobSnapshotFromCode(code)
    const { Spirit: _spirit, ...playerStats } = snapshot.playerStats
    const a = await analyzeSnapshot({ ...snapshot, playerStats }, { code })
    const spirit = a.figures.find((f) => f.key === 'Spirit')!
    expect(spirit.value).toBeNull()
    expect(spirit.provenance).toBeNull()
    expect(spirit.missing).toMatch(/not as zero/)
  })

  it('does not write to the snapshot', async () => {
    const snapshot = await readPobSnapshotFromCode(code)
    const before = structuredClone(snapshot)
    await analyzeSnapshot(snapshot, { code, engine })
    expect(snapshot).toEqual(before)
  })
})

describe('analyzeSnapshot without a main skill figure', () => {
  it('names the main skill damage as missing with the reason', async () => {
    const { code } = load('ninja-default')
    const snapshot = await readPobSnapshotFromCode(code)
    const { TotalDPS: _t, TotalDotDPS: _d, CombinedDPS: _c, ...playerStats } = snapshot.playerStats
    const a = await analyzeSnapshot({ ...snapshot, playerStats, fullDpsSkills: [] }, { code })
    const dmg = a.figures.filter((f) => f.key.startsWith('skill:'))
    if (!a.dps.skills.length) {
      expect(dmg).toEqual([expect.objectContaining({ key: 'skill:main', value: null, provenance: null })])
      expect(dmg[0]!.missing).toBeTruthy()
    } else {
      expect(dmg.every((f) => f.provenance !== null)).toBe(true)
    }
  })
})
