import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { buildCharacterOutline, readPobSnapshotFromCode } from '@poe2/core'
import { outlineToHtml, outlineToMarkdown, quickStats, sheetFileName, valueText } from '@/lib/sheetExport'
import { diffOutlines } from '@/lib/outlineDiff'

const read = (ref: string) => readFileSync(fileURLToPath(new URL(`../../../packages/core/test/reference/${ref}/code.txt`, import.meta.url)), 'utf8').trim()
const own = buildCharacterOutline(await readPobSnapshotFromCode(read('pob2-own')), { box: 'pob', config: 'own' })
const ninja = buildCharacterOutline(await readPobSnapshotFromCode(read('ninja-default')), { box: 'ninja', config: 'ninja' })
const extras = { shareLink: 'https://x.test/character/#pob=abc', dataRevision: 'r1', pobPin: '7d6f530cbd', engine: null, generatedAt: '2026-11-30T12:00:00.000Z' }

describe('downloaded character sheet', () => {
  const md = outlineToMarkdown(own, extras)
  const html = outlineToHtml(own, extras, 'CODE')

  it('leads with quick stats whose every value is the outline’s, as read', () => {
    const q = quickStats(own)
    const life = own.defensive.find((f) => f.key === 'life')!
    expect(q.find((f) => f.key === 'life')!.value).toBe(life.value)
    expect(q[0]!.value).toBe(own.skills.find((g) => g.main)!.dps.value)
    for (const f of q) {
      expect(md).toContain(valueText(f))
      expect(html).toContain(valueText(f).replace(/&/g, '&amp;'))
    }
    expect(md.indexOf('## Quick stats')).toBeLessThan(md.indexOf('## Skills'))
  })

  it('names its sources and freshness, and carries the link; the HTML is self-contained', () => {
    expect(md).toContain('game data r1 · PoB pin 7d6f530 · PoB engine not run')
    expect(md).toContain(extras.shareLink)
    expect(html).not.toMatch(/<(script|link)\b/)
    expect(html).toContain('@media print')
    expect(html).toContain('<textarea readonly>CODE</textarea>')
  })

  it('lists the sub-skill Full DPS rows no group names', () => {
    expect(md).toContain('Projectile (sub-skill)')
  })

  it('escapes item text in the HTML', () => {
    expect(outlineToHtml({ ...own, identity: { ...own.identity, name: { ...own.identity.name, provenance: 'pob-export', value: '<b>x</b>' } } }, extras)).toContain('&lt;b&gt;x&lt;/b&gt;')
  })

  it('names the file by character, class and date', () => {
    expect(sheetFileName(own, 'html', new Date('2026-11-30T00:00:00Z'))).toMatch(/-2026-11-30-poe2-sheet\.html$/)
  })
})

describe('compare two builds', () => {
  it('lists changed numbers with the change, and nothing for a build against itself', () => {
    expect(diffOutlines(own, own)).toEqual({ stats: [], gear: [] })
    const d = diffOutlines(ninja, own)
    const life = d.stats.find((r) => r.label === 'Life')
    if (life) expect(life.delta).toBeCloseTo(life.b! - life.a!)
    expect(d.stats.length).toBeGreaterThan(0)
  })
})
