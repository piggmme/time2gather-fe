import { defaultLocale } from '../i18n/config'
import type { get_meetings_$meetingCode_response } from './meetings'

const apiBaseURL = (process.env.MEETING_SSR_API_URL?.trim()
  || import.meta.env.API_URL
  || import.meta.env.PUBLIC_API_URL
  || (import.meta.env.DEV ? 'http://localhost:8080/api' : 'https://time2gather.org/api')).replace(/\/$/, '')
const TTL_MS = 300_000
const MAX_ENTRIES = 32
const MAX_SNAPSHOT_CHARACTERS = 128 * 1024
const CODE = /^mtg_[a-zA-Z0-9_-]{6,80}$/
type MeetingData = get_meetings_$meetingCode_response['data']
type Snapshot = { data: MeetingData, profile: string, expiresAt: number }
type Landing = { data: MeetingData, cache: 'hit' | 'miss' | 'joined' | 'bypass', apiTimings?: string }

const snapshots = new Map<string, Snapshot>()
const loading = new Map<string, Promise<Landing>>()

async function loadAnonymousMeeting (code: string, knownVersion?: number, profile?: string) {
  const suffix = knownVersion == null ? '' : `&knownVersion=${knownVersion}`
  const response = await fetch(`${apiBaseURL}/v1/meetings/${encodeURIComponent(code)}?live=true${suffix}`, {
    credentials: 'omit',
    headers: { 'Accept-Language': defaultLocale, ...(profile ? { 'X-Meeting-Profile': profile } : {}) },
    signal: AbortSignal.timeout(15000),
  })
  const apiTimings = response.headers.get('Server-Timing')?.split(',').map(phase => `api-detail-${phase.trim()}`).join(', ')
  if (response.status === 204 && knownVersion != null) return { apiTimings, data: null }
  if (!response.ok) throw new Error(`Meeting API returned ${response.status}`)
  const payload = await response.json() as { success: boolean, data: MeetingData }
  if (!payload.success || !payload.data) throw new Error('Meeting API returned an unsuccessful response')
  return { apiTimings, data: payload.data, profile: response.headers.get('X-Meeting-Profile') }
}

async function resolveLanding (code: string, cacheable: boolean): Promise<Landing> {
  const snapshot = cacheable ? snapshots.get(code) : undefined
  const started = performance.now()
  const knownVersion = snapshot && snapshot.expiresAt > started ? snapshot.data.meetingVersion : null
  let detail = await loadAnonymousMeeting(code, knownVersion ?? undefined, snapshot?.profile)
  if (detail.data === null) {
    if (snapshot && snapshot.expiresAt > performance.now()) {
      return { data: snapshot.data, cache: 'hit', apiTimings: detail.apiTimings }
    }
    detail = await loadAnonymousMeeting(code)
  }
  const data = detail.data
  if (!data) throw new Error('Missing meeting detail')
  if (!cacheable) return { data, cache: 'bypass', apiTimings: detail.apiTimings }
  snapshots.delete(code)
  if (detail.profile && data?.meetingVersion != null && data.meetingVersion > 0 && started + TTL_MS > performance.now()
    && JSON.stringify(data).length <= MAX_SNAPSHOT_CHARACTERS) {
    if (snapshots.size >= MAX_ENTRIES) snapshots.delete(snapshots.keys().next().value!)
    snapshots.set(code, { data, profile: detail.profile, expiresAt: started + TTL_MS })
  }
  return { data, cache: 'miss', apiTimings: detail.apiTimings }
}

export async function getMeetingLanding (code: string): Promise<Landing> {
  if (!CODE.test(code)) return resolveLanding(code, false)

  const pending = loading.get(code)
  if (pending) return { data: (await pending).data, cache: 'joined' }
  if (loading.size >= MAX_ENTRIES) return resolveLanding(code, false)

  const request = resolveLanding(code, true).finally(() => {
    loading.delete(code)
  })
  loading.set(code, request)
  return request
}
