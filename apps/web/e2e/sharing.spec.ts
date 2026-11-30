import { PROFILE_URL, expect, openTab, test } from './fixtures'
import { currentCode, mainPayload } from './main-payload'

const importUrl = `character/?import=${encodeURIComponent(PROFILE_URL)}`

async function importCharacter(page: import('@playwright/test').Page) {
  await page.goto(importUrl)
  await expect(page.getByRole('heading', { name: /Main/ }).first()).toBeVisible({ timeout: 30_000 })
}

test('"Copy link" on a poe.ninja import copies a #pob= link that carries the build, not a refetch', async ({ page }) => {
  await page.addInitScript(() => {
    // Deterministic across devices: no share sheet, and a clipboard we can read back.
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (t: string) => void ((window as unknown as { copied: string }).copied = t) },
      configurable: true,
    })
  })
  // poe.ninja import is blocked, so a ninja character arrives by the userscript hand-off, which carries its PoB code.
  await page.addInitScript(
    ([json]) => localStorage.setItem('poe2-ninja-handoff', JSON.stringify({ ...JSON.parse(json), at: Date.now() })),
    [JSON.stringify({ v: 1, code: currentCode, charModel: mainPayload.charModel, url: PROFILE_URL })] as const,
  )
  await page.goto('character/#handoff')
  await expect(page.getByRole('heading', { name: /Main/ }).first()).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.getByText('Link copied')).toBeVisible()
  const copied = await page.evaluate(() => (window as unknown as { copied: string }).copied)
  // The `?import=` link refetched poe.ninja, which blocks it: the opened page was an empty import box.
  const hash = new URLSearchParams(new URL(copied).hash.slice(1))
  expect(hash.get('pob')).toBe(currentCode)
  // The poe.ninja box is the default, so the link names a box only for the PoB2 one.
  expect(hash.get('box')).toBeNull()
  expect(hash.get('nf')).toBeTruthy()
})

test('an old ?import= link that poe.ninja refuses says why instead of an empty box', async ({ page }) => {
  await page.route('**/api/character**', (route) => route.fulfill({ status: 502, body: '{"error":"challenge"}' }))
  await page.goto(importUrl)
  await expect(page.getByText(/poe\.ninja blocks those requests/)).toBeVisible({ timeout: 30_000 })
})

test('a #pob= link opens the character with no server, then hands back the same link', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (t: string) => void ((window as unknown as { copied: string }).copied = t) },
      configurable: true,
    })
  })
  // No poe.ninja call: the code is the whole payload.
  let proxied = false
  await page.route('**/api/character**', (route) => ((proxied = true), route.abort()))
  await page.goto(`character/#pob=${currentCode}`)
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible({ timeout: 30_000 })
  // Read once, then the hash goes back to naming the open tab.
  expect(new URL(page.url()).hash).not.toContain('pob=')
  await page.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.getByText('Link copied')).toBeVisible()
  const copied = await page.evaluate(() => (window as unknown as { copied: string }).copied)
  expect(new URL(copied).hash).toBe(`#pob=${currentCode}`)
  expect(proxied).toBe(false)
})

test('two imported characters can be compared', async ({ page }) => {
  await importCharacter(page)
  // Wait for this character's snapshot, then add a second character as if it
  // had been imported before.
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('poe2-endgame-companion:v1')?.includes('"snapshots":[{') ?? false))
    .toBe(true)
  await page.evaluate(() => {
    const key = 'poe2-endgame-companion:v1'
    const state = JSON.parse(localStorage.getItem(key)!)
    const mine = state.character.snapshots[0]
    state.character.snapshots.push({ ...mine, key: 'Other/Bob', life: mine.life + 500, at: '2026-09-01T00:00:00Z' })
    localStorage.setItem(key, JSON.stringify(state))
    const recentsKey = 'poe2-endgame-companion:recent-characters:v1'
    const recents = JSON.parse(localStorage.getItem(recentsKey) ?? '[]')
    recents.push({ url: 'https://poe.ninja/poe2/profile/Other/x/character/Bob', key: 'Other/Bob', name: 'Bob', className: null, level: 80, at: '2026-09-01T00:00:00Z' })
    localStorage.setItem(recentsKey, JSON.stringify(recents))
  })
  await page.reload()
  await expect(page.getByRole('heading', { name: /Main/ }).first()).toBeVisible({ timeout: 30_000 })
  await openTab(page, 'progress')
  const panel = page.locator('details#compare')
  await panel.locator('summary').click()
  await expect(panel.getByRole('columnheader', { name: /Bob/ })).toBeVisible()
  await expect(panel.getByRole('rowheader', { name: 'Life' })).toBeVisible()
})
