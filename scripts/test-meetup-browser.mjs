import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const base = 'http://127.0.0.1:4591'
const browser = await chromium.launch()
try {
  for (const locale of readdirSync('src/i18n/locales').filter(file => file.endsWith('.json')).map(file => file.slice(0, -5))) {
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    const copy = JSON.parse(readFileSync(`src/i18n/locales/${locale}.json`, 'utf8')).studio
    let calls = 0
    await page.addInitScript(() => {
      let login
      window.google = {
        accounts: {
          id: {
            initialize: (config) => { login = config.callback },
            renderButton: () => login({ credential: 'fixture' }),
          },
        },
      }
    })
    await page.route('**/*', async (route) => {
      const req = route.request()
      if (!req.url().startsWith(base + '/')) return route.abort()
      if (req.url().endsWith('/api/v1/auth/me')) return route.fulfill({ status: 401, json: {} })
      if (!req.url().endsWith('/api/v1/meetup-studio')) return route.continue()
      if (!req.headers().authorization) return route.fulfill({ json: { clientId: 'local' } })
      assert.equal(req.headers().authorization, 'Bearer fixture')
      if (req.method() === 'POST') {
        calls++
        const expected = { title: 'Demo', locale, image: 'yes' }
        if (locale !== 'de') Object.assign(expected, {
          audience: 'Engineers', type: 'workshop', style: 'tech', medium: 'model', direction: 'Orange tiles', program: '14:00 Talk', color: '#174C38',
        })
        assert.deepEqual(req.postDataJSON(), expected)
      }
      return route.fulfill({
        json: calls
          ? {
              state: 'done',
              draft: {
                title: 'Meetup', intro: '<script>test</script>', program: locale === 'de' ? '' : '14:00 Talk', color: '#343434', layout: 'split', backdrop: 'gradient', tone: '#141628', shade: '#382972', surface: 'glass', scope: 'full', portraits: 'large', motion: 'fixed', order: 'program', opacity: '60', blur: '4',
              },
            }
          : { state: 'ready' },
      })
    })
    page.on('dialog', dialog => dialog.accept())
    await page.goto(base + '/meetup-studio?lang=' + locale)
    const generate = page.getByRole('button', { name: copy.generate })
    await generate.waitFor()
    assert.equal(await generate.isDisabled(), true)
    const title = page.locator('main input[name=title]')
    assert.equal(await title.count(), 1)
    await title.fill('Demo')
    const builder = page.locator('[data-builder]')
    assert.equal(await builder.count(), 1)
    const date = page.locator('[name=eventDate]')
    const time = page.locator('[name=eventTime]')
    assert.equal(await date.count(), 1)
    await date.fill('2028-02-29')
    await page.locator('[data-calendar]').click()
    await page.locator('[data-date="2028-02-20"]').click()
    assert.equal(await date.inputValue(), '2028-02-20')
    await page.locator('[data-times]').click()
    await page.locator('[data-clock="19:30"]').click()
    await page.locator('[data-times]').click()
    assert.ok(await page.locator('[data-clock="20:00"]').evaluate(el => el.getBoundingClientRect().bottom <= el.parentElement.getBoundingClientRect().bottom))
    await page.keyboard.press('Escape')
    assert.equal(await time.inputValue(), '19:30')
    await time.fill('1947')
    await time.press('Tab')
    assert.equal(await time.inputValue(), '19:47')
    await page.locator('[name=eventVenue]').fill('Private venue')
    const addLink = page.locator('[data-add-link]')
    await addLink.click()
    const payment = page.locator('input[name=linkUrl]').first()
    await page.locator('input[name=linkLabel]').fill('Register')
    const checkout = page.locator('article a[data-payment]')
    const downloadButton = page.getByRole('button', { name: copy.download })
    assert.equal(await payment.count(), 1)
    assert.equal(await downloadButton.isEnabled(), false)
    assert.equal(await checkout.count(), 0)
    const url = 'https://example.org/ticket?a=1&b=2'
    for (const bad of ['javascript:alert(1)', 'http://example.org', 'https://user@example.org', 'https://foo bar']) {
      await payment.fill(bad)
      assert.equal(await checkout.count(), 0)
      assert.equal(await downloadButton.isDisabled(), true)
    }
    await payment.fill(url)
    assert.equal(await checkout.getAttribute('href'), url)
    assert.equal(await downloadButton.isEnabled(), true)
    await payment.fill('')
    assert.equal(await checkout.count(), 0)
    await payment.fill(url)
    await date.fill('2027-02-29')
    assert.equal(await downloadButton.isDisabled(), true)
    await date.fill('2027-01-03')
    await time.fill('25:00')
    assert.equal(await downloadButton.isDisabled(), true)
    await time.fill('19:17')
    await addLink.click()
    await page.locator('[name=linkLabel]').last().fill('Map')
    await page.locator('[name=linkUrl]').last().fill('https://example.org/map')
    await page.locator('[data-link-up]').last().click()
    assert.equal(await checkout.first().getAttribute('href'), 'https://example.org/map')
    await addLink.click()
    await page.locator('[data-link-remove]').last().click()
    assert.equal(await checkout.count(), 2)
    assert.equal(await generate.isEnabled(), true)
    if (locale !== 'de') {
      await page.locator('main summary').first().click()
      await page.locator('input[name=audience]').fill('Engineers')
      await page.locator('button[data-option=workshop]').click()
      assert.equal(await page.locator('button[data-option=tech]').count(), 1)
      await page.locator('button[data-option=tech]').click()
      await page.locator('button[data-option=model]').click()
      await page.locator('input[name=direction]').fill('Orange tiles')
      await page.locator('[data-add=session]').click()
      const starts = page.locator('input[name=sessionStart]')
      await starts.first().fill('14:00')
      assert.equal(await generate.isDisabled(), true)
      await page.locator('input[name=sessionTitle]').first().fill('Talk')
      await page.locator('[data-add=break]').click()
      assert.equal(await starts.last().inputValue(), '14:30')
      await starts.last().fill('13:30')
      assert.equal(await generate.isDisabled(), true)
      await page.locator('[data-remove]').last().click()
      assert.equal(await generate.isEnabled(), true)
      if (locale === 'ko') {
        await page.locator('[data-add=break]').click()
        await page.locator('[data-add=session]').click()
        assert.equal(await starts.last().inputValue(), '14:40')
        await page.locator('[data-remove]').last().click()
        await page.locator('[data-remove]').last().click()
        await page.getByRole('button', { name: copy.paste }).click()
        await page.getByRole('textbox', { name: copy.paste }).fill('14:30–15:00 Q&A\n15:00 Break')
        assert.equal(await generate.isDisabled(), true)
        await page.getByRole('button', { name: '완료', exact: true }).click()
        assert.equal(await starts.count(), 3)
        assert.equal(await generate.isEnabled(), true)
        await starts.last().fill('14:50')
        assert.equal(await generate.isDisabled(), true)
        await page.locator('[data-remove]').last().click()
        await page.locator('[data-remove]').last().click()
      }
      assert.equal(await page.locator('[data-session-edit]').count(), 1)
      await page.locator('[data-session-edit] summary').click()
      await page.locator('[name=sessionDescription]').fill('Intro <script>no</script>')
      await page.locator('[name=sessionPoints]').fill('Latency\nThroughput')
      await page.locator('[data-add-speaker]').click()
      await page.locator('[name=speakerName]').first().fill('Alex')
      await page.locator('[name=speakerRole]').first().fill('Engineer')
      await page.locator('[name=speakerPhoto]').first().setInputFiles('public/favicon.png')
      await page.locator('article [data-speaker] img').first().waitFor()
      await page.locator('[data-add-speaker]').click()
      await page.locator('[name=speakerName]').last().fill('Jamie')
      await page.locator('[data-add=break]').click()
      assert.equal(await page.locator('[data-session-edit]').count(), 1)
      await page.locator('[data-remove]').last().click()
      await page.locator('button[data-color="#174C38"]').click()
    }
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 850 })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, locale + width)
      if (['ko', 'de', 'ar'].includes(locale) && width !== 390) {
        await page.evaluate(() => window.scrollTo(0, 0))
        await page.screenshot({ path: `/tmp/studio-${locale}-${width}.png`, fullPage: true })
      }
    }
    await generate.click()
    await page.getByText(copy.used).waitFor()
    assert.equal(await generate.count(), 0)
    assert.equal(await time.inputValue(), '19:17')
    const article = page.locator('article[data-invite]')
    assert.equal(await article.getAttribute('data-layout'), 'split')
    assert.equal(await article.getAttribute('data-surface'), 'glass')
    await builder.locator('summary').click()
    assert.equal(await builder.locator('option[value=stage]').count(), 1)
    await builder.locator('[name=layout]').selectOption('stage')
    assert.equal(await article.getAttribute('data-layout'), 'stage')
    if (locale !== 'de') {
      await article.locator('a[href="#event-program"]').click()
      assert.equal(await article.locator('#event-program').count(), 1)
    }
    await builder.locator('[name=layout]').selectOption('center')
    await builder.locator('[name=backdrop]').selectOption('poster')
    await builder.locator('[name=motion]').selectOption('parallax')
    await builder.locator('[name=scope]').selectOption('full')
    await page.locator('main input[type=file]:not([name=speakerPhoto])').first().setInputFiles('public/favicon.png')
    await builder.locator('[name=backdrop]').selectOption('poster')
    await article.locator('[data-scene] img').waitFor({ state: 'attached' })
    await builder.locator('[data-add-section]').click()
    await builder.locator('[name=blockTitle]').fill('FAQ')
    await builder.locator('[name=blockBody]').fill('FAQ <script>unsafe</script>')
    await builder.locator('[data-move-up]').last().click()
    assert.equal(await article.getAttribute('data-layout'), 'center')
    if (locale === 'ko') {
      const openPreview = page.locator('[data-open-preview]')
      assert.equal(await openPreview.count(), 1)
      const opened = page.context().waitForEvent('page')
      await openPreview.click()
      const full = await opened
      await full.locator('article[data-layout=center]').waitFor()
      assert.equal(await full.locator('script').count(), 0)
      await full.close()
      assert.equal(await builder.locator('[name=backgroundImage]').count(), 1)
      await builder.locator('[name=backgroundImage]').setInputFiles('public/favicon.png')
      await article.locator('[data-art] img').waitFor()
      await builder.locator('[name=focusX]').fill('80')
      assert.equal(await article.evaluate(el => el.style.getPropertyValue('--focus-x')), '80%')
      await builder.locator('[data-remove-background]').click()
      await article.locator('[data-art]').waitFor({ state: 'detached' })
      await builder.locator('[data-palette]').click()
      await page.locator('article[data-backdrop=gradient]').waitFor()
      await builder.locator('[name=backdrop]').selectOption('poster')
    }
    const launch = page.locator('[data-launch-editor]')
    assert.equal(await launch.count(), 1)
    await launch.click()
    const editor = page.locator('dialog[data-editor]')
    const canvasTitle = editor.locator('[data-piece=title]')
    const closeEditor = editor.locator('[data-apply]')
    await editor.locator('[data-screen=wide]').click()
    if (locale === 'ko') {
      const talk = editor.locator('[data-piece^=session-]').first()
      await talk.click()
      await editor.locator('[name=pieceSize]').fill('31')
      assert.equal(await talk.evaluate(el => getComputedStyle(el).fontSize), '31px')
      await editor.locator('[data-layer=title]').click()
    }
    await canvasTitle.click()
    await editor.locator('[name=pieceSize]').fill('54')
    await editor.locator('[name=pieceText]').fill('Custom meetup')
    assert.equal(await canvasTitle.textContent(), 'Custom meetup')
    await editor.locator('[data-undo]').click()
    assert.equal(await canvasTitle.textContent(), 'Meetup')
    await editor.locator('[data-redo]').click()
    await editor.locator('[data-screen=compact]').click()
    await editor.locator('[name=pieceSize]').fill('28')
    if (locale === 'ko') {
      assert.equal(await editor.locator('[data-new-text]').count(), 1)
      await editor.locator('[data-new-text]').click()
      await editor.locator('[name=pieceText]').fill('')
      assert.equal(await editor.locator('[name=pieceText]').isEnabled(), true)
      await editor.locator('[name=pieceText]').fill('Venue policy')
      await editor.locator('[data-duplicate]').click()
      assert.equal(await editor.locator('article').getByText('Venue policy', { exact: true }).count(), 2)
      await editor.locator('[data-delete]').click()
      await editor.locator('[name=newImage]').setInputFiles('public/favicon.png')
      await editor.locator('article [data-extra-image]').waitFor({ state: 'attached' })
    }
    await closeEditor.click()
    assert.equal(await title.inputValue(), 'Custom meetup')
    assert.equal(await article.locator('h2').evaluate(el => getComputedStyle(el).fontSize), '28px')
    await launch.click()
    await editor.locator('[name=pieceText]').fill('Discard')
    await editor.locator('[data-cancel]').click()
    assert.equal(await title.inputValue(), 'Custom meetup')
    const file = page.waitForEvent('download')
    await page.getByRole('button', { name: copy.download }).click()
    const html = readFileSync(await (await file).path(), 'utf8')
    assert.ok(html.includes('&lt;script&gt;test&lt;/script&gt;') && html.includes('19:17'))
    if (locale !== 'de') {
      assert.ok(html.includes('Alex') && html.includes('Jamie') && html.includes('Engineer'))
      assert.ok(html.includes('&lt;script&gt;no&lt;/script&gt;') && html.includes('data:image/jpeg;base64,'))
      const exported = await browser.newPage({ viewport: { width: 320, height: 800 } })
      await exported.setContent(html)
      assert.equal(await exported.locator('[data-layout=center][data-motion=parallax]').count(), 1)
      assert.ok((await exported.locator('[data-scene] img').getAttribute('src')).startsWith('data:image/'))
      assert.equal(await exported.locator('script').count(), 0)
      assert.ok(html.includes('FAQ &lt;script&gt;unsafe&lt;/script&gt;'))
      assert.equal(await exported.locator('h2').evaluate(el => getComputedStyle(el).fontSize), '28px')
      await exported.setViewportSize({ width: 1280, height: 800 })
      assert.equal(await exported.locator('h2').evaluate(el => getComputedStyle(el).fontSize), '54px')
      await exported.setViewportSize({ width: 320, height: 800 })
      assert.equal(await exported.locator('dialog').count(), 0)
      if (locale === 'ko') {
        assert.equal(await exported.getByText('Venue policy', { exact: true }).count(), 1)
        assert.ok((await exported.locator('[data-extra-image]').getAttribute('src')).startsWith('data:image/'))
      }
      const buttons = exported.locator('a[data-payment]')
      assert.equal(await buttons.count(), 2)
      assert.match(await buttons.first().innerText(), /Map/)
      assert.match(html, /2027-01-03 19:17/)
      const link = buttons.last()
      assert.equal(await link.getAttribute('href'), url)
      assert.equal(await link.getAttribute('rel'), 'noopener noreferrer')
      assert.equal(await link.getAttribute('target'), '_blank')
      assert.equal(await exported.locator('[data-speaker]').count(), 2)
      assert.equal(await exported.locator('li').count(), 2)
      assert.ok(await exported.locator('[data-speaker] img').evaluate(async (img) => {
        await img.decode()
        return img.naturalWidth > 0
      }))
      assert.equal(await exported.evaluate(() => document.documentElement.scrollWidth), 320)
      await exported.close()
    }
    await page.reload()
    await page.getByText(copy.used).waitFor()
    assert.equal(calls, 1)
    console.log(locale, 'OK')
    await page.close()
  }
} finally { await browser.close() }
