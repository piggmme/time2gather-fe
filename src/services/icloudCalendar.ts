import type { PersonalEvent } from './googleCalendar'

export type ICloudResult = { events: PersonalEvent[], incomplete: boolean, saved?: boolean }

export async function requestICloud<T> (body: object, signal: AbortSignal): Promise<T> {
  const response = await fetch('/calendar/icloud', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
    signal,
  })
  const data = await response.json()
  if (!response.ok) {
    const kind = data?.error
    throw new Error(['credentials', 'rate', 'session'].includes(kind) ? kind : 'unavailable')
  }
  return data
}

export type ICloudResume = { saved: false } | (ICloudResult & { saved: true })
