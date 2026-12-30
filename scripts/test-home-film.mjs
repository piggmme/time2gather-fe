import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'

const origin = process.argv[2] || 'http://127.0.0.1:14389'
const labels = JSON.parse(await readFile('src/marketing/film.json', 'utf8'))
assert.equal(Object.keys(labels).length, 22)
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
  const media = []
  page.on('request', (request) => {
    if (request.url().endsWith('.mp4')) media.push(request.url())
  })
  for (const [locale, copy] of Object.entries(labels)) {
    const response = await page.request.get(origin + '/' + locale + '/')
    assert.equal(response.status(), 200)
    const html = await response.text()
    assert.ok(html.includes('faq-meetup') && html.includes('/film/invite-' + locale + '.vtt'), locale)
    assert.ok(html.includes(copy.title) && html.includes('/film/' + locale + '.vtt'), locale)
  }
  for (const locale of ['de', 'ar', 'ko']) {
    await page.goto(origin + '/' + locale + '/', { waitUntil: 'domcontentloaded' })
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 850 })
      await expect(page.locator('#film-title')).toHaveText(labels[locale].title)
      await page.locator('.film button').scrollIntoViewIfNeeded()
      await page.locator('.film img').evaluate(img => img.decode())
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      if (process.env.FILM_SHOTS) {
        await page.locator('.film').screenshot({ path: process.env.FILM_SHOTS + '/' + locale + width + '.png' })
      }
    }
  }
  const film = page.locator('.steps + .film:has(+ #faq)')
  assert.equal(await film.count(), 1, 'Film between instructions and FAQ')
  const play = film.getByRole('button')
  await play.scrollIntoViewIfNeeded()
  assert.equal(media.length, 0)
  await play.click()
  await page.waitForFunction(() => document.querySelector('.film video')?.currentTime > 0)
  await page.waitForFunction(() => document.querySelector('.film track')?.readyState === 2)
  assert.equal(await film.locator('video').evaluate(el => el.textTracks[0].cues.length), 8)
  assert.ok(media.length && media.every(url => new URL(url).origin === origin))
  assert.equal(await film.locator('video[controls][playsinline]').count(), 1)
  const faq = page.locator('#faq-meetup')
  await faq.locator('summary').click()
  assert.ok(!media.some(url => url.includes('invite-v1')))
  await faq.locator('button').click()
  await page.waitForFunction(() => document.querySelector('#invite-film')?.currentTime > 0)
  await page.waitForFunction(() => document.querySelector('#invite-film track')?.readyState === 2)
  assert.equal(await faq.locator('video').evaluate(el => el.textTracks[0].cues.length), 5)
  await faq.locator('summary').click()
  await page.waitForFunction(() => document.querySelector('#invite-film')?.paused)
} finally {
  await browser.close()
}
