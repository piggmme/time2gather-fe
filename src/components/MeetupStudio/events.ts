import type { When } from './EventWhen'
import type { SiteProps } from './EventSite'
import type { defaults } from './StudioOptions'

export type Settings = {
  endsAt: number
  zone: string
  questions: string[]
  capacity: number
  automatic: boolean
  closed: boolean
}
export type Live = Omit<SiteProps, 'preview' | 'canvas'> & Settings & { paid?: boolean }
export type DraftPage = Live & {
  when?: When
  paymentUrl: string
  options: typeof defaults
  manual: boolean
  art: boolean
}
export type Revision = { version: number, live: number }
export type Publication = Revision & { page: Live, seats: number }
export type State = 'pending' | 'approved' | 'waiting' | 'payment' | 'rejected' | 'cancelled'
export const stateKey: Record<State, string> = {
  pending: 'studio.pending', approved: 'studio.approved', waiting: 'studio.waiting',
  payment: 'studio.payment', rejected: 'studio.rejected', cancelled: 'studio.cancelled',
}
export type Registration = { state: State | 'none', paymentUrl?: string }
export const api = (import.meta.env.PUBLIC_API_URL || '/api') + '/v1/meetups'
export function eventId (key: string) {
  const value = new URLSearchParams(location.search).get(key)
  return value && /^[0-9a-f-]{36}$/.test(value) ? value : ''
}
export async function request<T> (path: string, token = '', body?: object): Promise<T> {
  const result = await fetch(api + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(token && { Authorization: 'Bearer ' + token }), ...(body && { 'Content-Type': 'application/json' }) },
    credentials: 'omit', cache: 'no-store', body: body && JSON.stringify(body),
  })
  if (!result.ok) throw new Error(String(result.status))
  return result.json()
}
export function failure (error: unknown) {
  switch ((error as Error).message) {
    case '401': return 'studio.signAgain'
    case '409': return 'studio.conflict'
    case '413': return 'studio.tooLarge'
    default: return 'common.error'
  }
}

export function localInput (millis: number) {
  if (!millis) return ''
  const offset = new Date(millis).getTimezoneOffset() * 60000
  return new Date(millis - offset).toISOString().slice(0, 16)
}
