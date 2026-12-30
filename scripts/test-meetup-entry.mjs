import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'

const browser = await chromium.launch()
try {
  for (const file of readdirSync('src/i18n/locales').filter(file => file.endsWith('.json'))) {
    const locale = file.slice(0, -5)
    for (const width of ['ko', 'de', 'ar'].includes(locale) ? [320, 390, 1280] : [390]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } })
      page.setDefaultTimeout(6000)
      await page.route('**/api/**', route => route.fulfill({ status: 401, json: {} }))
      await page.goto(process.argv[2] + '/' + locale + '/', { waitUntil: 'domcontentloaded' })
      const check = async () => {
        const url = page.url()
        if (width < 900) await page.locator('.t2g-site-header__menu summary').click()
        assert.equal(await page.locator('header [href*="/meetup"]').count(), 0)
        await page.locator('[data-account-open]:visible').click()
        await page.locator('[data-account-dialog][open]').waitFor()
        assert.equal(page.url(), url)
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        await page.keyboard.press('Escape')
        await page.locator('[data-account-dialog][open]').waitFor({ state: 'hidden' })
        assert.equal(page.url(), url)
      }
      await check()
      if (width < 900) await page.locator('.t2g-site-header__menu summary').click()
      await page.locator('header a[href*="/my"]:visible').click()
      await page.locator('header [data-account-open]').first().waitFor({ state: 'attached' })
      await check()
      const entry = page.locator('main a[href*="/meetup-studio"]')
      assert.equal(await entry.count(), 1)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      if (['ko', 'de', 'ar'].includes(locale)) await page.screenshot({ path: '/tmp/my-' + locale + width + '.png' })
      const language = await page.locator('html').getAttribute('lang')
      await entry.click()
      await page.locator('input[name=title]').waitFor()
      assert.equal(new URL(page.url()).pathname, '/meetup-studio')
      assert.equal(new URL(page.url()).searchParams.get('lang'), language)
      assert.equal(await page.locator('html').getAttribute('lang'), language)
      await page.close()
    }
  }
} finally { await browser.close() }
