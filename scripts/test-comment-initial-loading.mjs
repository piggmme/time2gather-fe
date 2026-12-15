import { chromium, expect, webkit } from '@playwright/test'
import { startBrowserTestApp } from './browser-test-app.mjs'
import { mkdir, readdir, readFile } from 'node:fs/promises'
import { createNavigationFixture } from './navigation-fixture.mjs'
import { waitForServer } from './wait-for-server.mjs'
import { closeRoutedContext } from './close-routed-context.mjs'

function gate () {
  let resolve
  const promise = new Promise((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const output = process.env.COMMENT_LOADING_OUTPUT
const locales = process.env.QA_LOCALES?.split(',') ?? (await readdir('src/i18n/locales'))
  .filter(file => file.endsWith('.json')).map(file => file.slice(0, -5))
const fixture = createNavigationFixture()
await new Promise(resolve => fixture.server.listen(0, '127.0.0.1', resolve))
const api = `http://127.0.0.1:${fixture.server.address().port}`
let app
const comment = {
  id: 'first', author: { id: '2', name: 'June', avatar: null, host: false },
  rootId: null, replyToId: null, replyTo: null, body: 'How about Saturday?',
  mentions: [], createdAt: Date.now(), edited: false, status: 'ACTIVE', replyCount: 2,
  canEdit: false, canDelete: false, canHide: false,
}
const sampleLocales = ['ko', 'de', 'ar']
const engines = [['chromium', chromium], ['webkit', webkit]]

try {
  const { child, origin, logs } = await startBrowserTestApp(api, { port: process.env.COMMENT_LOADING_PORT })
  app = child
  const code = 'result-time-location'
  const resultUrl = `${origin}/meetings/${code}`
  await waitForServer(resultUrl, app, { logs })
  if (output) await mkdir(output, { recursive: true })
  for (const [engine, launcher] of engines) {
    const browser = await launcher.launch()
    try {
      for (const locale of locales) {
        const messages = JSON.parse(await readFile(`src/i18n/locales/${locale}.json`, 'utf8'))
        for (const width of sampleLocales.includes(locale) ? [320, 390, 1280] : [390, 1280]) {
          const context = await browser.newContext({ locale, viewport: { width, height: 950 }, reducedMotion: 'reduce' })
          const session = gate()
          const summary = gate()
          const list = gate()
          const people = gate()
          const activity = gate()
          let activityRequests = 0
          let sessionRequests = 0
          let listRequests = 0
          const returning = width !== 1280
          try {
            if (returning) {
              await context.addInitScript(({ code }) => localStorage.setItem(`comments-seen:${code}:1`, '1'), { code })
            }
            await context.route(`${origin}/api/**`, async (route) => {
              const url = new URL(route.request().url())
              const success = data => route.fulfill({ json: { success: true, data } })
              if (url.pathname.endsWith('/auth/me')) {
                sessionRequests++
                await session.promise
                return success({ userId: 1, username: 'Alex', provider: 'ANONYMOUS', role: 'USER' })
              }
              if (url.pathname.endsWith('/comments/summary')) {
                await summary.promise
                return success({ version: 2, count: 3, viewerId: '1', writable: true })
              }
              if (url.pathname.endsWith('/comments')) {
                if (url.searchParams.get('rootId') === comment.id) {
                  const reply = {
                    ...comment, rootId: comment.id, replyCount: 0, replyToId: comment.id, replyTo: comment.author,
                  }
                  return success({
                    items: [
                      {
                        ...reply, id: 'second', author: { ...comment.author, id: '3', name: 'Alex' }, body: 'Sounds good!', edited: true,
                      },
                      { ...reply, id: 'third', author: { ...comment.author, id: '4', name: 'Sam' }, body: 'See you then!' },
                    ], nextCursor: null,
                  })
                }
                listRequests++
                await list.promise
                return success({ items: [comment], nextCursor: null })
              }
              if (url.pathname.endsWith('/comments/people')) {
                await people.promise
                return success([])
              }
              if (url.pathname.endsWith('/comments/activity')) {
                activityRequests++
                await activity.promise
                return success([{ id: comment.id, rootId: null, mentioned: true }])
              }
              return route.fulfill({ response: await route.fetch({ url: api + url.pathname + url.search }) })
            })
            const page = await context.newPage()
            await page.goto(`${resultUrl}?lang=${locale}`, { waitUntil: 'domcontentloaded' })
            const section = page.locator('#comments')
            const title = section.getByRole('heading', { level: 2 })
            const loading = section.getByText(messages.common.loading, { exact: true })
            // The result island hydrates while fixture API responses are held below.
            await expect(section).toBeVisible({ timeout: 60000 })
            await expect(loading).toHaveCount(0)
            await expect(title).toHaveText(messages.comments.title)
            await expect(section.locator('[aria-busy=true]')).toHaveCount(1)
            await expect.poll(() => sessionRequests).toBeGreaterThan(0)
            summary.resolve()
            await expect.poll(() => listRequests).toBe(1)
            await expect(title).toHaveText(`${messages.comments.title} (3)`)
            if (returning) await expect.poll(() => activityRequests).toBe(1)
            if (output && engine === 'webkit' && locale === 'ko' && width === 390) {
              await page.evaluate(() => document.fonts.ready)
              await section.screenshot({ path: `${output}/ko-390-loading.png`, scale: 'css' })
            }
            list.resolve()
            await expect(section.getByText(comment.body)).toBeVisible()
            const replies = section.locator('#comment-replies-first > article')
            await expect(replies).toHaveCount(2)
            await expect(replies.locator('[data-reply-trigger]')).toHaveCount(0)
            await expect(section.locator('[data-reply-trigger]')).toHaveCount(1)
            await expect(replies.locator('article')).toHaveCount(0)
            await expect(replies.locator('[data-comment-reactions]')).toHaveCount(2)
            const box = await replies.last().boundingBox()
            const composer = section.getByRole('textbox')
            expect((await composer.boundingBox()).y).toBeGreaterThanOrEqual(box.y + box.height - 1)
            await expect(composer).toHaveAttribute('rows', '1')
            await expect(section.locator('[aria-busy=true]')).toHaveCount(0)
            await expect(loading).toHaveCount(0)
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
            const submit = section.getByRole('button', { name: messages.comments.post, exact: true })
            await section.getByRole('textbox').fill('See you then!')
            await expect(submit).toBeDisabled()
            if (returning) {
              // Filling the composer can scroll the comment into view and mark it as read.
              await page.evaluate(() => window.scrollTo(0, 0))
              await expect(section.getByText(comment.body)).not.toBeInViewport({ ratio: 0.25 })
            }
            session.resolve()
            people.resolve()
            activity.resolve()
            await expect(submit).toBeEnabled()
            expect(listRequests).toBe(1)
            if (returning) {
              await expect(section.getByRole('button', { name: messages.comments.mentioned })).toBeVisible()
            } else {
              expect(activityRequests).toBe(0)
            }
            if (output && engine === 'webkit' && [...sampleLocales, 'en'].includes(locale)) {
              await composer.fill('')
              await composer.blur()
              await page.evaluate(() => document.fonts.ready)
              await section.screenshot({ path: `${output}/${locale}-${width}.png`, scale: 'css' })
            }
          } finally {
            for (const response of [session, summary, list, people, activity]) response.resolve()
            await closeRoutedContext(context)
          }
        }
        console.log(`${engine}/${locale}: comment loading passed`)
      }
    } finally {
      await browser.close()
    }
  }
  expect(fixture.mutations).toEqual([])
} finally {
  app?.kill('SIGTERM')
  await new Promise(resolve => fixture.server.close(resolve))
}
