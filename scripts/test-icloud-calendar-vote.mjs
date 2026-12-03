import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'
import { createNavigationFixture } from './navigation-fixture.mjs'

const base = new URL(process.env.ICLOUD_TEST_URL ?? 'http://127.0.0.1:14366')
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname))
const fixture = createNavigationFixture()
const browser = await chromium.launch()
const output = process.env.ICLOUD_OUTPUT ?? '.preflight/evidence/icloud-calendar'
await fs.mkdir(output, { recursive: true })
await new Promise(resolve => fixture.server.listen(18489, '127.0.0.1', resolve))

try {
  for (const locale of process.env.ICLOUD_LOCALES?.split(',') ?? (await fs.readdir('src/i18n/locales')).map(file => file.slice(0, -5))) {
    const copy = JSON.parse(await fs.readFile(`src/i18n/locales/${locale}.json`, 'utf8'))
    for (const width of ['ko', 'de', 'ar'].includes(locale) ? [320, 1280] : [390]) {
      const page = await browser.newPage({ viewport: { width, height: width < 700 ? 760 : 950 }, hasTouch: width < 700, timezoneId: 'Asia/Seoul' })
      const requests = []
      await page.route(/googletagmanager|google-analytics|firestore.googleapis|firebaseinstallations.googleapis/, route => route.abort())
      await page.route(`${base.origin}/api/**`, async (route) => {
        assert.equal(route.request().method(), 'GET')
        const response = await route.fetch({ url: route.request().url().replace(base.origin, 'http://127.0.0.1:18489') })
        return route.fulfill({ response })
      })
      await page.route(`${base.origin}/calendar/icloud`, (route) => {
        const body = route.request().postDataJSON()
        requests.push(body)
        assert.equal(body.email, 'sample@example.com')
        if (body.password === 'xxxx-yyyy-zzzz-wwww') return route.fulfill({ status: 422, json: { error: 'credentials' } })
        if (body.action === 'list') return route.fulfill({ json: { calendars: [{ id: 'work', name: 'Work' }, { id: 'personal', name: 'Personal' }] } })
        assert.deepEqual(body.calendarIds, ['work'])
        return route.fulfill({
          json: {
            events: [{
              key: 'event', title: 'Design review', start: Date.parse('2026-11-15T00:40:00Z'), end: Date.parse('2026-11-15T01:00:00Z'), allDay: false,
            }], incomplete: false,
          },
        })
      })
      await page.goto(`${base.origin}/meetings/nav-time/select/time?lang=${locale}`)
      await page.locator('[data-personal-calendar] button[aria-expanded]').click({ timeout: 4000 })
      const icloud = page.getByRole('button', { name: 'iCloud Calendar', exact: true })
      if (await icloud.isVisible()) await icloud.click()
      const form = page.locator('[data-icloud-login]')
      await expect(form.locator('input[type=password]')).toBeVisible()
      await expect(form.getByRole('link')).toHaveAttribute('href', /apple\.com/)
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
      await expect(cell).toHaveCount(1)
      if (width < 700) await page.getByRole('button', { name: copy.personalCalendar.busy, exact: true }).tap()
      else await cell.hover()
      await expect(page.locator('[data-personal-calendar-details]').getByText('Design review', { exact: true }).first()).toBeVisible()
      if (locale === 'ko') await page.screenshot({ path: `${output}/${locale}-${width}-imported.png`, animations: 'disabled' })
      assert.deepEqual(requests.map(request => request.action), ['list', 'list', 'import'])
      assert.ok(!(await page.evaluate(() => JSON.stringify({ storage: localStorage, session: sessionStorage }))).includes('abcd-efgh-ijkl-mnop'))
      await page.close()
    }
    console.log(`PASS iCloud ${locale}`)
  }
} finally {
  fixture.server.close()
  await browser.close()
}
