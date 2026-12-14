import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { Firestore } from '@google-cloud/firestore'
import { chromium, expect, webkit } from '@playwright/test'
import { createNavigationFixture } from './navigation-fixture.mjs'
import { startBrowserTestApp } from './browser-test-app.mjs'
import { waitForServer } from './wait-for-server.mjs'

const emulator = process.env.PUBLIC_FIRESTORE_EMULATOR_HOST
if (emulator && !/^127\.0\.0\.1:\d+$/.test(emulator)) throw new Error('A disposable local emulator is required')
if (emulator) process.env.FIRESTORE_EMULATOR_HOST = emulator
const db = emulator ? new Firestore({ projectId: 'demo-time2gather' }) : null
const code = process.env.MEETING_TEST_ENGINE === 'webkit' ? 'mtg_landingtestwebkit' : 'mtg_landingtest'
const signal = db?.collection('meetingSignals').doc(code)
let revision = 1
let details = 0
let versionReads = 0
let versionAvailable = true
let separateVersionRequests = 0
const cookies = []
const fixture = createNavigationFixture({
  transformMeeting: (data, meetingCode) => {
    details++
    const meetingVersion = meetingCode === code ? revision : 1
    data.meeting.host.username = `Host revision ${meetingVersion}`
    return { ...data, meetingVersion }
  },
  getMeetingVersion: (meetingCode) => {
    versionReads++
    return meetingCode === code ? (versionAvailable ? revision : null) : 1
  },
  missingCodes: ['mtg_missingread'],
})
fixture.server.prependListener('request', (request) => {
  if (request.url === `/api/v1/meetings/${code}/version`) separateVersionRequests++
  if (request.url?.startsWith(`/api/v1/meetings/${code}?`)) cookies.push(request.headers.cookie)
})

let app
let browser
let context
try {
  await signal?.set({ meetingVersion: revision })
  await new Promise(resolve => fixture.server.listen(0, '127.0.0.1', resolve))
  const api = `http://127.0.0.1:${fixture.server.address().port}`
  app = await startBrowserTestApp(api)
  await waitForServer(`${app.origin}/meetings/create`, app.child, { logs: app.logs })
  const path = `/meetings/${code}`
  const first = await fetch(app.origin + path + '?lang=ko', { headers: { Cookie: '__session=first' } })
  const second = await fetch(app.origin + path + '?lang=de', { headers: { Cookie: '__session=second' } })
  assert.equal(first.status, 200)
  assert.equal(second.status, 200)
  assert.match(first.headers.get('cache-control'), /private, no-store/)
  await Promise.all([first.text(), second.text()])
  assert.equal(details, 1, 'a second landing in a different locale should reuse the anonymous data')
  assert.deepEqual(cookies, [undefined, undefined])
  assert.match(first.headers.get('server-timing'), /desc="miss"/)
  assert.match(second.headers.get('server-timing'), /desc="hit"/)

  assert.equal(versionReads, 1, 'a cache hit must check the current version')
  revision++
  await signal?.update({ meetingVersion: revision })
  const refreshed = await fetch(app.origin + path)
  assert.equal(refreshed.status, 200)
  assert.match(await refreshed.text(), /Host revision 2/)
  assert.match(refreshed.headers.get('server-timing'), /desc="miss"/)
  assert.equal(details, 2, 'a changed version must refresh the initial HTML')

  assert.equal(separateVersionRequests, 0, 'SSR validates and refreshes in the same API request')

  revision++
  versionAvailable = false
  await signal?.update({ meetingVersion: revision })
  const unverified = await fetch(app.origin + path)
  assert.match(await unverified.text(), /Host revision 3/)
  assert.equal(details, 3, 'a missing version must fall back to live detail')
  versionAvailable = true

  const beforeParallel = performance.now()
  const parallel = await Promise.all(Array.from({ length: 3 }, () => fetch(app.origin + '/meetings/mtg_paralleltest')))
  assert.equal(details, 4)
  assert.equal(parallel.filter(response => response.headers.get('server-timing')?.includes('desc="miss"')).length, 1)
  await Promise.all(parallel.map(response => response.text()))

  const engine = process.env.MEETING_TEST_ENGINE === 'webkit' ? webkit : chromium
  browser = await engine.launch()
  context = await browser.newContext()
  let failNextDetail = false
  let browserDetails = 0
  let versionRequests = 0
  await context.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === `/api/v1/meetings/${code}/version`) {
      versionRequests++
      await route.fulfill({ json: { success: true, data: revision } })
      return
    }
    if (url.pathname === `/api/v1/meetings/${code}`) {
      browserDetails++
      if (failNextDetail) {
        failNextDetail = false
        await route.abort()
        return
      }
    }
    const response = await route.fetch({ url: api + url.pathname + url.search })
    await route.fulfill({ response })
  })
  await context.route(/googletagmanager|google-analytics|firestore.googleapis|firebaseinstallations.googleapis/, route => route.abort())
  const page = await context.newPage()
  await page.goto(app.origin + path)
  await page.getByRole('heading', { name: 'Weekend gathering' }).waitFor()
  await expect(page.locator('[data-meeting-host-name]')).toHaveText('Host revision 3')
  const onOpen = browserDetails
  await delay(5700)
  assert.equal(browserDetails, onOpen, 'a quiet visible tab must not request the full detail every five seconds')

  if (signal) {
    failNextDetail = true
    await signal.update({ meetingVersion: ++revision })
    await expect(page.locator('[data-meeting-host-name]')).toHaveText(`Host revision ${revision}`, { timeout: 10000 })
    assert.equal(browserDetails, onOpen + 2, 'a changed version must retry a failed detail request')
  }

  await delay(Math.max(0, 12_000 - (performance.now() - beforeParallel)))
  const retained = await fetch(app.origin + '/meetings/mtg_paralleltest')
  assert.match(retained.headers.get('server-timing'), /desc="hit"/, 'a verified snapshot remains reusable after the previous ten-second TTL')
  await retained.text()

  await delay(Math.max(0, 60_300 - (performance.now() - beforeParallel)))
  const versionsBeforeExpiry = versionReads
  const expired = await fetch(app.origin + '/meetings/mtg_paralleltest')
  assert.equal(versionReads, versionsBeforeExpiry, 'an expired entry must go straight to detail')
  assert.match(expired.headers.get('server-timing'), /desc="miss"/)
  assert.match(await expired.text(), /Host revision 1/)
  await page.close()

  // Verify a blocked realtime connection falls back to versions, without
  // assembling meeting data until a different version is returned.
  if (emulator) await context.route(`http://${emulator}/**`, route => route.abort())
  const fallbackPage = await context.newPage()
  await fallbackPage.clock.install()
  await fallbackPage.goto(app.origin + path)
  await expect(fallbackPage.locator('[data-meeting-host-name]')).toHaveText(`Host revision ${revision}`)
  // The server-rendered name exists before the client installs its version watcher.
  await fallbackPage.locator('[data-has-actions]').first().waitFor({ state: 'visible' })
  await fallbackPage.clock.runFor(1000)
  const beforeFallback = browserDetails
  const beforeVersionCheck = versionRequests
  await fallbackPage.clock.fastForward(31000)
  await expect.poll(() => versionRequests).toBeGreaterThan(beforeVersionCheck)
  assert.equal(browserDetails, beforeFallback, 'the same version must not refresh the detail')
  revision++
  await fallbackPage.clock.fastForward(31000)
  await expect(fallbackPage.locator('[data-meeting-host-name]')).toHaveText(`Host revision ${revision}`)
  assert.equal(browserDetails, beforeFallback + 1)
  console.log(`Landing cache, request isolation, version fallback and ${signal ? 'real change notifications' : 'idle refresh'} verified.`)
} finally {
  await signal?.delete()
  await db?.terminate()
  await context?.unrouteAll({ behavior: 'ignoreErrors' })
  await browser?.close()
  app?.child.kill()
  fixture.server.closeAllConnections()
  fixture.server.close()
}
