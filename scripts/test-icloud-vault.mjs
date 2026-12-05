import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import test from 'node:test'
import { Firestore } from '@google-cloud/firestore'
import { GenericContainer, Wait } from 'testcontainers'

const require = createRequire(import.meta.url)
const { buildSync } = createRequire(createRequire(require.resolve('astro')).resolve('vite'))('esbuild')

function loadRoute () {
  const build = buildSync({
    entryPoints: ['src/pages/calendar/icloud.ts'],
    bundle: true,
    packages: 'external',
    platform: 'node',
    format: 'cjs',
    define: { 'import.meta.env.DEV': 'false' },
    write: false,
  })
  const route = { exports: {} }
  new Function('require', 'module', 'exports', build.outputFiles[0].text)(require, route, route.exports)
  return route.exports.POST
}

test('keeps iCloud connections encrypted and private across visits, and deletes them on disconnect', { timeout: 180000 }, async (context) => {
  const emulator = await new GenericContainer('gcr.io/google.com/cloudsdktool/google-cloud-cli:583.0.0-emulators')
    .withCommand(['gcloud', 'beta', 'emulators', 'firestore', 'start', '--host-port=0.0.0.0:8080', '--project=demo-icloud-vault', '--quiet'])
    .withExposedPorts(8080)
    .withWaitStrategy(Wait.forListeningPorts())
    .start()
  context.after(() => emulator.stop())

  const env = {
    FIRESTORE_EMULATOR_HOST: `${emulator.getHost()}:${emulator.getMappedPort(8080)}`,
    ICLOUD_CALENDAR_ENABLED: 'true',
    ICLOUD_CALENDAR_STORAGE_PROJECT: 'demo-icloud-vault',
    ICLOUD_CALENDAR_STORAGE_DATABASE: 'icloud-calendar-vault',
    ICLOUD_CALENDAR_STORAGE_KEY: randomBytes(32).toString('base64'),
    API_URL: 'https://test.example/api',
  }
  for (const [name, value] of Object.entries(env)) {
    const previous = process.env[name]
    process.env[name] = value
    context.after(() => {
      if (previous === undefined) delete process.env[name]
      else process.env[name] = previous
    })
  }

  const db = new Firestore({ projectId: env.ICLOUD_CALENDAR_STORAGE_PROJECT, databaseId: env.ICLOUD_CALENDAR_STORAGE_DATABASE })
  context.after(() => db.terminate())
  const record = db.collection('privateICloudConnections').doc('40')
  const POST = loadRoute()
  const origin = 'https://test.example'
  const url = new URL('/calendar/icloud', origin)
  const account = {
    email: 'calendar@example.com',
    password: 'abcd-efgh-ijkl-mnop',
    calendarIds: ['https://caldav.icloud.com/42/calendars/Work/'],
  }
  const range = { start: Date.UTC(2026, 10, 15), end: Date.UTC(2026, 10, 16), timezone: 'UTC' }
  const authorization = `Basic ${Buffer.from(`${account.email}:${account.password}`).toString('base64')}`
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:demo', 'SUMMARY:Design review', 'DTSTART:20261115T100000Z', 'DTEND:20261115T110000Z', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')
  let appleStatus = 207
  let blockApple
  context.mock.method(globalThis, 'fetch', async (target, options) => {
    if (target === `${env.API_URL}/v1/auth/me`) {
      return Response.json({ success: true, data: { userId: options.headers.Cookie === '__session=owner' ? 40 : 41 } })
    }
    assert.equal(String(target), account.calendarIds[0])
    assert.equal(options.headers.Authorization, authorization)
    if (blockApple) await blockApple()
    return new Response(appleStatus === 207
      ? `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:propstat><d:prop><c:calendar-data><![CDATA[${ics}]]></c:calendar-data></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`
      : null, { status: appleStatus })
  })

  const invoke = (body, cookie = '__session=owner', site = origin) => POST({
    url,
    request: new Request(url, {
      method: 'POST',
      headers: { 'Origin': site, 'Cookie': cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
  const importBody = { action: 'import', ...account, ...range }
  const resume = { action: 'resume', ...range }
  const disconnect = { action: 'disconnect' }

  const oneTime = await invoke({ ...importBody, remember: false })
  assert.equal(oneTime.status, 200)
  assert.equal((await record.get()).exists, false)
  appleStatus = 502
  const unavailable = await invoke({ ...importBody, remember: true })
  assert.deepEqual(await unavailable.json(), { events: [], incomplete: true })
  assert.equal((await record.get()).exists, false)

  appleStatus = 207
  const optedIn = await invoke({ ...importBody, remember: true })
  assert.equal(optedIn.status, 200)
  assert.equal((await optedIn.json()).saved, true)
  const stored = (await record.get()).data()
  assert.deepEqual(Object.keys(stored).sort(), ['revision', 'sealed'])
  for (const value of [account.email, account.password, account.calendarIds[0], 'Design review']) {
    assert.equal(JSON.stringify(stored).includes(value), false)
  }

  const restored = await invoke(resume)
  assert.equal(restored.status, 200)
  assert.equal(restored.headers.get('Cache-Control'), 'no-store')
  const restoredBody = await restored.json()
  assert.equal(restoredBody.saved, true)
  assert.equal(restoredBody.events[0].title, 'Design review')
  assert.equal(restoredBody.password, undefined)
  assert.equal((await invoke(resume, '')).status, 401)
  assert.equal((await invoke(disconnect, '__session=owner', 'https://external.example')).status, 403)
  assert.deepEqual(await (await invoke(resume, '__session=other')).json(), { saved: false })
  assert.equal((await invoke(disconnect, '__session=other')).status, 200)
  assert.equal((await record.get()).exists, true)

  let intercepted
  let continueApple
  const arrived = new Promise((resolve) => {
    intercepted = resolve
  })
  const delayed = new Promise((resolve) => {
    continueApple = resolve
  })
  blockApple = () => {
    intercepted()
    return delayed
  }
  const update = invoke({ ...importBody, remember: true })
  await arrived
  try {
    assert.equal((await invoke(disconnect)).status, 200)
  } finally {
    continueApple()
    blockApple = undefined
  }
  assert.equal((await update).status, 409)
  assert.equal((await record.get()).exists, false)
  assert.deepEqual(await (await invoke(resume)).json(), { saved: false })
  assert.equal((await invoke(disconnect)).status, 200)

  assert.equal((await invoke({ ...importBody, remember: true })).status, 200)
  appleStatus = 401
  assert.deepEqual(await (await invoke(resume)).json(), { saved: false })
  assert.equal((await record.get()).exists, false)
})
