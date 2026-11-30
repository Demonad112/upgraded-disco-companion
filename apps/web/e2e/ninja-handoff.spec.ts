import { PROFILE_URL, expect, openTab, test } from './fixtures'
import { currentCode, mainPayload } from './main-payload'

// NI1 phase 2: a character handed over from poe.ninja by the userscript (localStorage + event). The script itself is
// tested in test/handoffTools.test.ts; this is the page.

const LS_KEY = 'poe2-ninja-handoff'
const charModel = mainPayload.charModel

/** Fails the test if the page asks the proxy for the character: a hand-off carries it. */
async function noProxy(page: import('@playwright/test').Page) {
  const calls: string[] = []
  await page.route('**/api/character**', (route) => (calls.push(route.request().url()), route.abort()))
  return calls
}

test('#handoff (userscript) reads the stored hand-off once and removes it', async ({ page }) => {
  const calls = await noProxy(page)
  await page.addInitScript(
    ([key, json]) => {
      // Only on the first load, as the userscript writes it once.
      if (sessionStorage.getItem('handoff-seeded')) return
      sessionStorage.setItem('handoff-seeded', '1')
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(json), at: Date.now() }))
    },
    [LS_KEY, JSON.stringify({ v: 1, code: charModel.pathOfBuildingExport, charModel, url: PROFILE_URL })] as const,
  )
  await page.goto('character/#handoff')
  await expect(page.getByRole('heading', { name: /Main/ }).first()).toBeVisible({ timeout: 30_000 })
  expect(new URL(page.url()).hash).not.toContain('handoff')
  expect(await page.evaluate((k) => localStorage.getItem(k), LS_KEY)).toBeNull()
  expect(calls).toEqual([])
})

test('a hand-off with extras (userscript 1.2.0) still imports, and its extras are kept for later', async ({ page }) => {
  const calls = await noProxy(page)
  const extras = {
    capturedWith: 'poe2-companion 1.2.0',
    resources: [{ url: 'https://poe.ninja/poe2/api/data/index-state', status: 'ok', bytes: 20, json: { leagues: [] } }, { url: 'https://poe.ninja/api/x', status: 'not-json' }],
    page: { pageText: 'Equipment', sections: [{ title: 'Equipment', text: 'Helmet' }], tooltips: [{ label: 'Hood', text: '+50 to maximum Life' }] },
  }
  await page.addInitScript(
    ([key, json]) => {
      if (sessionStorage.getItem('handoff-seeded')) return
      sessionStorage.setItem('handoff-seeded', '1')
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(json), at: Date.now() }))
    },
    [LS_KEY, JSON.stringify({ v: 1, code: charModel.pathOfBuildingExport, charModel, url: PROFILE_URL, extras })] as const,
  )
  await page.goto('character/#handoff')
  await expect(page.getByRole('heading', { name: /Main/ }).first()).toBeVisible({ timeout: 30_000 })
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('poe2-ninja-extras') ?? 'null'))
  expect(kept).toEqual(expect.objectContaining({ url: PROFILE_URL, extras }))
  expect(calls).toEqual([])
})

test("the userscript's event loads a code-only hand-off into a page that is already open", async ({ page }) => {
  await page.goto('character/')
  await expect(page.getByRole('heading', { name: /Character/ }).first()).toBeVisible()
  await page.evaluate(
    ([key, code]) => {
      localStorage.setItem(key, JSON.stringify({ v: 1, code, at: Date.now() }))
      window.dispatchEvent(new CustomEvent('poe2-ninja-handoff'))
    },
    [LS_KEY, currentCode] as const,
  )
  // Code alone imports like the #pob= link: a PoB code on poe.ninja's baseline, which offers the same share link.
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible({ timeout: 30_000 })
  expect(await page.evaluate((k) => localStorage.getItem(k), LS_KEY)).toBeNull()
})

test('an old hand-off says to press the button again instead of loading', async ({ page }) => {
  await page.addInitScript(
    ([key, code]) => localStorage.setItem(key, JSON.stringify({ v: 1, code, at: Date.now() - 11 * 60_000 })),
    [LS_KEY, currentCode] as const,
  )
  await page.goto('character/#handoff')
  await expect(page.getByText(/more than 10 minutes old/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy link' })).toHaveCount(0)
})

test('the help panel gives the userscript setup and use, and no bookmarklet', async ({ page }) => {
  await page.goto('character/')
  const help = page.getByTestId('ninja-handoff-help')
  await help.getByText('Open characters from poe.ninja without pasting').click()
  await expect(help.getByRole('heading', { name: 'Set up once' })).toBeVisible()
  await expect(help.getByRole('heading', { name: 'Use it' })).toBeVisible()
  await expect(help.getByText(/Save character sheet/)).toBeVisible()
  await expect(help.getByText(/bookmarklet/i)).toHaveCount(0)
  await expect(help.getByRole('link', { name: 'the companion userscript' })).toHaveAttribute('href', /\/tools\/poe2-companion\.user\.js$/)
  const res = await page.request.get(await help.getByRole('link', { name: 'the companion userscript' }).getAttribute('href').then((h) => new URL(h!, page.url()).toString()))
  expect(res.ok()).toBe(true)
  expect(await res.text()).toContain('// ==UserScript==')
})

test('a hand-off fills the sheet rows the code cannot carry from the poe.ninja model, and the code wins elsewhere', async ({ page }) => {
  await noProxy(page)
  const model = {
    ...charModel,
    account: 'Demonad112#2589',
    league: 'Forbidden Rites',
    defensiveStats: { ...(charModel.defensiveStats as object), ward: 854, itemRarity: 15, deflectEffect: 40, coldResistanceMax: 80 },
  }
  await page.addInitScript(
    ([key, json]) => localStorage.setItem(key, JSON.stringify({ ...JSON.parse(json), at: Date.now() })),
    [LS_KEY, JSON.stringify({ v: 1, code: charModel.pathOfBuildingExport, charModel: model, url: PROFILE_URL })] as const,
  )
  await page.goto('character/#handoff')
  await expect(page.getByRole('heading', { name: /Main/ }).first()).toBeVisible({ timeout: 30_000 })
  await openTab(page, 'sheet')
  const row = (key: string) => page.locator(`#panel-sheet [data-outline-field="${key}"]`)
  await expect(row('runicWard')).toHaveAttribute('data-provenance', 'ninja')
  await expect(row('runicWard')).toContainText('854')
  await expect(row('itemRarity')).toHaveAttribute('data-provenance', 'ninja')
  await expect(row('deflectEffect')).toContainText('40')
  await expect(row('coldMaxResist')).toContainText('80')
  await expect(row('account')).toContainText('Demonad112#2589')
  await expect(row('life')).toHaveAttribute('data-provenance', 'pob-export')
  await expect(page.getByTestId('sheet-needs-code')).toHaveCount(0)
})
