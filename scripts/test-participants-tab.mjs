import { chromium, expect, webkit } from '@playwright/test'
import { startBrowserTestApp } from './browser-test-app.mjs'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createNavigationFixture } from './navigation-fixture.mjs'
import { waitForServer } from './wait-for-server.mjs'
import { closeRoutedContext } from './close-routed-context.mjs'

const names = ['Alex', 'Sofia', '민수', 'نور', '가나다라마바사아자차'.repeat(3)]
const fixture = createNavigationFixture({
  transformMeeting: (data, code) => {
    const roster = code.endsWith('empty') ? [] : code.endsWith('many') ? [...names, 'Hana', 'Sam'] : code.endsWith('pair') ? names.slice(0, 2) : names
    data.participants = roster.map((username, index) => ({
      userId: index + 1,
      username,
      profileImageUrl: '',
      availabilityResponse: code.endsWith('none') || (code.endsWith('mixed') && index === 4) ? 'NONE' : null,
    }))
    data.meeting.timezone = 'Europe/London'
    data.meeting.description = ''
    const confirmed = code.endsWith('confirmed')
    const available = data.participants.filter(person => !person.availabilityResponse).slice(0, confirmed ? 2 : roster.length)
    data.summary.totalParticipants = roster.length
    data.summary.bestSlots = available.length
      ? data.summary.bestSlots.map(slot => ({
          ...slot, count: available.length, percentage: `${Math.round(available.length / roster.length * 100)}%`, participants: available,
        }))
      : []
    for (const slots of Object.values(data.schedule)) {
      for (const [time, slot] of Object.entries(slots)) {
        const people = code.endsWith('mixed') && time === '10:00' ? available.slice(1) : available
        Object.assign(slot, { count: people.length, participants: people })
      }
    }
    if (confirmed) Object.assign(data.meeting, { confirmedDate: '2026-11-15', confirmedTime: '09:00', confirmedSlotIndex: 9 })
    return data
  },
})

const output = process.env.PARTICIPANTS_OUTPUT
if (output) mkdirSync(output, { recursive: true })
const localeFilter = process.env.CI === 'true' ? undefined : process.env.QA_LOCALES
const locales = localeFilter?.split(',') ?? readdirSync('src/i18n/locales').filter(file => file.endsWith('.json')).map(file => file.slice(0, -5))
const browserType = process.env.PARTICIPANTS_ENGINE === 'webkit' ? webkit : chromium
await new Promise(resolve => fixture.server.listen(0, '127.0.0.1', resolve))
const apiOrigin = `http://127.0.0.1:${fixture.server.address().port}`
let app, serverLogs

let browser
let activeCase = 'server startup'
try {
  const { child, origin: base, logs } = await startBrowserTestApp(apiOrigin, { port: process.env.PARTICIPANTS_PORT })
  app = child
  serverLogs = logs
  await waitForServer(`${base}/meetings/roster-time`, app, { logs, timeoutMs: 45000 })
  browser = await browserType.launch()

  for (const locale of locales) {
    const { meeting } = JSON.parse(readFileSync(`src/i18n/locales/${locale}.json`, 'utf8'))
    const previewLocale = ['ko', 'de', 'ar'].includes(locale)
    for (const width of previewLocale ? [390, 1280, 320] : [390, 1280]) {
      activeCase = `${locale}/${width}`
      const context = await browser.newContext({ timezoneId: 'Europe/London', viewport: { width, height: 900 } })
      await context.route(`${base}/api/**`, async (route) => {
        const url = new URL(route.request().url())
        const response = await route.fetch({
          url: `${apiOrigin}${url.pathname}${url.search}`,
          maxRetries: route.request().method() === 'GET' ? 1 : 0,
        })
        await route.fulfill({ response })
      })
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      const open = async (variant = '', count = 5, type = 'time') => {
        const response = await page.goto(`${base}/meetings/roster-${type}${variant}?lang=${locale}`, { waitUntil: 'domcontentloaded' })
        expect(response?.status()).toBe(200)
        await expect(page.locator('html')).toHaveAttribute('lang', locale)
        await page.getByRole('tab', { name: `${meeting.result.tabs.participants}${count ? ` (${count})` : ''}`, exact: true }).click()
        return page.getByRole('tabpanel')
      }
      const group = (panel, status) => panel.locator(`[data-response-group="${status}"]`)
      const panel = await open()
      const heading = panel.getByText(meeting.unavailable.respondents, { exact: true })
      const list = group(panel, 'selected').getByRole('list')
      await expect(heading).toBeVisible()
      await expect(list.getByRole('listitem').locator('bdi')).toHaveText(names)
      const layout = await list.evaluate(element => ({
        columns: getComputedStyle(element).gridTemplateColumns.split(' ').length,
        rowGap: getComputedStyle(element).rowGap,
      }))
      expect(layout).toEqual({ columns: width <= 480 ? 1 : 2, rowGap: '8px' })
      await page.evaluate(() => document.fonts.ready)
      const headingBlock = await heading.locator('..').elementHandle()
      const gapAfterHeading = await list.evaluate((people, header) =>
        Math.round(people.getBoundingClientRect().top - header.getBoundingClientRect().bottom), headingBlock)
      expect({
        subgroupHeadings: await group(panel, 'selected').getByRole('heading').count(),
        totalLabels: await panel.getByText(meeting.result.participantsCount.replace('{count}', '5'), { exact: true }).count(),
        gapAfterHeading,
      }).toEqual({ subgroupHeadings: 0, totalLabels: 1, gapAfterHeading: 16 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
      if (['ar', 'ar-EG', 'ur'].includes(locale)) await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')

      if (output && previewLocale) {
        await page.evaluate(() => window.scrollTo(0, 0))
        await page.screenshot({ path: join(output, `${locale}-${width}.png`), animations: 'disabled' })
      }
      if (width === 390 || width === 320) {
        const shortcut = meeting.result.calendarFilter.openPerson
        const verifyShortcut = async (source, name, action = shortcut) => {
          await source.getByRole('button', { name: name + ' ' + action, exact: true }).click({ timeout: 5000 })
          await expect(page.getByRole('tab', { name: meeting.result.tabs.calendar, exact: true })).toHaveAttribute('aria-selected', 'true')
          const calendar = page.getByRole('tabpanel')
          await expect(calendar.getByRole('checkbox', { name, exact: true })).toBeChecked()
          await expect(calendar.getByRole('checkbox', { checked: true })).toHaveCount(1)
          await expect(calendar.getByRole('button', { name: action })).toHaveCount(0)
          return calendar
        }
        const resultMixed = await open('-mixed')
        const emptyCalendar = await verifyShortcut(resultMixed, names[4])
        await expect(emptyCalendar.getByRole('status')).toContainText(names[4])
        await expect(emptyCalendar.locator('[data-heat-level]')).toHaveCount(0)
        if (output && previewLocale) await emptyCalendar.screenshot({ path: join(output, `${locale}-no-times.png`) })
        await page.getByRole('tab', { name: meeting.result.tabs.summary, exact: true }).click()
        const option = page.getByRole('tabpanel').locator('[data-decision-option] details').first()
        await option.locator('summary').click()
        if (output && previewLocale) await option.screenshot({ path: join(output, `${locale}-result-320.png`) })
        const fromResultNone = await verifyShortcut(option, names[4])
        await expect(fromResultNone.getByRole('status')).toContainText(names[4])
        await page.getByRole('tab', { name: meeting.result.tabs.summary, exact: true }).click()
        await option.locator('summary').click()
        const resultCalendar = await verifyShortcut(option, names[0])
        await expect(resultCalendar.locator('[data-heat-level]')).toHaveCount(2)
        if (output && previewLocale) await resultCalendar.screenshot({ path: join(output, `${locale}-filtered.png`) })
        await resultCalendar.getByRole('checkbox', { name: meeting.result.calendarFilter.selectAll }).click()
        await expect(resultCalendar.getByRole('checkbox', { checked: true })).toHaveCount(6)
        if (width === 320) {
          const dateRoster = await open('-mixed', 5, 'date')
          const dateCalendar = await verifyShortcut(dateRoster, names[0], meeting.result.calendarFilter.openPersonDates)
          await expect(dateCalendar.locator('[data-heat-level]').first()).toBeVisible()
        }
      }
      if (width === 320) {
        const mixed = await open('-mixed')
        await expect(group(mixed, 'selected').getByRole('heading')).toContainText(meeting.unavailable.selected)
        await expect(group(mixed, 'selected').getByRole('listitem').locator('bdi')).toHaveText(names.slice(0, 4))
        await expect(group(mixed, 'none').getByRole('heading')).toContainText(meeting.unavailable.noneStatus)
        await expect(group(mixed, 'none').getByRole('listitem').locator('bdi')).toHaveText(names[4])
        if (output) await mixed.screenshot({ path: join(output, `${locale}-mixed-${width}.png`), animations: 'disabled' })

        const none = await open('-none')
        await expect(group(none, 'selected')).toHaveCount(0)
        await expect(group(none, 'none').getByRole('listitem').locator('bdi')).toHaveText(names)
        const empty = await open('-empty', 0)
        await expect(empty.getByText(meeting.participantsEmpty, { exact: true })).toBeVisible()
        await expect(empty.getByRole('list')).toHaveCount(0)
        const confirmed = await open('-confirmed')
        await expect(confirmed.getByText(meeting.unavailable.basis, { exact: true })).toBeVisible()
        await expect(group(confirmed, 'available').getByRole('listitem').locator('bdi')).toHaveText(names.slice(0, 2))
        await expect(group(confirmed, 'unavailable').getByRole('listitem').locator('bdi')).toHaveText(names.slice(2))
        const many = await open('-many', 7)
        await expect(many.getByRole('listitem')).toHaveCount(6)
        await many.getByRole('button', { name: meeting.unavailable.morePeople.replace('{count}', '1'), exact: true }).click()
        await expect(many.getByRole('listitem')).toHaveCount(7)
        await many.getByRole('button', { name: meeting.unavailable.lessPeople, exact: true }).click()
        await expect(many.getByRole('listitem')).toHaveCount(6)
      }

      const pair = await open('-pair', 2, 'date')
      await page.getByRole('tab', { name: meeting.result.tabs.summary, exact: true }).click()
      const decision = pair.locator('[data-decision-state]')
      const dateOptions = decision.locator('[data-decision-option] details')
      for (const option of await dateOptions.all()) await option.locator('summary').click()
      const people = dateOptions.first().getByRole('list')
      await expect(people.getByRole('button')).toHaveCount(2)
      await page.evaluate(() => document.fonts.ready)
      const spacing = await people.evaluate((list) => {
        const [first, second] = Array.from(list.querySelectorAll('button'), button => button.getBoundingClientRect())
        const sameRow = Math.abs(first.top - second.top) < 1
        const details = list.parentElement.getBoundingClientRect()
        return {
          sameRow,
          left: Math.round(Math.min(first.left, second.left) - details.left),
          right: Math.round(details.right - Math.max(first.right, second.right)),
          widthDifference: Math.abs(first.width - second.width),
          height: Math.min(first.height, second.height),
        }
      })
      expect(spacing.sameRow).toBe(width > 480)
      expect(spacing.left).toBeGreaterThan(0)
      expect(spacing.right).toBe(spacing.left)
      expect(spacing.widthDifference).toBeLessThanOrEqual(1)
      expect(spacing.height).toBeGreaterThanOrEqual(44)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
      if (output && previewLocale) {
        await decision.screenshot({ path: join(output, `result-date-${locale}-${width}.png`), animations: 'disabled' })
      }

      expect(errors).toEqual([])
      await closeRoutedContext(context)
    }
    console.log(`PASS ${locale} (${browserType.name()})`)
  }
  expect(fixture.mutations).toEqual([])
} catch (error) {
  console.error(`Participant tab browser case failed (${activeCase})`, serverLogs?.().slice(-2000) ?? '')
  throw error
} finally {
  await browser?.close()
  app?.kill('SIGTERM')
  fixture.server.closeAllConnections()
  await new Promise(resolve => fixture.server.close(resolve))
}
