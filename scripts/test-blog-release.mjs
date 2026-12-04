import assert from 'node:assert/strict'
import { startBrowserTestApp } from './browser-test-app.mjs'
import { readFile, readdir } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'
import { waitForServer } from './wait-for-server.mjs'

const slugs = process.argv.slice(2)
assert(slugs.length > 0)
const locales = (await readdir('src/i18n/locales'))
  .filter(file => file.endsWith('.json'))
  .map(file => file.slice(0, -5))
assert.equal(locales.length, 22)

const { child: app, origin: baseURL, logs } = await startBrowserTestApp()
try {
  await waitForServer(baseURL + '/en/', app, { logs })
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } })
    await context.route(/googletagmanager|google-analytics/, route => route.abort())
    const page = await context.newPage()
    const index = await context.request.get('/sitemap-index.xml')
    assert.equal(index.status(), 200)
    const sitemapPaths = [...(await index.text()).matchAll(/<loc>([^<]+)<\/loc>/g)]
      .map(match => new URL(match[1]).pathname)
    assert(sitemapPaths.length > 0)
    const sitemaps = await Promise.all(sitemapPaths.map(async (path) => {
      const response = await context.request.get(path)
      assert.equal(response.status(), 200)
      return response.text()
    }))
    for (const slug of slugs) {
      const directory = `src/content/blog/${slug}`
      const publication = JSON.parse(await readFile(`${directory}/publication.json`, 'utf8'))
      assert.equal(publication.draft, false)
      assert.match(publication.publishedOn, /^\d{4}-\d{2}-\d{2}$/)
      assert.deepEqual((await readdir(directory)).sort(), ['publication.json', ...locales.map(locale => `${locale}.md`)].sort())
      for (const locale of locales) {
        const listing = `/${locale}/blog/`
        const post = `${listing}${slug}/`
        assert(sitemaps.some(xml => xml.includes(`<loc>https://time2gather.org${post}</loc>`)), post)
        assert.equal((await page.goto(listing)).status(), 200, listing)
        await page.locator(`main a[href="${post}"]`).click()
        await expect(page).toHaveURL(baseURL + post)
        await expect(page.locator('html')).toHaveAttribute('lang', locale)
        await expect(page.locator('main article h1')).toBeVisible()
        await expect(page.locator('main article time')).toHaveAttribute('datetime', publication.publishedOn)
        await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /\S/)
        await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://time2gather.org${post}`)
        const other = locale === 'en' ? 'ko' : 'en'
        await expect(page.locator(`header .language-list a[href="/${other}/blog/${slug}/"]`)).toHaveCount(1)
      }
      await page.goto(`/ko/blog/${slug}/`)
      await page.locator('header .language-menu summary').click()
      await page.locator(`header .language-list a[href="/en/blog/${slug}/"]`).click()
      await expect(page).toHaveURL(`${baseURL}/en/blog/${slug}/`)
      console.log(`Verified ${slug} in ${locales.length} languages`)
    }
  } finally {
    await browser.close()
  }
} finally {
  app.kill()
}
