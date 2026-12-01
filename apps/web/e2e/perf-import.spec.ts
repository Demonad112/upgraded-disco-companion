import { devices } from '@playwright/test'
import { PROFILE_URL, expect, installOffline, test } from './fixtures'

// PX11b: import-to-card timing. Mobile profile (4x CPU, ~1.6 Mbps / 165 ms) through CDP, as the PX11 harness (docs/HISTORY.md).
// Local (Pixel 7 emulation, fixture proxy, workers=1): the character heading is visible 2.8-3.0 s after navigation.
// CI runners are slower under the same 4x CPU throttle: 3,748 and 3,810 ms on an unchanged app (#196). The limit is
// the CI worst plus ~18 % for runner noise (owner OK, 2026-11-16), so only a real regression fails. This is not the
// harness's card-paint time (0.8-1.1 s from scripts/perf-import.cjs, which uses a different clock).
// Three cold imports, each in a fresh browser context (clearing caches in one page still left runs 2-3 ~25 % faster
// than the first, which would loosen the budget); the median is checked
// against the unchanged limit, so one slow sample on a noisy runner does not fail main (owner OK, 2026-12-01).
const LIMIT_MS = 4_500
const RUNS = 3

test('import to build card stays under the budget on a throttled phone', async ({ browser, browserName }, info) => {
  test.skip(browserName !== 'chromium' || info.project.name !== 'mobile', 'CDP throttling is Chromium; one project is enough')
  test.setTimeout(150_000)
  const samples: number[] = []
  for (let i = 0; i < RUNS; i++) {
    const context = await browser.newContext({ ...devices['Pixel 7'], baseURL: info.project.use.baseURL })
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await installOffline(page)
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 165, downloadThroughput: 1_013_700, uploadThroughput: 168_750 })
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await page.goto(`character/?import=${encodeURIComponent(PROFILE_URL)}`)
    await page.getByRole('heading', { name: /Main/ }).first().waitFor({ timeout: 30_000 })
    samples.push(await page.evaluate(() => Math.round(performance.now())))
    await context.close()
    expect(errors, 'page errors').toEqual([])
  }
  const median = [...samples].sort((a, b) => a - b)[Math.floor(RUNS / 2)]
  info.annotations.push({ type: 'import-to-card', description: `median ${median} ms (${samples.join(', ')} ms)` })
  expect(median, `import to card median ${median} ms (${samples.join(', ')} ms)`).toBeLessThan(LIMIT_MS)
})
