import { chromium, expect, webkit } from '@playwright/test'
import { readFile, readdir, mkdir } from 'node:fs/promises'
import { startBrowserTestApp } from './browser-test-app.mjs'
import { createNavigationFixture } from './navigation-fixture.mjs'

const output = process.env.RANGE_OUTPUT
if (output) await mkdir(output, { recursive: true })
const locales = process.env.QA_LOCALES?.split(',') ?? (await readdir('src/i18n/locales')).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5))
const date = '2027-01-04'
const fixture = createNavigationFixture({
  transformMeeting (data, code) {
    const people = ['Alex', 'Mina', 'Sam', 'June'].map((username, i) => ({ userId: i + 1, username, profileImageUrl: '' }))
    const times = ['14:00', '14:30', '15:00', '15:30', '17:00']
    data.meeting.intervalMinutes = 30
    data.meeting.availableDates = { [date]: times }
    data.participants = people
    data.schedule = {
      [date]: Object.fromEntries(times.map((time, i) => {
        const participants = i < 2 ? people : people.filter(p => p.userId !== i)
        return [time, { count: participants.length, participants }]
      })),
    }
    data.summary = {
      totalParticipants: 4, bestSlots: [{
        date, time: times[0], startSlotIndex: 28, endSlotIndex: 28, count: 4, percentage: '100%', participants: people,
      }],
    }
    if (code.includes('multi')) {
      for (const day of ['05', '06', '07', '08']) {
        data.meeting.availableDates['2027-01-' + day] = times
        if (day !== '08') data.schedule['2027-01-' + day] = data.schedule[date]
      }
    }
    if (code.includes('saved')) Object.assign(data.meeting, { confirmedDate: date, confirmedTime: '14:00', confirmedSlotIndex: 28, confirmedEndSlotIndex: 31 })
    return data
  },
})
await new Promise(resolve => fixture.server.listen(0, '127.0.0.1', resolve))
const api = `http://127.0.0.1:${fixture.server.address().port}`
const { child, origin } = await startBrowserTestApp(api)
try {
  for (const launcher of [chromium, webkit]) {
    const browser = await launcher.launch()
    try {
      for (const locale of locales) {
        const sample = ['ko', 'de', 'ar'].includes(locale)
        if (!sample && launcher === webkit) continue
        const messages = JSON.parse(await readFile(`src/i18n/locales/${locale}.json`, 'utf8'))
        for (const width of sample ? [320, 1280] : [375]) {
          const page = await browser.newPage({ viewport: { width, height: width === 320 ? 640 : 850 }, timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' })
          await page.route(`${origin}/api/**`, async (route) => {
            const url = new URL(route.request().url())
            const response = await fetch(api + url.pathname + url.search, {
              method: route.request().method(), body: route.request().postData() ?? undefined,
            })
            await route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() })
          })
          page.on('pageerror', err => console.error(err.message))
          const withLocation = locale === 'ko' && width === 1280
          const multi = locale !== 'de' || width !== 1280
          await page.goto(`${origin}/meetings/range-time${multi ? '-multi' : ''}${withLocation ? '-location' : ''}?lang=${locale}`, { waitUntil: 'domcontentloaded' })
          await page.locator('#meeting-confirm-action button').click({ timeout: 45000 })
          const end = page.getByLabel(messages.createMeeting.timeRangeStep.endTime, { exact: true })
          const cards = page.locator('input[name=selectedSlot]')
          const edit = page.locator('[data-edit-range]')
          await expect(cards).toHaveCount(multi ? 3 : 1)
          await expect(cards.first()).toBeChecked()
          const firstChoice = cards.first().locator('..')
          const originalChoice = await firstChoice.textContent()
          await expect(firstChoice).toContainText('100%')
          if (multi) {
            await expect(end).toHaveCount(0)
            await page.evaluate(() => document.fonts.ready)
            if (output && sample) await page.screenshot({ path: `${output}/list-${launcher.name()}-${locale}-${width}.png`, animations: 'disabled' })
            await edit.click()
          }
          await expect(end).toHaveValue('28')
          await expect(end.locator('option')).toHaveCount(4)
          await end.selectOption('30')
          await expect(firstChoice).toContainText('75%')
          await end.selectOption('31')
          await expect(firstChoice).toContainText('50%')
          if (locale === 'ko') await expect(firstChoice).toContainText('2명 (50%)')
          const checkPicker = async () => {
            for (const label of [messages.meeting.confirmDialog.fullRange, messages.meeting.confirmDialog.partialRange]) {
              await expect(page.getByText(label, { exact: false })).not.toBeVisible({ timeout: 1000 })
            }
            const start = page.getByLabel(messages.createMeeting.timeRangeStep.startTime, { exact: true })
            await expect(start.locator('option').nth(2)).toContainText('75%')
            expect((await end.locator('option').allTextContents()).join(' ')).not.toMatch(/\d+\/\d+/)
          }
          await checkPicker()
          if (multi) {
            await edit.click()
            await expect(end).toHaveCount(0)
            await page.locator('[data-more-dates]').click()
            await expect(cards).toHaveCount(5)
            const lastChoice = cards.last().locator('..')
            const originalLast = await lastChoice.textContent()
            await cards.last().check()
            await expect(firstChoice).toHaveText(originalChoice)
            await edit.click()
            await expect(end).toHaveValue('28')
            const start = page.getByLabel(messages.createMeeting.timeRangeStep.startTime, { exact: true })
            await start.selectOption('2027-01-08/30')
            await expect(end).toHaveValue('30')
            await expect(end.locator('option')).toHaveCount(2)
            await cards.first().check()
            await edit.click()
            await expect(lastChoice).toHaveText(originalLast)
            await expect(end).toHaveValue('28')
            await start.selectOption(date + '/30')
            await expect(firstChoice).toContainText('75%')
            await end.selectOption('31')
            await expect(firstChoice).toContainText('50%')
            await start.selectOption(date + '/28')
            await expect(firstChoice).toContainText('100%')
            await end.selectOption('31')
            await expect(page.locator('input[name=selectedSlot]:checked')).toHaveCount(1)
          }
          await page.evaluate(() => document.fonts.ready)
          const dialog = page.locator('[role=alertdialog], [role=dialog]').last()
          // The mobile sheet starts 24px below its final position.
          await dialog.evaluate(e => Promise.all(e.getAnimations().map(animation => animation.finished)).then(() => undefined))
          if (output && sample) await page.screenshot({ path: `${output}/${launcher.name()}-${locale}-${width}.png` })
          expect(await dialog.evaluate(e => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().bottom <= innerHeight)).toBe(true)
          if (withLocation) {
            const next = page.getByRole('button', { name: messages.common.next, exact: true })
            await next.click()
            await page.getByRole('button', { name: messages.common.previous, exact: true }).click()
            await expect(end).toHaveValue('31')
            await next.click()
            await page.locator('input[name=selectedLocation]').last().check()
          }
          const confirm = page.getByRole('button', { name: messages.meeting.confirmDialog.confirm, exact: true })
          const sent = page.waitForRequest(r => r.url().endsWith('/confirm') && r.method() === 'PUT')
          await confirm.click()
          const request = await sent
          await request.response()
          const payload = request.postDataJSON()
          expect(payload).toMatchObject({ date, slotIndex: 28, endSlotIndex: 31 })
          if (withLocation) expect(String(payload.locationId)).toBe('1')
          if (sample) {
            await page.goto(`${origin}/meetings/range-time-saved?lang=${locale}`, { waitUntil: 'domcontentloaded' })
            await expect(page.locator('[data-time-edit]').first()).toBeVisible({ timeout: 20000 })
            if (output) await page.screenshot({ path: `${output}/saved-${launcher.name()}-${locale}-${width}.png` })
            await page.locator('[data-time-edit]').first().click()
            await expect(end).toHaveValue('31')
            await checkPicker()
            await page.getByLabel(messages.createMeeting.timeRangeStep.startTime, { exact: true }).selectOption('34')
            await expect(end).toHaveValue('34')
            await expect(end.locator('option')).toHaveCount(1)
            const edited = page.waitForRequest(r => r.url().endsWith('/confirmed-time') && r.method() === 'PUT')
            await page.getByRole('button', { name: messages.meeting.result.confirmedPlan.saveTime, exact: true }).click()
            expect((await edited).postDataJSON()).toMatchObject({ time: '17:00', endSlotIndex: 34 })
          }
          console.log(launcher.name(), locale, width, 'passed')
          await page.unrouteAll({ behavior: 'wait' })
          await page.close()
        }
      }
    } finally { await browser.close() }
  }
} finally {
  child.kill()
  fixture.server.closeAllConnections()
  fixture.server.close()
}
