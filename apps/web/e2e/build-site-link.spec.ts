import { mainCode } from './main-payload'
import { expect, test } from './fixtures'

// A build-site link in the paste box is resolved to its code through the proxy (route-mocked here), then analysed like a
// pasted code. The same reference code as the other specs, so the analysis is the known one.
test('a pobb.in link in the poe.ninja box fetches the code and analyses it', async ({ page }) => {
  const calls: string[] = []
  await page.route(/\/api\/pob-link/, async (route) => {
    calls.push(route.request().url())
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: mainCode }) })
  })
  await page.goto('character/')
  await page.getByLabel('Character model JSON or Path of Building code').fill('https://pobb.in/_f7tT-Q58NvD')
  await page.getByRole('button', { name: 'Analyse pasted data' }).click()
  await expect(page.locator('#showcase-title')).toContainText(/^A .+ using /, { timeout: 30_000 })
  await expect(page.locator('.bc-top')).toContainText('From a Path of Building code')
  expect(calls).toHaveLength(1)
  expect(calls[0]).toContain('site=pobbin&id=_f7tT-Q58NvD')
})

test('a Maxroll link in the PoB2 box works too, and a failed link shows the proxy message', async ({ page }) => {
  await page.route(/\/api\/pob-link/, (route) =>
    route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'That link has no build.' }) }),
  )
  await page.goto('character/')
  await page.getByLabel('Path of Building 2 code').fill('https://maxroll.gg/poe2/pob/d71zlp03')
  await page.getByRole('button', { name: 'Analyse PoB2 code' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'That link has no build.' })).toBeVisible()
})

test('a poe.ninja pob link still says to copy the code, with no request', async ({ page }) => {
  let hit = false
  await page.route(/\/api\/pob-link/, (route) => ((hit = true), route.abort()))
  await page.goto('character/')
  await page.getByLabel('Character model JSON or Path of Building code').fill('https://poe.ninja/poe2/pob/1a2b3c')
  await page.getByRole('button', { name: 'Analyse pasted data' }).click()
  await expect(page.locator('main [role=alert]:not(:empty)').first()).toContainText('copy its PoB code')
  expect(hit).toBe(false)
})
