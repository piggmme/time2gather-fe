import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { chromium, expect, webkit } from '@playwright/test'
import { createNavigationFixture } from './navigation-fixture.mjs'

const base = new URL(process.env.ICLOUD_TEST_URL ?? 'http://127.0.0.1:14366')
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname))
const dateOnly = process.env.ICLOUD_TEST_DATE_ONLY === 'true'
const fixture = createNavigationFixture({
  transformMeeting: data => dateOnly
    ? { ...data, meeting: { ...data.meeting, availableDates: Object.fromEntries(Object.keys(data.meeting.availableDates).map(date => [date, []])) } }
    : data,
})
const browserType = process.env.ICLOUD_TEST_BROWSER === 'webkit' ? webkit : chromium
const browser = await browserType.launch()
const output = process.env.ICLOUD_OUTPUT ?? '.preflight/evidence/icloud-calendar'
await fs.mkdir(output, { recursive: true })
await new Promise(resolve => fixture.server.listen(18489, '127.0.0.1', resolve))

try {
  for (const locale of process.env.ICLOUD_LOCALES?.split(',') ?? (await fs.readdir('src/i18n/locales')).map(file => file.slice(0, -5))) {
    const copy = JSON.parse(await fs.readFile(`src/i18n/locales/${locale}.json`, 'utf8'))
    for (const width of ['ko', 'de', 'ar'].includes(locale) ? [320, 1280] : [390]) {
      const page = await browser.newPage({ viewport: { width, height: width < 700 ? 760 : 950 }, hasTouch: width < 700, timezoneId: 'Asia/Seoul' })
      const requests = []
      const testPersistence = process.env.ICLOUD_TEST_PERSISTENCE === 'true'
      const remember = testPersistence && width >= 700
      let saved = false
      const result = {
        events: [{
          key: 'event', title: 'Design review', start: Date.parse('2026-11-15T00:40:00Z'), end: Date.parse('2026-11-15T01:00:00Z'), allDay: false,
        }], incomplete: false,
      }
      await page.route(/googletagmanager|google-analytics|firestore.googleapis|firebaseinstallations.googleapis/, route => route.abort())
      await page.route(`${base.origin}/api/**`, async (route) => {
        assert.equal(route.request().method(), 'GET')
        const response = await route.fetch({ url: route.request().url().replace(base.origin, 'http://127.0.0.1:18489') })
        return route.fulfill({ response })
      })
      await page.route(`${base.origin}/calendar/icloud`, (route) => {
        const body = route.request().postDataJSON()
        requests.push(body)
        if (body.action === 'resume' || body.action === 'disconnect') {
          assert.ok(testPersistence)
          assert.equal(body.password, undefined)
          if (body.action === 'disconnect') saved = false
          return route.fulfill({ json: saved ? { saved, ...result } : { saved } })
        }
        assert.equal(body.email, 'sample@example.com')
        if (body.password === 'xxxx-yyyy-zzzz-wwww') return route.fulfill({ status: 422, json: { error: 'credentials' } })
        if (body.action === 'list') return route.fulfill({ json: { calendars: [{ id: 'work', name: 'Work' }, { id: 'personal', name: 'Personal' }] } })
        assert.deepEqual(body.calendarIds, ['work'])
        if (testPersistence) assert.equal(body.remember, remember)
        saved = body.remember === true
        return route.fulfill({ json: testPersistence ? { ...result, saved } : result })
      })
      await page.goto(`${base.origin}/meetings/${dateOnly ? 'nav-day/select/all_day' : 'nav-time/select/time'}?lang=${locale}`)
      if (dateOnly) await expect(page.getByRole('button', { name: '2026-11-15', exact: true })).toBeVisible()
      await page.locator('[data-personal-calendar] button[aria-expanded]').click({ timeout: 4000 })
      const icloud = page.getByRole('button', { name: 'iCloud Calendar', exact: true })
      if (process.env.GOOGLE_CALENDAR_CLIENT_ID) {
        await expect(page.getByRole('button', { name: 'Google Calendar', exact: true })).toBeVisible()
        await expect(icloud).toBeVisible()
      }
      if (await icloud.isVisible()) await icloud.click()
      const form = page.locator('[data-icloud-login]')
      await expect(form.locator('input[type=password]')).toBeVisible()
      await expect(form.getByRole('link')).toHaveAttribute('href', /apple\.com/)
      if (testPersistence) {
        const keepConnection = form.getByRole('checkbox', { name: copy.icloud.remember ?? '연결 유지', exact: true })
        await expect(keepConnection).not.toBeChecked()
        if (remember) await keepConnection.check()
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
      await page.evaluate(() => document.fonts.ready)
      if (['ko', 'de', 'ar'].includes(locale)) await page.screenshot({ path: `${output}/${locale}-${width}-login.png`, animations: 'disabled' })
      await form.locator('input[type=email]').fill('sample@example.com')
      await form.locator('input[type=password]').fill('xxxx-yyyy-zzzz-wwww')
      await form.getByRole('button', { name: copy.icloud.connect, exact: true }).click()
      await expect(form.getByRole('alert')).toBeVisible()
      await form.locator('input[type=password]').fill('abcd-efgh-ijkl-mnop')
      await form.getByRole('button', { name: copy.icloud.connect, exact: true }).click()
      await expect(form).toHaveCount(0)
      const picker = page.locator('[data-icloud-picker]')
      await picker.getByRole('checkbox', { name: 'Personal' }).uncheck()
      if (locale === 'ko') await page.screenshot({ path: `${output}/${locale}-${width}-picker.png`, animations: 'disabled' })
      await picker.getByRole('button', { name: copy.personalCalendar.apply, exact: true }).click()
      const cell = page.locator('button[data-calendar-busy]')
      if (dateOnly) {
        const request = requests.find(request => request.action === 'import')
        assert.equal(request.start, Date.parse('2026-11-14T15:00:00Z'))
        assert.equal(request.end, Date.parse('2026-11-16T15:00:00Z'))
        await expect(cell).toHaveAttribute('aria-label', '2026-11-15')
      }
      await expect(cell).toHaveCount(1)
      if (dateOnly && width < 700) await cell.tap()
      else if (width < 700) await page.getByRole('button', { name: copy.personalCalendar.busy, exact: true }).tap()
      else await cell.hover()
      const details = page.locator('[data-personal-calendar-details]')
      await expect(details.getByText('Design review', { exact: true }).first()).toBeVisible()
      if (locale === 'ko') await page.screenshot({ path: `${output}/${locale}-${width}-imported.png`, animations: 'disabled' })
      if (width >= 700 && !dateOnly) {
        const cellBox = await cell.boundingBox()
        const tooltipBox = await details.boundingBox()
        assert.ok(cellBox && tooltipBox)
        const towardTooltip = tooltipBox.x > cellBox.x ? cellBox.x + cellBox.width + 2 : cellBox.x - 2
        await page.mouse.move(towardTooltip, cellBox.y + cellBox.height / 2)
        assert.equal(await page.locator('[data-personal-calendar-details]').count(), 0, 'Moving off the cell toward the tooltip closes it immediately')
        if (locale === 'ko') await page.screenshot({ path: `${output}/${locale}-${width}-pointer-left.png`, animations: 'disabled' })
      }
      assert.deepEqual(requests.map(request => request.action).filter(action => action !== 'resume'), ['list', 'list', 'import'])
      if (testPersistence) {
        const resumed = page.waitForResponse(response => response.url().endsWith('/calendar/icloud')
          && response.request().postDataJSON().action === 'resume')
        await page.reload()
        await resumed
        await expect(page.locator('[data-personal-calendar]')).toBeVisible()
        await expect(cell).toHaveCount(remember ? 1 : 0)
        if (remember) {
          await page.locator('[data-personal-calendar] button[aria-expanded]').click()
          if (await icloud.isVisible()) await icloud.click()
          await page.getByRole('button', { name: copy.personalCalendar.disconnect, exact: true }).click()
          await expect(cell).toHaveCount(0)
          assert.equal(requests.at(-1).action, 'disconnect')
          assert.equal(saved, false)
        }
      }
      assert.ok(!(await page.evaluate(() => JSON.stringify({ storage: localStorage, session: sessionStorage }))).includes('abcd-efgh-ijkl-mnop'))
      await page.close()
    }
    console.log(`PASS iCloud ${locale}`)
  }
} finally {
  fixture.server.close()
  await browser.close()
}
