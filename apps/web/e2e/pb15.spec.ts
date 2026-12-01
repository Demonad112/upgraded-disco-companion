import { deflateSync, inflateSync } from 'node:zlib'
import { ownCode } from './main-payload'
import { expect, openTab, test } from './fixtures'

/**
 * PB-15 (docs/plans/next-analysis.md §4 rows 8-11): the league a code was last imported from, the build notes as
 * plain text, per-item requirements and gem levels. Codes open through `#pob=`.
 */

const b64 = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_')

/** The reference code with its notes replaced, its attributes and level cut so some item cannot be worn, and one gem corrupted down. */
function edited(code: string): string {
  let xml = inflateSync(Buffer.from(code.replace(/-/g, '+').replace(/_/g, '/'), 'base64')).toString('utf8')
  const notes = 'Swap to the second set for bosses. &lt;img src=x onerror=&quot;document.title=&#39;pwned&#39;&quot;&gt; &lt;b&gt;bold&lt;/b&gt;'
  xml = /<Notes>[\s\S]*?<\/Notes>/.test(xml) ? xml.replace(/<Notes>[\s\S]*?<\/Notes>/, `<Notes>${notes}</Notes>`) : xml.replace('</PathOfBuilding2>', `<Notes>${notes}</Notes></PathOfBuilding2>`)
  for (const stat of ['Str', 'Dex', 'Int']) xml = xml.replace(new RegExp(`(<PlayerStat stat="${stat}" value=")[\\d.]+"`), '$11"')
  xml = xml.replace(/corruptLevel="0"/, 'corruptLevel="-1"')
  return b64(deflateSync(Buffer.from(xml, 'utf8')))
}

test('build notes show as plain text, never as HTML', async ({ page }) => {
  await page.goto(`character/#pob=${edited(ownCode)}&box=pob&config=own`)
  await openTab(page, 'sheet')
  const notes = page.locator('#sheet-notes [data-outline-field="notes"]')
  await expect(notes).toBeVisible({ timeout: 30_000 })
  await expect(notes).toContainText('<img src=x onerror=')
  await expect(notes).toContainText('<b>bold</b>')
  await expect(page.locator('#sheet-notes img, #sheet-notes b')).toHaveCount(0)
  expect(await page.title()).not.toBe('pwned')
})

test('a code with no notes shows no notes box, and the reference league reads as imported', async ({ page }) => {
  await page.goto(`character/#pob=${ownCode}&box=pob&config=own`)
  await openTab(page, 'sheet')
  await expect(page.locator('[data-outline-field="league"]')).toContainText('Forbidden Rites', { timeout: 30_000 })
  await expect(page.locator('#sheet-notes')).toHaveCount(0)
  await expect(page.getByTestId('character-sheet')).not.toContainText(/stale/i)
})

test('Detail checks name the items the attributes cannot carry, and the corrupted gem level', async ({ page }) => {
  await page.goto(`character/#pob=${edited(ownCode)}&box=pob&config=own`)
  await openTab(page, 'advanced')
  await page.locator('#detail-checks summary').first().click()
  await expect(page.locator('[data-audit="item-requirements"] li').first()).toContainText(/needs .*you (have|are level)/, { timeout: 30_000 })
  await expect(page.locator('[data-audit="gem-levels"]')).toContainText('corruption -1')
})

test('Detail checks count the levels a gem is behind your level, and say which gems they cannot check', async ({ page }) => {
  // The reference character is level 90 and runs Tempest Bell at 19 (a gem levels to 20 by itself).
  await page.goto(`character/#pob=${ownCode}&box=pob&config=own`)
  await openTab(page, 'advanced')
  await page.locator('#detail-checks summary').first().click()
  const gems = page.locator('[data-audit="gem-levels"]')
  await expect(gems.locator('li', { hasText: 'Tempest Bell' })).toContainText('1 level behind your level', { timeout: 30_000 })
  await expect(gems.locator('[data-gem-not-checked]')).toContainText('not checked')
})
