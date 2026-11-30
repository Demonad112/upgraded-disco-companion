/** NI1 A3 rows 1 and 2 in the UI: the as-of line with its re-import hint, and the inactive bonded list. */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { normalizeItems, type Analysis } from '@poe2/core'
import { FreshnessLine, InactiveBondedNote } from '@/components/character/FreshnessLine'

const model = {
  updatedUtc: '2026-11-28T12:15:14Z',
  lastCheckedUtc: '2026-11-30T02:04:51Z',
  enableBondedMods: false,
  items: [{ itemSlot: 1, itemData: { name: 'Hypnotic Keep', bondedMods: ['+40 to maximum Life', '+40 to maximum Mana'] } }],
}
const analysis = (m: object) => ({ model: m, items: normalizeItems(m as never) }) as unknown as Analysis
const html = (el: React.ReactElement) => renderToStaticMarkup(el)

describe('FreshnessLine', () => {
  it('shows the as-of date and the re-import hint', () => {
    const out = html(createElement(FreshnessLine, { analysis: analysis(model) }))
    expect(out).toContain('As of 2026-11-28')
    expect(out).toContain('re-import')
    expect(out.toLowerCase()).not.toContain('stale')
  })
  it('renders nothing for a code (no timestamps)', () => {
    expect(html(createElement(FreshnessLine, { analysis: analysis({}) }))).toBe('')
  })
})

describe('InactiveBondedNote', () => {
  it('lists the helmet lines as inactive with the reason', () => {
    const out = html(createElement(InactiveBondedNote, { analysis: analysis(model) }))
    expect(out).toContain('Hypnotic Keep')
    expect(out).toContain('+40 to maximum Life, +40 to maximum Mana (inactive)')
    expect(out).toContain('not counted')
  })
  it('renders nothing when bonded mods are on', () => {
    expect(html(createElement(InactiveBondedNote, { analysis: analysis({ ...model, enableBondedMods: true }) }))).toBe('')
  })
})
