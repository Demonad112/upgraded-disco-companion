/** PB-13: quest rewards the code has not taken, compared with PoB's reward list (`tree.characterBase.questRewards`). */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { buildCharacterOutline } from '../../src/outline/build.js'
import { readPobSnapshotFromCode } from '../../src/pob/export.js'
import { activeConfigSet } from '../../src/pob/snapshot.js'
import { PassiveTree, type PassiveTreeData } from '../../src/tree/index.js'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
const tree = new PassiveTree(JSON.parse(readFileSync(here('../../../data/generated/passive-tree.json'), 'utf8')) as PassiveTreeData)
const codeOf = (name: string) => readFileSync(here(`../reference/${name}/code.txt`), 'utf8').trim()

describe.each(['ninja-default', 'pob2-own'])('quest gaps: %s', (name) => {
  it('finds none: the reference character took every configurable reward', async () => {
    const snap = await readPobSnapshotFromCode(codeOf(name))
    expect(buildCharacterOutline(snap, { box: 'pob', config: 'own', tree }).config.questGaps).toEqual([])
  })
})

describe('quest gaps from saved inputs', () => {
  it('counts a stat reward saved off and a choice with no pick as not taken, and says why when nothing can be compared', async () => {
    const snap = await readPobSnapshotFromCode(codeOf('pob2-own'))
    const stat = tree.characterBase!.questRewards.find((q) => q.stat)!
    const set = activeConfigSet(snap)!
    set.inputs[stat.key] = false
    const choice = tree.characterBase!.questRewards.find((q) => q.options && set.inputs[q.key] !== undefined)!
    delete set.inputs[choice.key]
    const o = buildCharacterOutline(snap, { box: 'pob', config: 'own', tree })
    expect(o.config.questGaps.map((g) => [g.key, g.value, g.provenance])).toEqual([
      [`questGap:${stat.key}`, stat.stat, 'pob-export'],
      [`questGap:${choice.key}`, `one of: ${choice.options!.join(' / ')}`, 'pob-export'],
    ])
    expect(buildCharacterOutline(snap, { box: 'pob', config: 'own' }).config.questGaps[0]).toMatchObject({ provenance: 'missing', reason: 'the passive tree data is not loaded' })
    expect(buildCharacterOutline(snap, { box: 'pob', config: 'none', tree }).config.questGaps[0]).toMatchObject({ provenance: 'missing' })
  })
})
