import { chromium, expect } from '@playwright/test'

const base = process.env.CREATE_BASE ?? 'https://localhost:4456'
const browser = await chromium.launch()
try {
  for (const mode of ['schedule', 'places', 'online', 'later']) {
    const page = await browser.newPage({ ignoreHTTPSErrors: true })
    await page.route(/\/api\/v1\//, route => route.fulfill({ json: { success: true, data: { userId: '1', username: 'Host' } } }))
    const type = mode === 'online' ? 'TIME' : 'ALL_DAY'
    await page.goto(base + '/meetings/create?step=location&meetingType=' + type + '&dates=2027-01-04&title=Study&lang=ko')
    await expect(page.locator('#meeting-host-name')).toHaveValue('Host', { timeout: 15000 })
    await expect(page.locator('main input[value=schedule]')).toBeChecked()
    const online = page.locator('main input[value=online]')
    const url = page.locator('#online-url')
    const submit = page.locator('[data-create-flow-actions] button').last()
    await online.check()
    await expect(submit).toBeEnabled()
    for (const invalid of ['http://example.org', 'https://user@host.com', 'javascript:alert(1)', 'https:///example.org']) {
      await url.fill(invalid)
      await expect(submit).toBeDisabled()
    }
    await url.fill('https://example.org/study')
    await page.locator('main input[value=places]').check()
    await expect(url).toBeHidden()
    await expect(submit).toBeDisabled()
    const places = page.locator('main input[placeholder="장소를 입력해 주세요"]')
    await places.first().fill('Busan')
    await places.last().fill('Seoul')
    await expect(submit).toBeEnabled()
    await online.check()
    await expect(url).toHaveValue('https://example.org/study')
    if (mode === 'later') await url.fill('')
    else await page.locator('main input[value=' + mode + ']').check()
    const request = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/v1/meetings'))
    await submit.click()
    const body = (await request).postDataJSON()
    expect(body.selectionType).toBe(type)
    expect(body.online).toBe(['online', 'later'].includes(mode) ? true : undefined)
    expect(body.onlineUrl).toBe(mode === 'online' ? 'https://example.org/study' : undefined)
    expect(body.locations).toEqual(mode === 'places' ? ['Busan', 'Seoul'] : undefined)
    expect(body.locationVoteEnabled).toBe(mode === 'places' ? true : undefined)
    await page.close()
  }
} finally { await browser.close() }
