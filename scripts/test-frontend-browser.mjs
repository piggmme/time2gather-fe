import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { startBrowserTestApp } from './browser-test-app.mjs'
import { createTimePickerFixture } from './test-time-picker-fixture.mjs'
import { waitForServer } from './wait-for-server.mjs'

const output = path.resolve('.preflight/evidence')
fs.mkdirSync(output, { recursive: true })
const children = []
const fixture = createTimePickerFixture().server
let server
// Caller shell variables must not silently narrow the required language suite.
for (const name of ['QA_LOCALES', 'UI_WIDTHS', 'UI_SCENARIO', 'UI_ENGINES', 'BUTTON_WIDTHS', 'BUTTON_BASE', 'CREATE_RED', 'PICKER_ENGINE', 'SHARE_IMAGE_BASELINE']) {
  delete process.env[name]
}

async function run (args, env = {}) {
  const started = performance.now()
  const child = spawn(process.execPath, args, { env: { ...process.env, ...env }, stdio: 'inherit' })
  children.push(child)
  await new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('exit', code => code === 0 ? resolve() : reject(new Error(`${args.join(' ')} failed (${code})`)))
  })
  console.log(`Completed ${args[0]} in ${((performance.now() - started) / 1000).toFixed(1)}s`)
}

try {
  if (!process.argv.includes('--browsers-installed')) {
    await run(['node_modules/@playwright/test/cli.js', 'install', 'chromium', 'webkit'])
  }
  await run(['node_modules/astro/astro.js', 'preferences', 'disable', 'devToolbar'])
  await new Promise((resolve, reject) => {
    fixture.once('error', reject)
    fixture.listen(0, '127.0.0.1', resolve)
  })
  const api = `http://127.0.0.1:${fixture.address().port}`
  server = await startBrowserTestApp(api)
  children.push(server.child)
  const base = server.origin
  await waitForServer(`${base}/meetings/create`, server.child, { logs: server.logs })
  const sharedFixtureSuites = [
    ['test-landing-first-screen.mjs', { LANDING_BASE: base, LANDING_OUTPUT: `${output}/landing` }],
    ['test-keyboard-done.mjs', { DONE_ENGINES: 'chromium', DONE_BASE: base, DONE_OUTPUT: `${output}/keyboard` }],
    ['test-ui-refinement.mjs', { UI_BASE: base, UI_OUTPUT: `${output}/ui` }],
    ['test-brand-assets.mjs', { BRAND_BASE: base, BRAND_OUTPUT: `${output}/brand` }],
    ['verify-meeting-name-copy.mjs', { NAME_COPY_BASE: base, NAME_COPY_OUTPUT: `${output}/name-copy` }],
    ['test-share-images.mjs', { SHARE_IMAGE_OUTPUT: `${output}/share-images` }],
    ['test-time-picker.mjs', { PICKER_CHANNEL: 'chromium', PICKER_BASE: base, PICKER_FIXTURE_ORIGIN: api, PICKER_OUTPUT: `${output}/picker` }],
    ['test-create-flow-layout.mjs', { QA_LOCALES: 'ko,de,ar', CREATE_BASE: base, CREATE_OUTPUT: `${output}/layout` }],
    ['test-half-hour-slots.mjs', { HALF_HOUR_BASE: base, HALF_HOUR_FIXTURE_ORIGIN: api, HALF_HOUR_OUTPUT: `${output}/half-hour` }],
  ]
  const isolatedSuites = [
    ['verify-meeting-ssr-origin.mjs', {}],
    ['test-meeting-runtime.mjs', {}],
    ['test-participants-tab.mjs', { PARTICIPANTS_ENGINE: 'chromium' }],
    ['test-comment-initial-loading.mjs', { COMMENT_LOADING_OUTPUT: `${output}/comment-loading` }],
    ['test-result-comment-shortcut.mjs', { RESULT_SHORTCUT_OUTPUT: `${output}/result-comment-shortcut` }],
    ['test-result-location-voters.mjs', { RESULT_VOTERS_OUTPUT: `${output}/result-voters` }],
    ['test-button-roles.mjs', {
      BUTTON_SCENARIOS: 'home,search,create,time,guest-vote,comments,reply,reactions,edit', BUTTON_OUTPUT: `${output}/buttons`,
    }],
  ]
  const runSuites = async (suites) => {
    for (const [script, env] of suites) {
      console.log(`Browser regression: ${script}`)
      await run([`scripts/${script}`], env)
    }
  }
  // Each isolated suite starts its own fixture and SSR process on assigned ports.
  // Keep tests that share the time-picker fixture in order.
  const results = await Promise.allSettled([
    runSuites(sharedFixtureSuites),
    runSuites(isolatedSuites),
  ])
  for (const result of results) {
    if (result.status === 'rejected') throw result.reason
  }
  await run(['scripts/test-ui-consistency.mjs', '--own-app'], {
    UI_CONSISTENCY_OUTPUT: `${output}/consistency`,
  })
  fs.copyFileSync(`${output}/consistency/green.json`, `${output}/consistency/verification.json`)
  await run(['scripts/test-mobile-result-layout.mjs', '--own-app'], {
    MOBILE_RESULT_OUTPUT: `${output}/mobile-result`,
  })
} catch (error) {
  if (server) console.error(server.logs())
  throw error
} finally {
  fixture.closeAllConnections()
  if (fixture.listening) await new Promise(resolve => fixture.close(resolve))
  await Promise.all(children.filter(child => child.exitCode === null && !child.signalCode).map(child => new Promise((resolve) => {
    child.once('exit', resolve)
    child.kill('SIGTERM')
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000)
    timer.unref()
  })))
}
