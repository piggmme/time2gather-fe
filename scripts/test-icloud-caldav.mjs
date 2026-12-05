import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { transformSync } = createRequire(createRequire(require.resolve('astro')).resolve('vite'))('esbuild')

function load (file) {
  const source = readFileSync(file, 'utf8').replaceAll('import.meta.env.DEV', 'false')
  if (file.endsWith('.json')) return JSON.parse(source)
  const compiled = transformSync(source, { loader: 'ts', format: 'cjs' }).code
  const mod = { exports: {} }
  const dependency = name => name.startsWith('.')
    ? load(resolve(dirname(file), /\.json$/.test(name) ? name : `${name}.ts`))
    : require(name)
  new Function('require', 'module', 'exports', compiled)(dependency, mod, mod.exports)
  return mod.exports
}

const { listICloudCalendars, getICloudEvents, ICloudCredentialsError } = load('src/server/icloudCalendar.ts')
const credentials = { email: 'test@example.com', password: 'abcd-efgh-ijkl-mnop' }
const collection = 'https://p12-caldav.icloud.com/42/calendars/work/'
const multi = content => new Response(`<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">${content}</d:multistatus>`, { status: 207 })
const props = (href, data) => `<d:response><d:href>${href}</d:href><d:propstat><d:prop>${data}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`

test('discovers the account calendar collection and handles an Apple shard', async () => {
  const requests = []
  const mock = (target, options) => {
    requests.push({ url: String(target), options })
    if (requests.length === 1) return new Response(null, { status: 301, headers: { Location: 'https://p12-caldav.icloud.com/' } })
    if (requests.length === 2) return multi(props('/', '<d:current-user-principal><d:href>/42/principal/</d:href></d:current-user-principal>'))
    if (requests.length === 3) return multi(props('/42/principal/', '<c:calendar-home-set><d:href>/42/calendars/</d:href></c:calendar-home-set>'))
    return multi(props('/42/calendars/work/', '<d:resourcetype><c:calendar/></d:resourcetype><d:displayname>Work &amp; Home</d:displayname><c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>')
      + props('/42/calendars/tasks/', '<d:resourcetype><c:calendar/></d:resourcetype><c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set>'))
  }
  assert.deepEqual(await listICloudCalendars(credentials, mock), [{ id: collection, name: 'Work & Home' }])
  assert.equal(requests[3].url, 'https://p12-caldav.icloud.com/42/calendars/')
  for (const { options } of requests) {
    assert.equal(options.method, 'PROPFIND')
    assert.equal(options.redirect, 'manual')
    assert.equal(options.headers.Authorization, `Basic ${Buffer.from(`${credentials.email}:${credentials.password}`).toString('base64')}`)
  }
})

test('authentication fails clearly and Apple credentials never follow an unrelated host', async () => {
  await assert.rejects(listICloudCalendars(credentials, () => new Response(null, { status: 401 })), ICloudCredentialsError)
  let calls = 0
  await assert.rejects(listICloudCalendars(credentials, () => {
    calls++
    return new Response(null, { status: 307, headers: { Location: 'https://caldav.icloud.com.example.org/' } })
  }), /Invalid Apple Calendar endpoint/)
  assert.equal(calls, 1)
})

test('queries a bounded range and returns events, including recurring and all-day occurrences', async () => {
  const data = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:repeat',
    'DTSTART:20261114T010000Z',
    'DTEND:20261114T020000Z',
    'RRULE:FREQ=DAILY;COUNT=4',
    'SUMMARY:Design review',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:ignore',
    'DTSTART:20261115T050000Z',
    'DTEND:20261115T060000Z',
    'TRANSP:TRANSPARENT',
    'SUMMARY:Ignore',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:all-day',
    'DTSTART;VALUE=DATE:20261116',
    'DTEND;VALUE=DATE:20261117',
    'SUMMARY:Day off',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
  const range = { start: Date.parse('2026-11-15T00:00:00Z'), end: Date.parse('2026-11-17T00:00:00Z'), timezone: 'Asia/Seoul' }
  const result = await getICloudEvents(credentials, [collection], range, (url, options) => {
    assert.equal(String(url), collection)
    assert.equal(options.method, 'REPORT')
    assert.match(options.body, /<c:expand start="20261115T000000Z" end="20261117T000000Z"/)
    return multi(props('/42/calendars/work/events.ics', `<c:calendar-data><![CDATA[${data}]]></c:calendar-data>`))
  })
  assert.equal(result.incomplete, false)
  assert.deepEqual(result.events.map(event => [event.title, new Date(event.start).toISOString(), event.allDay]), [
    ['Design review', '2026-11-15T01:00:00.000Z', false],
    ['Day off', '2026-11-15T15:00:00.000Z', true],
    ['Design review', '2026-11-16T01:00:00.000Z', false],
  ])
})

test('rejects hostile calendar identifiers before contacting Apple', async () => {
  const range = { start: 0, end: 1000, timezone: 'UTC' }
  let requests = 0
  for (const id of ['https://another.example/secret', 'https://caldav.icloud.com@another.example/', 'https://caldav.icloud.com:8080/']) {
    await assert.rejects(getICloudEvents(credentials, [id], range, () => {
      requests++
    }), /Invalid Apple Calendar endpoint/)
  }
  assert.equal(requests, 0)
})

test('the endpoint verifies session and origin before passing credentials to CalDAV', async (context) => {
  const { POST } = load('src/pages/calendar/icloud.ts')
  const base = 'https://time2gather.org'
  const url = new URL('/calendar/icloud', base)
  const original = process.env.ICLOUD_CALENDAR_ENABLED
  process.env.ICLOUD_CALENDAR_ENABLED = 'true'
  context.after(() => {
    if (original === undefined) delete process.env.ICLOUD_CALENDAR_ENABLED
    else process.env.ICLOUD_CALENDAR_ENABLED = original
  })
  const mock = context.mock.method(globalThis, 'fetch', (target) => {
    const dest = String(target)
    if (dest.includes('/v1/auth/me')) {
      return Response.json({ success: true, data: { userId: 7 } })
    }
    if (dest.endsWith('/principal/')) {
      return multi(props('/principal/', '<c:calendar-home-set><d:href>/calendars/</d:href></c:calendar-home-set>'))
    }
    if (dest.endsWith('/calendars/')) {
      return multi(props('/calendars/work/', '<d:resourcetype><c:calendar/></d:resourcetype><d:displayname>Work</d:displayname>'))
    }
    assert.equal(dest, 'https://caldav.icloud.com/')
    return multi(props('/', '<d:current-user-principal><d:href>/principal/</d:href></d:current-user-principal>'))
  })
  const invoke = (origin, cookie = '') => POST({
    url,
    request: new Request(url, {
      method: 'POST',
      headers: { 'Cookie': cookie, 'Origin': origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'list', ...credentials }),
    }),
  })
  assert.equal((await invoke('https://another.example', '__session=fixture')).status, 403)
  assert.equal((await invoke(base)).status, 401)
  assert.equal(mock.mock.callCount(), 0)
  const response = await invoke(base, '__session=fixture')
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), { calendars: [{ id: 'https://caldav.icloud.com/calendars/work/', name: 'Work' }] })
  assert.equal(mock.mock.callCount(), 4)
})

test('the endpoint accepts only configured public origins when Hosting rewrites the request host', async (context) => {
  const { POST } = load('src/pages/calendar/icloud.ts')
  const env = {
    ICLOUD_CALENDAR_ENABLED: 'true',
    ICLOUD_CALENDAR_ORIGINS: 'https://time2gather.org https://calendar-preview.web.app',
  }
  for (const [key, value] of Object.entries(env)) {
    const original = process.env[key]
    process.env[key] = value
    context.after(() => {
      if (original === undefined) delete process.env[key]
      else process.env[key] = original
    })
  }
  const url = new URL('https://time2gather-web.run.app/calendar/icloud')
  const invoke = (origin, site = 'same-origin') => POST({
    url,
    request: new Request(url, {
      method: 'POST',
      headers: { 'Origin': origin, 'Sec-Fetch-Site': site, 'Content-Type': 'application/json' },
      body: '{}',
    }),
  })
  assert.equal((await invoke('https://time2gather.org')).status, 401)
  assert.equal((await invoke('https://calendar-preview.web.app')).status, 401)
  assert.equal((await invoke('https://time2gather.org.preview.example')).status, 403)
  assert.equal((await invoke('http://time2gather.org')).status, 403)
  assert.equal((await invoke('https://time2gather.org', 'cross-site')).status, 403)
})
