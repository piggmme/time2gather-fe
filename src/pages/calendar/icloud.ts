import type { APIRoute } from 'astro'
import { getICloudEvents, listICloudCalendars, ICloudCredentialsError } from '../../server/icloudCalendar'
import { isTimeZone } from '../../utils/timezone'

export const prerender = false
const attempts = new Map<string, { count: number, until: number }>()
const maximumBody = 12000

function json (data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

async function readJson (request: Request) {
  const reader = request.body?.getReader()
  if (!reader) throw new Error('Missing request')
  let size = 0
  let body = ''
  const decoder = new TextDecoder()
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return JSON.parse(body + decoder.decode())
      size += value.byteLength
      if (size > maximumBody) throw new Error('Request body too large')
      body += decoder.decode(value, { stream: true })
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

async function authenticatedUser (request: Request) {
  const cookie = /(?:^|;\s*)(__session|accessToken)=([^;\s]+)/.exec(request.headers.get('cookie') ?? '')
  if (!cookie || cookie[2].length > 4096) return
  const base = process.env.API_URL || (import.meta.env.DEV ? 'http://localhost:8080/api' : 'https://time2gather.org/api')
  const response = await fetch(`${base.replace(/\/$/, '')}/v1/auth/me`, {
    headers: { Cookie: `${cookie[1]}=${cookie[2]}` }, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) return
  const payload = await response.json()
  const userId = payload?.data?.userId
  if (payload?.success && typeof userId === 'number') return String(userId)
}

function allowAttempt (user: string) {
  const now = Date.now()
  for (const [id, attempt] of attempts) {
    if (attempt.until <= now) attempts.delete(id)
  }
  let attempt = attempts.get(user)
  if (!attempt) {
    if (attempts.size >= 2000) return false
    attempt = { count: 0, until: now + 60000 }
    attempts.set(user, attempt)
  }
  return ++attempt.count <= 12
}

export const POST: APIRoute = async ({ request, url }) => {
  if (process.env.ICLOUD_CALENDAR_ENABLED !== 'true') return json({ error: 'unavailable' }, 404)
  const origin = request.headers.get('origin')
  const publicOrigins = process.env.ICLOUD_CALENDAR_ORIGINS?.trim().split(/\s+/) ?? []
  // Hosting can replace the request host when it forwards to Cloud Run.
  const allowedOrigin = origin === url.origin || (origin?.startsWith('https://') && publicOrigins.includes(origin))
  if (!allowedOrigin || request.headers.get('sec-fetch-site') === 'cross-site') return json({ error: 'request' }, 403)
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'request' }, 415)
  try {
    const user = await authenticatedUser(request)
    if (!user) return json({ error: 'session' }, 401)
    if (!allowAttempt(user)) return json({ error: 'rate' }, 429)

    let data
    try {
      data = await readJson(request)
    } catch {
      return json({ error: 'request' }, 400)
    }
    const {
      action, email, password, calendarIds, start, end, timezone,
    } = data ?? {}
    if (typeof email !== 'string' || !/^[^\s:@]{1,128}@[^\s:@]{1,128}$/.test(email)
      || typeof password !== 'string' || !/^[a-z]{4}(?:-[a-z]{4}){3}$/i.test(password)) return json({ error: 'credentials' }, 422)

    if (action === 'list') return json({ calendars: await listICloudCalendars({ email, password }) })
    if (action !== 'import' || !Array.isArray(calendarIds) || calendarIds.length < 1 || calendarIds.length > 8
      || calendarIds.some(id => typeof id !== 'string' || id.length > 1024)
      || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < Date.UTC(1900, 0) || end > Date.UTC(2200, 0)
      || end <= start || end - start > 366 * 86400000 || typeof timezone !== 'string' || !isTimeZone(timezone)) {
      return json({ error: 'request' }, 400)
    }
    return json(await getICloudEvents({ email, password }, [...new Set<string>(calendarIds)], { start, end, timezone }))
  } catch (error) {
    return error instanceof ICloudCredentialsError ? json({ error: 'credentials' }, 422) : json({ error: 'unavailable' }, 502)
  }
}
