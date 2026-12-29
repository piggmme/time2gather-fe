// Run online-fixture.mjs and start Astro with API_URL=http://127.0.0.1:14458/api on port 4457.
import { chromium, webkit, expect } from '@playwright/test'
import fs from 'node:fs'
import { fixture } from './online-fixture.mjs'

const base = process.env.CREATE_BASE ?? 'http://localhost:4457'
const locales = process.env.QA_LOCALES?.split(',') ?? fs.readdirSync('src/i18n/locales').filter(f => f.endsWith('.json')).map(f => f.slice(0, -5))
const browser = await (process.env.BROWSER === 'webkit' ? webkit : chromium).launch()
const output = process.env.CREATE_OUTPUT ?? 'artifacts/online'
fs.mkdirSync(output, { recursive: true })
const errors = []
async function run (locale, width) {
  const page = await browser.newPage({ locale, ignoreHTTPSErrors: true, viewport: { width, height: 900 } })
  const messages = JSON.parse(fs.readFileSync('src/i18n/locales/' + locale + '.json'))
  const t = messages.online
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (value) => { window.copiedLink = value } },
    })
  })
  const data = fixture('mtg_onlineYes')
  let host = width === 1280
  const pending = fixture('mtg_onlineWait')
  page.on('pageerror', error => errors.push(error.message))
  await page.route(/google-analytics|googletagmanager|firestore.googleapis|firebaseinstallations.googleapis/, r => r.abort())
  await page.route('**/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    const current = path.includes('mtg_onlineWait') ? pending : data
    if (path.endsWith('/online-link')) current.meeting.onlineUrl = route.request().postDataJSON().onlineUrl
    const payload = path.endsWith('/auth/me') || path.endsWith('/profile')
      ? { userId: host ? 1 : 2, username: 'Alex' }
      : path.endsWith('/comments/summary')
        ? { version: 0, count: 0, writable: true }
        : path.endsWith('/comments')
          ? { items: [], nextCursor: null }
          : path.endsWith('/' + current.meeting.code) ? current : []
    await route.fulfill({ json: { success: true, data: payload } })
  })
  async function check (name) {
    await page.addStyleTag({ content: 'astro-dev-toolbar { display: none }' })
    await page.evaluate(() => document.fonts.ready)
    if (process.env.BROWSER === 'webkit') await page.waitForLoadState('networkidle')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    if (['ko', 'de', 'ar'].includes(locale)) await page.screenshot({ path: output + '/' + locale + '-' + width + '-' + name + '.png', animations: 'disabled' })
  }
  await page.goto(base + '/meetings/create?step=location&meetingType=ALL_DAY&dates=2027-01-04&title=Study&lang=' + locale)
  await expect(page.locator('#location-section-title')).toHaveText(t.where)
  await page.getByRole('radio', { name: t.meet }).check()
  await expect(page.locator('#online-hint')).toHaveText(t.hint)
  await page.locator('#online-url').fill('https://example.org/book')
  await page.locator('#online-url').blur()
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await check('create')
  await page.goto(base + '/meetings/mtg_onlineYes?lang=' + locale)
  await expect(page.locator('main strong').first()).toHaveText(t.label)
  const section = page.locator('[data-online-link]')
  await expect(section.locator('a')).toHaveText(t.join)
  await expect(section.locator('a')).toHaveAttribute('href', data.meeting.onlineUrl)
  const copy = section.locator('[data-copy-online]')
  const manage = section.locator('[data-manage-online]')
  async function checkCopy (expected) {
    await expect(copy).toBeVisible()
    await expect(copy).toHaveText(t.copy)
    await page.evaluate(() => {
      window.copiedLink = null
    })
    await copy.click()
    await expect.poll(() => page.evaluate(() => window.copiedLink)).toBe(expected)
    await expect(page.getByText(messages.comments.copied, { exact: true }).first()).toBeVisible()
  }
  await expect(copy).toBeVisible()
  await expect(manage).toHaveCount(host ? 1 : 0)
  await check('result')
  await checkCopy(data.meeting.onlineUrl)
  if (!host && locale === 'ko') {
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
    await copy.click()
    await expect(section.locator('input[readonly]')).toHaveValue(data.meeting.onlineUrl)
  }
  if (host) {
    await manage.click()
    await section.locator('input').fill('https://example.net/new')
    await section.getByRole('button', { name: messages.comments.save, exact: true }).click()
    await expect(section.locator('a')).toHaveAttribute('href', 'https://example.net/new')
    await manage.click()
    await checkCopy('https://example.net/new')
    await section.getByRole('button', { name: messages.comments.delete, exact: true }).click()
    await expect(copy).toHaveCount(0)
    await expect(section.getByText(t.pending)).toBeVisible()
    await expect(section.locator('a')).toHaveCount(0)
  }
  if (['ko', 'de', 'ar'].includes(locale)) {
    host = !host
    if (host) pending.meeting.onlineUrl = 'https://example.net/saved'
    await page.goto(base + '/meetings/mtg_onlineWait?lang=' + locale)
    await expect(page.locator('main strong').first()).toHaveText(t.label)
    await expect(page.getByRole('tab').first()).toBeVisible()
    if (host) {
      await expect(section.locator('bdi')).toHaveText('example.net')
      await manage.click()
      await section.locator('input').fill('https://example.net/pre')
      await check('edit')
      await checkCopy('https://example.net/pre')
      await section.getByRole('button', { name: messages.comments.save, exact: true }).click()
      await expect(section.locator('bdi')).toHaveText('example.net')
      await checkCopy('https://example.net/pre')
      await expect(section.locator('a')).toHaveCount(0)
    } else {
      await expect(section).toHaveCount(0)
    }
    await page.waitForLoadState('networkidle')
    await page.goto(base + '/meetings/mtg_onlineWait/select/all_day?lang=' + locale)
    await expect(page.locator('main input').first()).toBeVisible()
    await expect(page.locator('main strong').first()).toHaveText(t.label)
  }
  if (process.env.BROWSER === 'webkit') await page.waitForLoadState('networkidle')
  await page.close()
  console.log(locale, width)
}
try {
  for (const locale of locales) await Promise.all([run(locale, ['ko', 'de', 'ar'].includes(locale) ? 320 : 390), run(locale, 1280)])
  expect(errors).toEqual([])
} finally { await browser.close() }
