import { inspectWallTime } from '../utils/timezone'

const scopes = [
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events.readonly',
]

export type GoogleCalendar = { id: string, summary?: string, summaryOverride?: string, primary?: boolean }
export type CalendarAccess = { token: string, expiresAt: number }
export type PersonalEvent = {
  key: string
  title?: string
  start: number
  end: number
  allDay: boolean
}
export type CalendarEventSlots = Record<string, Record<string, PersonalEvent[]>>

type TokenResponse = { error?: string, access_token: string, expires_in: number, scope: string }
type OAuthClient = {
  initTokenClient: (config: {
    client_id: string
    scope: string
    include_granted_scopes: boolean
    callback: (response: TokenResponse) => void
    error_callback: () => void
  }) => { requestAccessToken: (options: { prompt: string }) => void }
  hasGrantedAllScopes: (response: TokenResponse, ...scopes: string[]) => boolean
}

const getOAuth = () => (window as Window & { google?: { accounts?: { oauth2?: OAuthClient } } }).google?.accounts?.oauth2
let loading: Promise<OAuthClient> | undefined

export function loadCalendarOAuth () {
  const oauth = getOAuth()
  if (oauth) return Promise.resolve(oauth)
  loading ??= new Promise<OAuthClient>((resolve, reject) => {
    const script = document.createElement('script')
    const fail = () => {
      window.clearTimeout(timeout)
      script.remove()
      loading = undefined
      reject(new Error('Google authorization unavailable'))
    }
    const timeout = window.setTimeout(fail, 15000)
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onerror = fail
    script.onload = () => {
      const client = getOAuth()
      if (!client) return fail()
      window.clearTimeout(timeout)
      resolve(client)
    }
    document.head.appendChild(script)
  })
  return loading
}

export function requestCalendarAccess (clientId: string): Promise<CalendarAccess> {
  return new Promise((resolve, reject) => {
    const oauth = getOAuth()
    if (!oauth) return reject(new Error('Google authorization unavailable'))
    const fail = () => {
      window.clearTimeout(timeout)
      reject(new Error('Calendar authorization incomplete'))
    }
    const timeout = window.setTimeout(fail, 120000)
    try {
      oauth.initTokenClient({
        client_id: clientId,
        scope: scopes.join(' '),
        include_granted_scopes: false,
        callback: (response) => {
          if (response.error || !response.access_token || !(response.expires_in > 0)
            || !oauth.hasGrantedAllScopes(response, ...scopes)) return fail()
          window.clearTimeout(timeout)
          resolve({ token: response.access_token, expiresAt: Date.now() + Number(response.expires_in) * 1000 })
        },
        error_callback: fail,
      }).requestAccessToken({ prompt: 'select_account' })
    } catch {
      fail()
    }
  })
}

export class CalendarAccessExpired extends Error {}

async function calendarRequest<T> (path: string, token: string, signal: AbortSignal): Promise<T> {
  const headers = new Headers({ Authorization: `Bearer ${token}` })
  const response = await fetch(`https://www.googleapis.com/calendar/v3/${path}`, {
    headers,
    signal,
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  })
  if (response.status === 401) throw new CalendarAccessExpired()
  if (!response.ok) throw new Error('Calendar request failed')
  return response.json()
}

export async function listGoogleCalendars (token: string, signal: AbortSignal) {
  const calendars: GoogleCalendar[] = []
  const query = new URLSearchParams({ fields: 'nextPageToken,items(id,summary,summaryOverride,primary)' })
  const seen = new Set<string>()
  let pageToken: string | undefined
  do {
    if (pageToken) {
      if (seen.has(pageToken)) throw new Error('Repeated calendar page')
      seen.add(pageToken)
      query.set('pageToken', pageToken)
    }
    const page = await calendarRequest<{ items?: GoogleCalendar[], nextPageToken?: string }>(`users/me/calendarList?${query}`, token, signal)
    calendars.push(...(page.items ?? []))
    pageToken = page.nextPageToken
  } while (pageToken)
  return calendars
}

type EventTime = { date?: string, dateTime?: string, timeZone?: string }
type GoogleEvent = {
  id: string
  summary?: string
  status?: string
  transparency?: string
  start?: EventTime
  end?: EventTime
  attendees?: { self?: boolean, responseStatus?: string }[]
}

function eventInstant (value: EventTime | undefined, zone: string) {
  if (value?.dateTime) return Date.parse(value.dateTime)
  if (value?.date) return inspectWallTime(value.date, '00:00', value.timeZone ?? zone).instant
}

export async function getGoogleCalendarEvents (token: string, ids: string[], start: number, end: number, signal: AbortSignal) {
  const events: PersonalEvent[] = []
  let incomplete = false
  for (const id of ids) {
    const query = new URLSearchParams({
      timeMin: new Date(start).toISOString(),
      timeMax: new Date(end).toISOString(),
      singleEvents: 'true',
      showDeleted: 'false',
      fields: 'nextPageToken,timeZone,items(id,summary,status,transparency,start,end,attendees(self,responseStatus))',
    })
    const seen = new Set<string>()
    try {
      do {
        const page = await calendarRequest<{ items?: GoogleEvent[], timeZone: string, nextPageToken?: string }>(
          `calendars/${encodeURIComponent(id)}/events?${query}`, token, signal,
        )
        for (const event of page.items ?? []) {
          if (event.status === 'cancelled' || event.transparency === 'transparent'
            || event.attendees?.some(person => person.self && person.responseStatus === 'declined')) continue
          const start = eventInstant(event.start, page.timeZone)
          const end = eventInstant(event.end, page.timeZone)
          if (start === undefined || end === undefined || !Number.isFinite(start) || !(end > start)) {
            incomplete = true
            continue
          }
          events.push({
            key: JSON.stringify([id, event.id]), title: event.summary, start, end, allDay: Boolean(event.start?.date),
          })
        }
        if (!page.nextPageToken) break
        if (seen.has(page.nextPageToken)) throw new Error('Repeated event page')
        seen.add(page.nextPageToken)
        query.set('pageToken', page.nextPageToken)
      } while (!signal.aborted)
    } catch (error) {
      if (signal.aborted || error instanceof CalendarAccessExpired) throw error
      incomplete = true
    }
  }
  return { events: events.sort((a, b) => a.start - b.start), incomplete }
}
