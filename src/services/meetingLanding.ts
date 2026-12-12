import { getMeetingVersion, meetings, type get_meetings_$meetingCode_response } from './meetings'

// Only the server-rendered meeting landing uses this deployment setting.
const apiBaseURL = process.env.MEETING_SSR_API_URL?.trim() || undefined
const TTL_MS = 60_000
const VERSION_TIMEOUT_MS = 600
const MAX_ENTRIES = 32
const MAX_SNAPSHOT_CHARACTERS = 128 * 1024
const CODE = /^mtg_[a-zA-Z0-9_-]{6,80}$/
type MeetingData = get_meetings_$meetingCode_response['data']
type Snapshot = { data: MeetingData, expiresAt: number }

const snapshots = new Map<string, Snapshot>()
const loading = new Map<string, Promise<{ data: MeetingData, cache: 'hit' | 'miss' }>>()

async function loadAnonymousMeeting (code: string) {
  // This server-side request sends no incoming cookies or authorization.
  return (await meetings.$meetingCode.get(code, { live: true, timeout: 15000, baseURL: apiBaseURL })).data
}

async function resolveLanding (code: string) {
  const snapshot = snapshots.get(code)
  if (snapshot && snapshot.expiresAt > performance.now()) {
    const version = await getMeetingVersion(code, { timeout: VERSION_TIMEOUT_MS, baseURL: apiBaseURL }).catch(() => null)
    if (version === snapshot.data.meetingVersion && snapshot.expiresAt > performance.now()) {
      return { data: snapshot.data, cache: 'hit' as const }
    }
  }
  snapshots.delete(code)

  const started = performance.now()
  const data = await loadAnonymousMeeting(code)
  if (data?.meetingVersion != null && started + TTL_MS > performance.now()
    && JSON.stringify(data).length <= MAX_SNAPSHOT_CHARACTERS) {
    if (snapshots.size >= MAX_ENTRIES) snapshots.delete(snapshots.keys().next().value!)
    snapshots.set(code, { data, expiresAt: started + TTL_MS })
  }
  return { data, cache: 'miss' as const }
}

export async function getMeetingLanding (code: string) {
  if (!CODE.test(code)) return { data: await loadAnonymousMeeting(code), cache: 'bypass' }

  const pending = loading.get(code)
  if (pending) return { data: (await pending).data, cache: 'joined' }
  if (loading.size >= MAX_ENTRIES) return { data: await loadAnonymousMeeting(code), cache: 'bypass' }

  const request = resolveLanding(code).finally(() => {
    loading.delete(code)
  })
  loading.set(code, request)
  return request
}
