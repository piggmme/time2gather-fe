import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { chromium, expect, webkit } from '@playwright/test'
import { createNavigationFixture } from './navigation-fixture.mjs'

// Build with API_URL=http://127.0.0.1:18481/api PUBLIC_API_URL=/api npm run build.
// Serve with GOOGLE_CALENDAR_CLIENT_ID=fixture.apps.googleusercontent.com
// API_URL=http://127.0.0.1:18481/api HOST=127.0.0.1 PORT=14330 node dist/server/entry.mjs.

const base = new URL(process.env.CALENDAR_VOTE_URL ?? 'http://127.0.0.1:14330')
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname))
const browserType = process.env.CALENDAR_VOTE_BROWSER === 'webkit' ? webkit : chromium
const output = browserType === webkit ? 'artifacts/webkit-calendar-import' : 'artifacts/google-calendar-import'
await fs.mkdir(output, { recursive: true })
const browser = await browserType.launch()
const fixture = createNavigationFixture({
  transformMeeting: (data) => {
    const guest = { userId: 2, username: 'Morgan', profileImageUrl: '' }
    data.participants.push(guest)
    data.summary.totalParticipants++
    for (const day of Object.values(data.schedule)) {
      if (day['10:00']) {
        day['10:00'].count++
        day['10:00'].participants.push(guest)
      }
    }
    return data
  },
})
await new Promise(resolve => fixture.server.listen(18481, '127.0.0.1', resolve))

try {
  for (const locale of process.env.CALENDAR_VOTE_LOCALES?.split(',') ?? (await fs.readdir('src/i18n/locales')).map(file => file.slice(0, -5))) {
    for (const width of ['ko', 'de', 'ar'].includes(locale) ? [320, 1280] : [390]) {
      const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width, height: 850 }, timezoneId: 'Asia/Seoul', hasTouch: width < 700 })
      const errors = []
      const queries = []
      let writes = 0
      let failWork = false
      let expired = false
      let empty = false
      const checkErrors = locale === 'ko' && width === 1280
      const copy = JSON.parse(await fs.readFile(`src/i18n/locales/${locale}.json`, 'utf8')).personalCalendar
      page.on('pageerror', error => errors.push(error.message))
      await page.route(/googletagmanager|google-analytics|firestore.googleapis|firebaseinstallations.googleapis/, route => route.abort())
      await page.route('**/gsi/client', route => route.fulfill({
        contentType: 'application/javascript',
        body: `window.google = { accounts: { oauth2: { initTokenClient: options => ({
          requestAccessToken: () => {
            if (${checkErrors} && !window.__calendarRetried) { window.__calendarRetried = true; return options.error_callback({type: 'popup_closed'}) }
            options.callback({access_token: 'fixture-only', expires_in: 3600, scope: options.scope})
          }
        }), hasGrantedAllScopes: () => true } } }`,
      }))
      await page.route('https://www.googleapis.com/calendar/v3/**', async (route) => {
        const request = route.request()
        assert.equal(request.headers().authorization, 'Bearer fixture-only')
        const url = new URL(request.url())
        if (url.pathname.endsWith('/calendarList')) {
          return route.fulfill({
            json: url.searchParams.has('pageToken')
              ? { items: [{ id: 'work', summary: 'Work' }] }
              : { nextPageToken: 'next', items: [{ id: 'primary', summary: 'Personal', primary: true }] },
          })
        }
        const id = url.pathname.split('/').at(-2)
        if (empty) return route.fulfill({ json: { timeZone: 'Asia/Seoul', items: [] } })
        if (page.url().includes('/select/all_day')) {
          assert.equal(url.searchParams.get('timeMin'), '2026-11-14T15:00:00.000Z')
          assert.equal(url.searchParams.get('timeMax'), '2026-11-16T15:00:00.000Z')
          return route.fulfill({
            json: {
              timeZone: 'Asia/Seoul', items: [
                { id: 'day', start: { date: '2026-11-15' }, end: { date: '2026-11-16' } },
              ],
            },
          })
        }
        queries.push(id)
        assert.equal(url.searchParams.get('timeMin'), '2026-11-15T00:00:00.000Z')
        assert.equal(url.searchParams.get('timeMax'), '2026-11-16T02:00:00.000Z')
        assert.equal(url.searchParams.get('singleEvents'), 'true')
        if (expired) return route.fulfill({ status: 401, json: {} })
        if (id === 'work' && failWork) return route.fulfill({ status: 403, json: {} })
        const event = id === 'primary'
          ? { id: 'personal', summary: 'Dentist', start: { dateTime: '2026-11-15T00:40:00Z' }, end: { dateTime: '2026-11-15T01:00:00Z' } }
          : { id: 'work', summary: 'Design review', start: { dateTime: '2026-11-15T01:00:00Z' }, end: { dateTime: '2026-11-15T02:00:00Z' } }
        if (id === 'work' && !url.searchParams.has('pageToken')) {
          return route.fulfill({ json: { timeZone: 'Asia/Seoul', nextPageToken: 'events-2', items: [{ ...event, id: 'free', transparency: 'transparent' }] } })
        }
        return route.fulfill({ json: { timeZone: 'Asia/Seoul', items: [event] } })
      })
      await page.route(`${base.origin}/api/**`, (route) => {
        assert.ok(!route.request().headers().authorization)
        if (route.request().method() !== 'GET') {
          writes++
          return route.abort()
        }
        return route.fetch({ url: route.request().url().replace(base.origin, 'http://127.0.0.1:18481') }).then(response => route.fulfill({ response }))
      })
      if (process.env.GOOGLE_CALENDAR_PREVIEW_CLIENT_ID) {
        for (const route of ['nav-day/select/all_day', 'nav-time/select/time']) {
          const url = `${base.origin}/meetings/${route}?lang=${locale}`
          await page.goto(url)
          await page.locator('[data-personal-calendar] button[aria-haspopup="dialog"]').click()
          await expect(page.locator('[data-icloud-login]')).toBeVisible()
          await expect(page.getByRole('button', { name: copy.connect, includeHidden: true })).toHaveCount(0)
          await page.goto(`${url}&googleCalendar=1`)
          const trigger = page.locator('[data-personal-calendar] button[aria-controls]')
          await expect(trigger).toBeVisible()
          if (route.includes('all_day')) {
            await trigger.click()
            const connectDay = page.getByRole('button', { name: copy.connect, exact: true })
            await connectDay.click()
            if (checkErrors) {
              await expect(page.getByText(copy.error, { exact: true })).toBeVisible()
              await connectDay.click()
            }
            await page.getByRole('button', { name: copy.apply, exact: true }).click()
            await expect(page.locator('button[data-calendar-busy]')).toHaveCount(1)
            await expect(page.getByRole('dialog')).toBeHidden()
            await trigger.click()
            await page.getByRole('checkbox', { name: 'Work', exact: true }).check()
            empty = true
            await page.getByRole('button', { name: copy.apply, exact: true }).click()
            await expect(page.getByRole('dialog')).toBeHidden()
            await expect(trigger).toBeFocused()
            await expect(page.getByText(copy.noConflicts, { exact: true })).toBeVisible()
            await expect(page.locator('button[data-calendar-busy]')).toHaveCount(0)
            if (['ko', 'de', 'ar', 'en'].includes(locale)) await page.screenshot({ path: `${output}/${locale}-${width}-empty-day.png` })
            empty = false
          }
        }
      } else {
        await page.goto(`${base.origin}/meetings/nav-time/select/time?lang=${locale}`)
      }
      const openImport = page.locator('[data-personal-calendar] button[aria-expanded=false]')
      await expect(openImport).toBeVisible()
      await expect(page.locator('script[src="https://accounts.google.com/gsi/client"]')).toHaveCount(0)
      await openImport.click()
      const dialog = page.getByRole('dialog')
      await expect(dialog).toBeVisible()
      const google = dialog.getByRole('button', { name: 'Google Calendar', exact: true })
      const cloud = dialog.getByRole('button', { name: 'iCloud Calendar', exact: true })
      await expect(google).toHaveAttribute('aria-pressed', 'true')
      await expect(google).toHaveCSS('font-size', '15px')
      const box = await google.boundingBox()
      const other = await cloud.boundingBox()
      assert.ok(Math.abs(box.width - other.width) < 1 && box.height === other.height && box.height >= 46)
      const capture = async (step) => {
        assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
        if (['ko', 'de', 'ar', 'ur'].includes(locale)) {
          await page.evaluate(() => document.fonts.ready)
          await dialog.screenshot({ path: `${output}/${locale}-${width}-${step}-dialog.png`, animations: 'disabled' })
          await page.screenshot({ path: `${output}/${locale}-${width}-${step}.png`, animations: 'disabled' })
        }
      }
      await expect(dialog.locator('a[href="/' + locale + '/privacy/#google-calendar"]')).toBeVisible()
      const connect = page.getByRole('button', { name: copy.connect, exact: true })
      await expect(connect).toBeEnabled()
      await capture('google')
      await cloud.click()
      await expect(cloud).toHaveAttribute('aria-pressed', 'true')
      await expect(dialog.locator('[data-icloud-login]')).toBeVisible()
      const close = dialog.getByRole('button').first()
      assert.ok(await close.evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        const boxes = Array.from(range.getClientRects())
        return boxes.every(rect => rect.top < boxes[0].bottom && rect.bottom > boxes[0].top)
      }), 'Close label wraps')
      const password = dialog.locator('input[type=password]')
      assert.ok(await password.evaluate(el => el.clientWidth >= 180), 'App password example is clipped')
      await capture('icloud')
      await google.click()
      await connect.click({ timeout: 8000 })
      if (checkErrors) {
        await expect(page.getByText(copy.error, { exact: true })).toBeVisible()
        await expect(connect).toBeEnabled()
        await connect.click()
      }
      const busy = page.locator('button[data-calendar-busy]')
      const apply = page.getByRole('button', { name: copy.apply, exact: true })
      await expect(apply).toBeEnabled()
      await capture('picker')
      assert.equal(queries.length, 0)
      await expect(busy).toHaveCount(0)
      await apply.click()
      await expect(busy).toHaveCount(1)
      const importToggle = page.locator('[data-personal-calendar] button[aria-controls]')
      await expect(importToggle).toHaveAccessibleName(copy.manage)
      const first = busy.first()
      await expect(first).toHaveAttribute('data-time-index', '0')
      await first.focus()
      const pressed = await first.getAttribute('aria-pressed')
      await page.keyboard.press('Enter')
      await expect(first).toHaveAttribute('aria-pressed', String(pressed !== 'true'))
      await expect(dialog).toBeHidden()
      await openImport.click()
      await page.getByRole('checkbox', { name: 'Work', exact: true }).check()
      await expect(busy).toHaveCount(1)
      await apply.click()
      await expect(busy).toHaveCount(2)
      await expect(dialog).toBeHidden()
      await openImport.click()
      await page.getByRole('checkbox', { name: 'Personal', exact: true }).uncheck()
      await apply.click()
      await expect(busy).toHaveCount(1)
      await expect(busy.first()).toHaveAttribute('data-time-index', '1')
      await expect(busy.first()).toHaveAttribute('data-heat-level', '4')
      await expect(busy.first()).toHaveAttribute('aria-description', copy.busy)
      await expect(dialog).toBeHidden()
      await expect(openImport).toBeFocused()
      const calendarCell = busy.first()
      const selected = await calendarCell.getAttribute('aria-pressed')
      const details = page.locator('[data-personal-calendar-details]')
      if (width < 700) await page.getByRole('button', { name: copy.busy, exact: true }).tap()
      else await calendarCell.hover()
      await expect(details.getByText('Design review', { exact: true }).first()).toBeVisible()
      if (locale === 'ko') await expect(details.getByText(/10:00.*11:00/).first()).toBeVisible()
      await expect(details.getByText('Dentist', { exact: true })).toHaveCount(0)
      await expect(calendarCell).toHaveAttribute('aria-pressed', selected)
      assert.ok(queries.length >= 3)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      if (['ko', 'de', 'ar'].includes(locale)) {
        await page.addStyleTag({ content: 'astro-dev-toolbar { display: none !important; }' })
        await page.evaluate(() => document.fonts.ready)
        await expect.poll(async () => {
          const [cellBox, detailBox] = await Promise.all([calendarCell.boundingBox(), details.boundingBox()])
          if (!cellBox || !detailBox) return Infinity
          return Math.abs((cellBox.y + cellBox.height / 2) - (detailBox.y + detailBox.height / 2))
        }).toBeLessThan(170)
        await page.screenshot({ path: `${output}/${locale}-${width}.png`, animations: 'disabled' })
      }
      await page.keyboard.press('Escape')
      await expect(details).toBeHidden()
      await openImport.click()
      empty = true
      await apply.click()
      await expect(dialog).toBeHidden()
      await expect(openImport).toBeFocused()
      await expect(busy).toHaveCount(0)
      await expect(page.getByText(copy.noConflicts, { exact: true })).toBeVisible()
      if (['ko', 'de', 'ar', 'en'].includes(locale)) await page.screenshot({ path: `${output}/${locale}-${width}-empty-time.png` })
      empty = false
      await openImport.click()
      if (checkErrors) {
        failWork = true
        await page.getByRole('checkbox', { name: 'Personal', exact: true }).check()
        await apply.click()
        await expect(page.getByText(copy.error, { exact: true })).toBeVisible()
        await expect(busy).toHaveCount(1)
        await expect(busy.first()).toHaveAttribute('data-time-index', '0')
        await page.getByRole('checkbox', { name: 'Personal', exact: true }).uncheck()
        await apply.click()
        await expect(busy).toHaveCount(0)
        await expect(page.getByText(copy.noConflicts, { exact: true })).toHaveCount(0)
        expired = true
        await apply.click()
        await expect(connect).toBeEnabled()
        await expect(page.getByText(copy.error, { exact: true })).toBeVisible()
        await connect.click()
        await expect(apply).toBeEnabled()
      }
      await page.getByRole('button', { name: copy.disconnect, exact: true }).click()
      await expect(busy).toHaveCount(0)
      assert.equal(writes, 0)
      assert.deepEqual(errors, [])
      await page.close()
    }
    console.log(`PASS ${locale}`)
  }
} finally {
  fixture.server.close()
  await browser.close()
}
