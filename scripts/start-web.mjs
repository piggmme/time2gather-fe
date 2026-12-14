// Keep Astro's generated server from opening its listener before the route is loaded.
process.env.ASTRO_NODE_AUTOSTART = 'disabled'
const { startServer } = await import('../dist/server/entry.mjs')
const preloadStarted = performance.now()
await import('../dist/server/pages/meetings/_meetingcode_.astro.mjs')
console.log(JSON.stringify({ event: 'meeting_route_ready', preload_ms: Number((performance.now() - preloadStarted).toFixed(2)) }))

const { server } = startServer()
server.server.prependListener('request', (request, response) => {
  if (request.method !== 'GET' || !/^\/meetings\/mtg_[a-zA-Z0-9_-]{6,80}\/?(?:\?|$)/.test(request.url ?? '')) return
  const started = performance.now()
  const traceId = request.headers['x-cloud-trace-context']?.match(/^([0-9a-f]{32})(?:\/|$)/)?.[1]
  response.once('finish', () => {
    console.log(JSON.stringify({
      event: 'meeting_page_timing',
      trace_id: traceId,
      status: response.statusCode,
      node_total_ms: Number((performance.now() - started).toFixed(2)),
      server_timing: response.getHeader('Server-Timing'),
    }))
  })
})
