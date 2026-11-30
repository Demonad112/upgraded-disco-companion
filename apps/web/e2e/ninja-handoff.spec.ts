import { PROFILE_URL, expect, test } from './fixtures'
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
  await expect(help.getByText(/bookmarklet/i)).toHaveCount(0)
  await expect(help.getByRole('link', { name: 'the companion userscript' })).toHaveAttribute('href', /\/tools\/poe2-companion\.user\.js$/)
  const res = await page.request.get(await help.getByRole('link', { name: 'the companion userscript' }).getAttribute('href').then((h) => new URL(h!, page.url()).toString()))
  expect(res.ok()).toBe(true)
  expect(await res.text()).toContain('// ==UserScript==')
})
