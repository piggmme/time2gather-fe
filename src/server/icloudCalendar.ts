import { XMLParser } from 'fast-xml-parser'
import ICAL from 'ical.js'
import { inspectWallTime } from '../utils/timezone'
import type { PersonalEvent } from '../services/googleCalendar'

export type ICloudCredentials = { email: string, password: string }
export type ICloudRange = { start: number, end: number, timezone: string }
export type ICloudCalendar = { id: string, name: string }

export class ICloudCredentialsError extends Error {}

const root = new URL('https://caldav.icloud.com/')
const maxResponseBytes = 3_000_000
const xml = new XMLParser({ removeNSPrefix: true, ignoreAttributes: false, parseTagValue: false, processEntities: true })
const redirects = new Set([301, 302, 303, 307, 308])

function appleUrl (input: string, base = root) {
  const url = new URL(input, base)
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash
    || !/^(?:p\d{1,5}-)?caldav\.icloud\.com$/.test(url.hostname)) {
    throw new Error('Invalid Apple Calendar endpoint')
  }
  return url
}

async function readResponse (response: Response) {
  if (!response.body) throw new Error('Empty calendar response')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxResponseBytes) throw new Error('Calendar response too large')
      text += decoder.decode(value, { stream: true })
    }
    return text + decoder.decode()
  } finally {
    await reader.cancel().catch(() => {})
  }
}

type Element = { [key: string]: unknown }
const asObject = (value: unknown): Element => value && typeof value === 'object' ? value as Element : {}
const asList = (value: unknown) => value === undefined ? [] : Array.isArray(value) ? value : [value]
const asText = (value: unknown) => typeof value === 'string' ? value : undefined

function properties (response: unknown) {
  return asList(asObject(response).propstat).flatMap((group): Element[] => {
    const { status, prop } = asObject(group)
    return typeof status === 'string' && /\s2\d\d(?:\s|$)/.test(status) ? [asObject(prop)] : []
  })
}

function property (responses: unknown[], name: string) {
  return responses.flatMap(properties).find(item => name in item)?.[name]
}

function requiredHref (value: unknown, base: URL) {
  const href = asText(asObject(value).href)
  if (!href) throw new Error('Missing calendar collection')
  return appleUrl(href, base)
}

const propfind = (props: string) => `<?xml version="1.0" encoding="UTF-8"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop>${props}</d:prop></d:propfind>`

function createClient (credentials: ICloudCredentials, request: typeof fetch, signal: AbortSignal) {
  const authorization = `Basic ${Buffer.from(`${credentials.email}:${credentials.password}`).toString('base64')}`
  return async function exchange (url: URL, method: 'PROPFIND' | 'REPORT', body: string, depth: '0' | '1') {
    for (let hop = 0; hop < 5; hop++) {
      const response = await request(appleUrl(url.href), {
        method,
        redirect: 'manual',
        signal,
        cache: 'no-store',
        headers: { 'Authorization': authorization, 'Depth': depth, 'Content-Type': 'application/xml; charset=utf-8' },
        body,
      })
      if (redirects.has(response.status)) {
        await response.body?.cancel()
        const location = response.headers.get('location')
        if (!location) throw new Error('Apple Calendar redirect is missing a location')
        url = appleUrl(location, url)
        continue
      }
      if (response.status === 401 || (response.status === 403 && method === 'PROPFIND')) {
        await response.body?.cancel()
        throw new ICloudCredentialsError()
      }
      if (response.status !== 207) {
        await response.body?.cancel()
        throw new Error('Apple Calendar did not return calendar data')
      }
      const text = await readResponse(response)
      if (/<!doctype|<!entity/i.test(text)) throw new Error('Calendar response contains an XML declaration for entities')
      const multistatus = asObject(xml.parse(text)).multistatus
      if (multistatus === undefined) throw new Error('Invalid calendar response')
      return { url, responses: asList(asObject(multistatus).response) }
    }
    throw new Error('Too many Apple Calendar redirects')
  }
}

export async function listICloudCalendars (credentials: ICloudCredentials, request = fetch, signal = AbortSignal.timeout(16000)) {
  const exchange = createClient(credentials, request, signal)
  const discovery = await exchange(root, 'PROPFIND', propfind('<d:current-user-principal/>'), '0')
  const principal = requiredHref(property(discovery.responses, 'current-user-principal'), discovery.url)
  const principalData = await exchange(principal, 'PROPFIND', propfind('<c:calendar-home-set/>'), '0')
  const home = requiredHref(property(principalData.responses, 'calendar-home-set'), principalData.url)
  const calendars = await exchange(home, 'PROPFIND', propfind('<d:resourcetype/><d:displayname/><c:supported-calendar-component-set/>'), '1')
  return calendars.responses.flatMap((response): ICloudCalendar[] => {
    const props = Object.assign({}, ...properties(response))
    const href = asText(asObject(response).href)
    if (!href || !('calendar' in asObject(props.resourcetype))) return []
    const supports = asList(asObject(props['supported-calendar-component-set']).comp)
    if (supports.length && !supports.some(comp => asObject(comp)['@_name'] === 'VEVENT')) return []
    return [{ id: appleUrl(href, calendars.url).href, name: asText(props.displayname) ?? '' }]
  }).slice(0, 50)
}

type ICalTime = InstanceType<typeof ICAL.Time>

function instant (time: ICalTime, timezone: string) {
  if (!time.isDate && time.zone.tzid !== 'floating') return time.toUnixTime() * 1000
  const [date, clock = '00:00:00'] = time.toString().split('T')
  const { instant } = inspectWallTime(date, clock.slice(0, 5), timezone)
  return instant === undefined ? NaN : instant + Number(clock.slice(6, 8) || 0) * 1000
}

function parseEvents (data: string, collection: string, range: ICloudRange) {
  const calendar = new ICAL.Component(ICAL.parse(data))
  const events = calendar.getAllSubcomponents('vevent').map(component => new ICAL.Event(component))
  const results: PersonalEvent[] = []
  let incomplete = false

  const add = (event: InstanceType<typeof ICAL.Event>, from: ICalTime, to: ICalTime) => {
    const transparency = event.component.getFirstPropertyValue('transp')
    const status = event.component.getFirstPropertyValue('status')
    if (String(transparency).toUpperCase() === 'TRANSPARENT' || String(status).toUpperCase() === 'CANCELLED') return
    const start = instant(from, range.timezone)
    const end = instant(to, range.timezone)
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      incomplete = true
      return
    }
    if (end <= start || end <= range.start || start >= range.end) return
    results.push({
      key: JSON.stringify([collection, event.uid, start]), title: event.summary?.slice(0, 300), start, end, allDay: from.isDate,
    })
  }

  for (const event of events) {
    if (!event.isRecurring()) {
      add(event, event.startDate, event.endDate)
      continue
    }
    for (const exception of events.filter(item => item.uid === event.uid && item.isRecurrenceException())) event.relateException(exception)
    const iterator = event.iterator()
    let iterations = 0
    while (iterations++ < 4000) {
      const occurrence = iterator.next()
      if (!occurrence || instant(occurrence, range.timezone) >= range.end) break
      const { item, startDate, endDate } = event.getOccurrenceDetails(occurrence)
      add(item as InstanceType<typeof ICAL.Event>, startDate, endDate)
    }
    if (iterations > 4000) incomplete = true
  }
  return { events: results, incomplete }
}

export async function getICloudEvents (credentials: ICloudCredentials, ids: string[], range: ICloudRange, request = fetch, signal = AbortSignal.timeout(16000)) {
  const urls = ids.map(id => appleUrl(id))
  const exchange = createClient(credentials, request, signal)
  const format = (epoch: number) => new Date(epoch).toISOString().replaceAll(/[-:]|\.\d{3}/g, '')
  const bounds = `start="${format(range.start)}" end="${format(range.end)}"`
  const body = `<?xml version="1.0" encoding="UTF-8"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-data><c:expand ${bounds}/></c:calendar-data></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range ${bounds}/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`
  const events = new Map<string, PersonalEvent>()
  let incomplete = false

  for (const url of urls) {
    let responses: unknown[]
    try {
      ;({ responses } = await exchange(url, 'REPORT', body, '1'))
    } catch (error) {
      if (error instanceof ICloudCredentialsError) throw error
      incomplete = true
      continue
    }
    for (const response of responses) {
      const data = asText(property([response], 'calendar-data'))
      if (!data) {
        incomplete = true
        continue
      }
      try {
        const parsed = parseEvents(data, url.href, range)
        incomplete ||= parsed.incomplete
        for (const event of parsed.events) events.set(event.key, event)
      } catch {
        incomplete = true
      }
    }
  }
  return { events: [...events.values()].sort((a, b) => a.start - b.start), incomplete }
}
