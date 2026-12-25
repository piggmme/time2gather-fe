import { chromium, expect } from '@playwright/test'
import { readFile, readdir } from 'node:fs/promises'
import { createNavigationFixture } from './navigation-fixture.mjs'
import { startBrowserTestApp } from './browser-test-app.mjs'

const fixture = createNavigationFixture({})
await new Promise(resolve => fixture.server.listen(0, '127.0.0.1', resolve))
const api = 'http://127.0.0.1:' + fixture.server.address().port
const { child, origin } = await startBrowserTestApp(api)
const browser = await chromium.launch()
try {
  for (const file of (await readdir('src/i18n/locales')).filter(name => name.endsWith('.json'))) {
    const locale = file.slice(0, -5)
    const messages = JSON.parse(await readFile('src/i18n/locales/' + file, 'utf8'))
    for (const width of [320, 1280]) {
      const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 960 } })
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url())
        if (url.origin === origin && url.pathname.startsWith('/api/')) {
          if (url.pathname.endsWith('/auth/me')) return route.fulfill({ json: { success: true, data: null } })
          return route.fulfill({ response: await route.fetch({ url: api + url.pathname + url.search }) })
        }
        return url.origin === origin || url.origin === api ? route.continue() : route.abort()
      })
      const save = async (item, key) => {
        await expect(item).toBeVisible()
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
        if (process.env.GROWTH_OUTPUT && ['ar', 'ko', 'de'].includes(locale)) {
          await page.evaluate(() => document.fonts.ready)
          await item.screenshot({ animations: 'disabled', path: process.env.GROWTH_OUTPUT + '/' + locale + width + key + '.png' })
        }
      }
      const type = width === 320 ? 'TIME' : 'ALL_DAY'
      await page.goto(origin + '/meetings/result-' + (width === 320 ? 'time' : 'date') + '-location?lang=' + locale)
      await expect(page.getByRole('tablist').first()).toBeVisible()
      const next = page.locator('[data-next-poll]')
      await expect(next).toHaveAttribute('href', '/meetings/create?lang=' + locale + '&meetingType=' + type + '&from=result')
      await expect(next).toHaveText(messages.growth.next)
      await save(next, 'next')
      await next.click()
      await expect(page.locator('[data-meeting-type="' + type + '"]')).toHaveAttribute('aria-pressed', 'true')
      await expect(page.locator('#meeting-title')).toHaveValue('')
      await page.locator('#meeting-title').fill('Test')
      await page.getByRole('button', { name: messages.common.next, exact: true }).click()
      const week = page.locator('[data-next-week]')
      await expect(week).toHaveText(messages.growth.week)
      await save(week, 'week')
      await week.click()
      await expect(week).toHaveCount(0)
      await page.getByRole('button', { name: messages.common.next, exact: true }).click()
      await page.waitForURL(/step=(location|timeRange)/)
      const dates = new URL(page.url()).searchParams.get('dates').split(',')
      expect(new Set(dates).size).toBe(7)
      expect(Date.parse(dates[6]) - Date.parse(dates[0])).toBe(6 * 86400000)
      await page.goto(origin + '/' + locale + '/blog/')
      await save(page.locator('.blog-actions a'), 'blog')
      await page.close()
    }
  }
} finally {
  await browser.close()
  child.kill()
  fixture.server.close()
}
