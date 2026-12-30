import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
const base = 'http://127.0.0.1:' + Number(process.env.MEETUP_WEB_PORT || 4591)
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(4000)
  let enabled = false
  let loginCount = 0
  let saves = 0
  await page.addInitScript(() => {
    let login
    window.google = {
      accounts: {
        id: {
          initialize: (config) => { login = config.callback },
          renderButton: (el) => {
            const button = document.createElement('button')
            button.textContent = 'Google'
            button.onclick = () => login({ credential: 'host' })
            el.replaceChildren(button)
          },
        },
      },
    }
  })
  await page.route('**/*', async (route) => {
    const req = route.request()
    if (!req.url().startsWith(base + '/')) return route.abort()
    if (req.url().endsWith('/meetup-studio') && req.url().includes('/api/')) {
      if (!req.headers().authorization) return route.fulfill({ json: { clientId: enabled ? 'fixture' : '', events: enabled, aiEnabled: false } })
      loginCount++
      return route.fulfill({ json: { state: 'done', draft: { title: 'Past generation', intro: 'Welcome', color: '#ffffff', program: '' } } })
    }
    if (req.url().endsWith('/meetups')) return route.fulfill({ json: { hosted: [], joined: [], email: 'host@example.org' } })
    if (req.url().endsWith('/save')) {
      saves++
      return route.fulfill(saves === 1 ? { status: 401, json: {} } : { json: { version: 1, live: 0 } })
    }
    if (req.url().includes('/api/')) return route.fulfill({ status: 401, json: {} })
    return route.continue()
  })
  await page.goto(base + '/meetup-studio?lang=ko')
  await page.locator('[data-account-open]:visible').first().click()
  await page.locator('[data-account-dialog][open]').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('#meetup-login [data-login-off]').waitFor()
  assert.equal(await page.locator('#meetup-login').isVisible(), true)
  enabled = true
  await page.reload()
  const signIn = page.getByText('Google', { exact: true })
  await signIn.click()
  await page.locator('[data-publish]').waitFor()
  await page.locator('#meetup-login [data-log-out]').waitFor()
  assert.equal(await page.locator('[name=endsAt]').count(), 1)
  const title = page.locator('input[name=title]')
  await title.fill('Unsent edits')
  await signIn.click()
  await page.locator('[data-saved=true]').waitFor()
  assert.equal(await title.inputValue(), 'Unsent edits')
  assert.equal(loginCount, 2)
  page.on('dialog', dialog => dialog.accept())
  await page.locator('[data-recover-ai]').click()
  assert.equal(await title.inputValue(), 'Past generation')
  await page.locator('[data-saved=true]').waitFor()
  for (const locale of ['de', 'ar']) {
    await page.goto(base + '/meetup-studio?lang=' + locale)
    await signIn.click()
    await page.locator('[data-publish]').waitFor()
    await page.locator('#meetup-login [data-log-out]').waitFor()
    assert.equal(await page.locator('[name=endsAt]').count(), 1)
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), locale + width)
      await page.locator('main section').first().screenshot({ path: '/tmp/host-' + locale + width + '.png' })
    }
  }
  const id = 'e233d18e-2809-4065-a9c6-5fd40784c4bc'
  await page.route('**/meetups/' + id, route => route.fulfill({
    json: {
      live: 1, version: 1, seats: 0,
      page: {
        organizer: 'Orbit Lab', cover: '', background: '', title: 'Orbit', intro: 'Welcome', venue: 'Seoul', time: '19:00', capacity: 30,
        questions: [], rows: [], blocks: [{ id: 'intro' }], styles: { wide: {}, compact: {} },
        design: { layout: 'stage', tone: '#111429', shade: '#212666' },
      },
    },
  }))
  await page.goto(base + '/meetup?event=' + id)
  await page.locator('#registration').waitFor()
  assert.equal(await page.locator('header a[href*=meetup]').count(), 0)
  const ink = selector => page.locator(selector).evaluate(el => getComputedStyle(el).color)
  assert.equal(await ink('[data-lead]'), await ink('[data-piece=title]'))
} finally { await browser.close() }
