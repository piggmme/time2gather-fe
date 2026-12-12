import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
import { createNavigationFixture } from './navigation-fixture.mjs'
import { startBrowserTestApp } from './browser-test-app.mjs'

let defaultReads = 0
let directReads = 0
let versionChecks = 0
const defaultWeb = createNavigationFixture({
  transformMeeting: (data) => {
    defaultReads++
    return { ...data, meetingVersion: 1 }
  },
})
const directApi = createNavigationFixture({
  transformMeeting: (data) => {
    directReads++
    return { ...data, meetingVersion: 1 }
  },
  getMeetingVersion: () => {
    versionChecks++
    return 1
  },
})
const start = async (fixture) => {
  await new Promise(resolve => fixture.server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${fixture.server.address().port}`
}

let app
let browser
let context
try {
  const [fallback, direct] = await Promise.all([start(defaultWeb), start(directApi)])
  process.env.MEETING_SSR_API_URL = direct + '/api'
  app = await startBrowserTestApp(fallback)
  const path = '/meetings/mtg_ssrorigintest'
  const first = await fetch(app.origin + path)
  assert.equal(first.status, 200)
  await first.text()
  assert.equal(directReads, 1, 'initial detail must use the configured server origin')
  assert.equal(defaultReads, 0)
  const second = await fetch(app.origin + path + '?lang=de')
  assert.equal(second.status, 200)
  await second.text()
  assert.equal(directReads, 1)
  assert.equal(versionChecks, 1, 'cache revalidation must use the same server origin')

  browser = await chromium.launch()
  context = await browser.newContext()
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin === app.origin && url.pathname.startsWith('/api/')) {
      await route.fulfill({ response: await route.fetch({ url: fallback + url.pathname + url.search }) })
    } else if (url.origin === app.origin) await route.continue()
    else await route.abort()
  })
  const page = await context.newPage()
  const refresh = page.waitForRequest(req => new URL(req.url()).pathname === '/api/v1/meetings/mtg_ssrorigintest')
  await page.goto(app.origin + path)
  await page.locator('[data-has-actions]').first().waitFor()
  await page.locator('[data-has-actions]').first().evaluate(() => {
    window.dispatchEvent(new CustomEvent('time2gather:meeting-profile-changed', { detail: { code: 'mtg_ssrorigintest' } }))
  })
  assert.equal(new URL((await refresh).url()).origin, app.origin, 'browser detail must stay same-origin')
  console.log('Server detail and version routes use the configured origin. Browser detail stays same-origin.')
} finally {
  await context?.unrouteAll({ behavior: 'ignoreErrors' })
  await browser?.close()
  app?.child.kill()
  for (const { server } of [defaultWeb, directApi]) {
    server.closeAllConnections()
    server.close()
  }
}
