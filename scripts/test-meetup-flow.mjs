// Use only a local test server with a test-only Google decoder and a disposable Firestore emulator.
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
const base = 'http://127.0.0.1:4591'
const api = 'http://127.0.0.1:' + Number(process.env.MEETUP_TEST_PORT)
const browser = await chromium.launch()
try {
  async function open (who, path, locale = 'ko') {
    const page = await browser.newPage()
    page.on('pageerror', e => console.log(e.message))
    page.setDefaultTimeout(8000)
    await page.addInitScript((user) => {
      let login
      window.google = {
        accounts: {
          id: {
            initialize: (config) => { login = config.callback },
            renderButton: (el) => {
              const button = document.createElement('button')
              button.id = 'fixture'
              button.textContent = 'Google'
              button.onclick = () => login({ credential: user })
              el.replaceChildren(button)
            },
          },
        },
      }
    }, who)
    await page.route('**/*', async (route) => {
      const req = route.request()
      if (!req.url().startsWith(base + '/')) return route.abort()
      if (req.url().includes('/api/v1/meetup')) {
        assert.ok(process.env.MEETUP_TEST_PORT)
        return route.fulfill({ response: await route.fetch({ headers: { ...req.headers(), origin: api }, url: req.url().replace(base, api) }) })
      }
      if (req.url().includes('/api/')) return route.fulfill({ status: 401, json: {} })
      return route.continue()
    })
    await page.goto(base + path + (path.includes('?') ? '&' : '?') + 'lang=' + locale)
    return page
  }
  const host = await open('host', '/meetup-studio')
  await host.locator('#fixture').click()
  await host.locator('input[name=title]').fill('Orbit beta')
  await host.locator('[data-publish]').waitFor()
  assert.equal(await host.locator('[data-publish]').count(), 1)
  await host.locator('[name=eventDate]').fill(new Date(Date.now() + 86400000).toISOString().slice(0, 10))
  await host.locator('[name=eventTime]').fill('19:17')
  await host.locator('[data-add-link]').click()
  await host.locator('[name=linkLabel]').fill('Map')
  await host.locator('[name=linkUrl]').fill('https://example.org/map')
  await host.locator('[data-private-payment]').click()
  await host.locator('[name=eventVenue]').fill('Seoul')
  await host.locator('[name=organizer]').fill('Orbit Lab')
  await host.locator('[name=endsAt]').fill((new Date(Date.now() + 86400000 * 2)).toISOString().slice(0, 16))
  await host.locator('[name=capacity]').fill('1')
  await host.locator('[name=questions]').fill('What do you build?')
  await host.locator('[name=paymentUrl]').fill('https://example.org/private-form')
  await host.locator('[data-saved=true]').waitFor()
  await host.reload()
  await host.locator('#fixture').click()
  await host.locator('[data-saved=true]').waitFor()
  assert.equal(await host.locator('input[name=title]').inputValue(), 'Orbit beta')
  for (const width of [320, 390, 1280]) {
    await host.setViewportSize({ width, height: 844 })
    assert.ok(await host.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'host ' + width)
    await host.locator('main section').first().screenshot({ path: '/tmp/host-' + width + '.png' })
  }
  await host.locator('[data-publish]').click()
  const link = host.locator('[data-share-url]')
  await link.waitFor()
  const path = new URL(await link.inputValue())
  const guest = await open('alice', path.pathname + path.search)
  await guest.getByText('Orbit beta', { exact: true }).first().waitFor()
  assert.ok(!(await guest.content()).includes('private-form'))
  assert.equal(await guest.locator('a[data-external]').getAttribute('href'), 'https://example.org/map')
  assert.equal(await guest.locator('[data-submit]').count(), 0)
  await guest.locator('#fixture').click()
  await guest.locator('[name=participant]').fill('Alice')
  await guest.locator('[name=answer]').fill('Cloud')
  await guest.locator('[data-submit]').click()
  assert.equal(await guest.locator('[data-status=pending]').count(), 0)
  await guest.locator('[name=consent]').check()
  await guest.locator('[name=shareConsent]').check()
  await guest.locator('[data-submit]').click()
  await guest.locator('[data-status=pending]').waitFor()
  await host.locator('[data-refresh]').click()
  await host.getByText('Cloud', { exact: true }).waitFor()
  await host.locator('[data-decision=waiting]').click()
  await host.locator('[data-person=waiting]').waitFor()
  await host.locator('[data-decision=approved]').click()
  await host.locator('[data-person=payment]').waitFor()
  await guest.locator('[data-check]').click()
  await guest.locator('[data-status=payment]').waitFor()
  assert.equal(await guest.locator('a[data-checkout]').getAttribute('href'), 'https://example.org/private-form')
  await host.locator('[data-decision=paid]').click()
  await host.locator('[data-person=approved]').waitFor()
  await guest.locator('[data-check]').click()
  await guest.locator('[data-status=approved]').waitFor()
  await guest.locator('[data-withdraw]').click()
  await guest.locator('[data-status=cancelled]').waitFor()
  await host.route('**/meetups/*/save', route => route.fulfill({ status: 401, json: {} }), { times: 1 })
  await host.locator('input[name=title]').fill('Edited after login')
  await host.locator('#fixture').waitFor()
  await host.locator('#fixture').click()
  await host.locator('[data-saved=true]').waitFor()
  assert.equal(await host.locator('input[name=title]').inputValue(), 'Edited after login')
  const download = host.waitForEvent('download')
  await host.getByRole('button', { name: '초대장 내려받기' }).click()
  const html = readFileSync(await (await download).path(), 'utf8')
  assert.ok(!html.includes('private-form') && html.includes(path.pathname))
  for (const file of readdirSync('src/i18n/locales').filter(f => f.endsWith('.json'))) {
    const locale = file.slice(0, -5)
    const copy = JSON.parse(readFileSync('src/i18n/locales/' + file, 'utf8')).studio
    const page = await open('viewer', path.pathname + path.search, locale)
    await page.locator('#fixture').click()
    await page.locator('[data-submit]').waitFor()
    assert.equal(await page.locator('[data-submit]').innerText(), copy.register)
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), locale + width)
      if (['ko', 'ar', 'de'].includes(locale)) await page.locator('#registration').screenshot({ path: '/tmp/register-' + locale + width + '.png' })
    }
    await page.close()
  }
  console.log('Host → restore → publish → login → apply → wait → approve → pay → cancel OK')
} finally { await browser.close() }
