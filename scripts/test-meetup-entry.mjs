import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
const browser = await chromium.launch()
try {
  for (const locale of ['ko', 'de', 'ar']) {
    for (const width of [320, 390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } })
      page.setDefaultTimeout(6000)
      await page.goto(process.argv[2] + '/' + locale + '/', { waitUntil: 'domcontentloaded' })
      if (width < 900) await page.locator('.t2g-site-header__menu summary').click()
      assert.equal(await page.locator('a[data-meetup-login]:visible').count(), 1)
      await page.locator('a[data-meetup-login]:visible').click()
      await page.locator('#meetup-login').waitFor()
      assert.equal(new URL(page.url()).hash, '#meetup-login')
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await page.close()
    }
  }
} finally { await browser.close() }
