import { deflateRawSync } from 'node:zlib'
import { PROFILE_URL, expect, test } from './fixtures'
import { currentCode, mainPayload } from './main-payload'

// NI1 phase 2: a character handed over from poe.ninja by the userscript (localStorage + event) or the bookmarklet
// (#handoff=<base64url deflate-raw>). The tools themselves are tested in test/handoffTools.test.ts; this is the page.

const LS_KEY = 'poe2-ninja-handoff'
const charModel = mainPayload.charModel

const inline = (payload: unknown) => deflateRawSync(Buffer.from(JSON.stringify(payload))).toString('base64url')

/** Fails the test if the page asks the proxy for the character: a hand-off carries it. */
async function noProxy(page: import('@playwright/test').Page) {
  const calls: string[] = []
  await page.route('**/api/character**', (route) => (calls.push(route.request().url()), route.abort()))
  return calls
}

test('a #handoff= link (bookmarklet) opens the poe.ninja character with no server, then clears the hash', async ({ page }) => {
  const calls = await noProxy(page)
  await page.goto(`character/#handoff=${inline({ v: 1, code: charModel.pathOfBuildingExport, charModel, url: PROFILE_URL, at: Date.now() })}`)
  await expect(page.getByRole('heading', { name: /Main/ }).first()).toBeVisible({ timeout: 30_000 })
  expect(new URL(page.url()).hash).not.toContain('handoff')
  expect(calls).toEqual([])
})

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

test('an old hand-off link says to press the button again instead of loading', async ({ page }) => {
  await page.goto(`character/#handoff=${inline({ v: 1, code: currentCode, at: Date.now() - 11 * 60_000 })}`)
  await expect(page.getByText(/more than 10 minutes old/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy link' })).toHaveCount(0)
})

test('the help panel gives the userscript link and a bookmarklet to copy', async ({ page }) => {
  await page.goto('character/')
  const help = page.getByTestId('ninja-handoff-help')
  await help.getByText('Open characters from poe.ninja without pasting').click()
  await expect(help.getByRole('link', { name: 'the companion userscript' })).toHaveAttribute('href', /\/tools\/poe2-companion\.user\.js$/)
  await expect(help.getByRole('textbox', { name: 'Bookmarklet' })).toHaveValue(/^javascript:/)
  const res = await page.request.get(await help.getByRole('link', { name: 'the companion userscript' }).getAttribute('href').then((h) => new URL(h!, page.url()).toString()))
  expect(res.ok()).toBe(true)
  expect(await res.text()).toContain('// ==UserScript==')
})
