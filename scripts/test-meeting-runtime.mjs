import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createNavigationFixture } from './navigation-fixture.mjs'
import { waitForServer } from './wait-for-server.mjs'

const config = await readFile(new URL('../Dockerfile', import.meta.url), 'utf8')
const [, args] = /^CMD (\[.*\])$/m.exec(config)
const [, ...entryArgs] = JSON.parse(args)
const importGuard = `
  import { register } from 'node:module'
  const clock = performance.now.bind(performance)
  let offset = 0
  Object.defineProperty(performance, 'now', { value: () => clock() + offset })
  process.on('message', ms => { offset = ms; process.send('advanced') })
  const loader = "export function resolve(specifier, context, next) { if (specifier === 'axios') throw new Error('Meeting SSR must not load Axios'); return next(specifier, context) }"
  register('data:text/javascript,' + encodeURIComponent(loader))
`
const guardURL = 'data:text/javascript,' + encodeURIComponent(importGuard)
let apiCalls = 0
const fixture = createNavigationFixture({
  transformMeeting: (data) => {
    apiCalls++
    return { ...data, meetingVersion: 1 }
  },
  getMeetingVersion: () => 1,
})
fixture.server.prependListener('request', (request, response) => {
  const timing = new URL(request.url, 'http://localhost').searchParams.has('knownVersion') ? 'version;dur=1.25' : 'meeting;dur=2.5, aggregation;dur=0.5'
  response.setHeader('Server-Timing', timing)
})
let child
let exited
try {
  fixture.server.listen(0, '127.0.0.1')
  await once(fixture.server, 'listening')
  const portReservation = createServer().listen(0, '127.0.0.1')
  await once(portReservation, 'listening')
  const port = portReservation.address().port
  await new Promise(resolve => portReservation.close(resolve))
  const origin = `http://127.0.0.1:${port}`
  child = spawn(process.execPath, ['--import', guardURL, ...entryArgs], {
    env: {
      ...process.env, HOST: '127.0.0.1', PORT: String(port),
      MEETING_SSR_API_URL: `http://127.0.0.1:${fixture.server.address().port}/api`,
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  })
  exited = once(child, 'exit')
  let output = ''
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk) => {
      output += chunk.toString()
    })
  }
  await waitForServer(origin + '/ko/', child, { logs: () => output })
  assert.ok(output.includes('"event":"meeting_route_ready"'), 'meeting module must preload before requests are accepted')
  assert.equal(apiCalls, 0, 'startup must not fetch any user meeting')
  const first = await fetch(origin + '/meetings/mtg_runtime')
  assert.equal(first.status, 200)
  const html = await first.text()
  assert.ok(html.includes('Weekend gathering'))
  const island = html.match(/<astro-island(?=[^>]*MeetingLiveView)[^>]+>/)?.[0]
  assert.ok(island)
  for (const field of ['schedule', 'participants', 'summary', 'locationVote']) {
    assert.ok(island.includes(`&quot;${field}&quot;`), `First page must still include ${field}`)
  }
  assert.equal(apiCalls, 1)
  assert.match(first.headers.get('server-timing'), /api-detail-meeting;dur=2.5, api-detail-aggregation;dur=0.5/)
  assert.match(first.headers.get('server-timing'), /meeting-prepare;dur=[\d.]+,.*meeting-data;dur=[\d.]+;desc="miss"/)
  child.send(180000)
  await once(child, 'message')
  const second = await fetch(origin + '/meetings/mtg_runtime')
  await second.text()
  assert.match(second.headers.get('server-timing'), /desc="hit"/)
  assert.match(second.headers.get('server-timing'), /api-detail-version;dur=1.25/)
  assert.equal(apiCalls, 1)
  child.send(301000)
  await once(child, 'message')
  const expired = await fetch(origin + '/meetings/mtg_runtime')
  await expired.text()
  assert.match(expired.headers.get('server-timing'), /desc="miss"/)
  assert.equal(apiCalls, 2)
  assert.ok(output.includes('"event":"meeting_page_timing"'))
  assert.ok(!output.includes('mtg_runtime'), 'structured timings must not expose the invitation code')
} finally {
  if (child && child.exitCode === null && !child.signalCode) child.kill()
  if (exited) await exited
  fixture.server.closeAllConnections()
  fixture.server.close()
}
