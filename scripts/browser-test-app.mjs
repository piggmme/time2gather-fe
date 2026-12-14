import { fork } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'

const entry = fileURLToPath(new URL('./browser-test-app.mjs', import.meta.url))

// Keep SSR in its own process so fixture routing and the compiled environment
// stay isolated. The server keeps the OS-assigned port until the test ends.
export async function startBrowserTestApp (api, { port = 0 } = {}) {
  const env = { ...process.env, HOST: '127.0.0.1', PORT: String(port), ASTRO_NODE_AUTOSTART: 'disabled' }
  if (api) {
    env.PREFLIGHT_FIXTURE_API = api
    env.MEETING_SSR_API_URL ??= `${api}/api`
  }
  const child = fork(entry, ['--serve'], {
    env,
    execArgv: api ? ['--import', './scripts/fixture-ssr-loader.mjs'] : [],
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  })
  let logs = ''
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk) => {
      logs = (logs + chunk).slice(-8000)
    })
  }
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 45000)
  try {
    const [origin] = await Promise.race([
      once(child, 'message', { signal: controller.signal }),
      once(child, 'exit', { signal: controller.signal }).then(([code, signal]) => {
        throw new Error(`server exited (${code ?? signal})`)
      }),
    ])
    return { child, origin, logs: () => logs }
  } catch (error) {
    child.kill('SIGTERM')
    throw new Error(`Browser test server failed to start: ${error.message}\n${logs}`, { cause: error })
  } finally {
    clearTimeout(timeout)
    controller.abort()
  }
}

if (process.argv[2] === '--serve' && process.send) {
  const { startServer } = await import('../dist/server/entry.mjs')
  const app = startServer()
  await once(app.server.server, 'listening')
  process.send(`http://127.0.0.1:${app.server.server.address().port}`, () => process.disconnect())
}
