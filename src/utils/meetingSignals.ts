import { firebaseConfig } from './firebasePerformance'
import { getMeetingVersion } from '../services/meetings'

const CODE = /^mtg_[a-zA-Z0-9_-]{6,80}$/
const FALLBACK_INTERVAL_MS = 30_000
type Stop = () => void

let database: Promise<import('firebase/firestore').Firestore> | undefined

async function connect (code: string, update: (version: number | null) => void, fail: () => void) {
  const emulator = import.meta.env.PUBLIC_FIRESTORE_EMULATOR_HOST
  if (!CODE.test(code) || (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) && !emulator)) {
    throw new Error('Meeting change stream unavailable')
  }

  const firestore = await import('firebase/firestore')
  database ??= import('firebase/app').then(({ getApps, getApp, initializeApp }) => {
    if (emulator) {
      const projectId = 'demo-time2gather'
      const name = 'time2gather-emulator'
      const app = getApps().find(app => app.name === name) ?? initializeApp({ projectId }, name)
      const db = firestore.getFirestore(app)
      const [host, port] = emulator.split(':')
      firestore.connectFirestoreEmulator(db, host, Number(port))
      return db
    }
    const app = getApps().some(app => app.name === '[DEFAULT]') ? getApp() : initializeApp(firebaseConfig)
    return firestore.getFirestore(app)
  }).catch((error) => {
    database = undefined
    throw error
  })

  return firestore.onSnapshot(firestore.doc(await database, 'meetingSignals', code), { includeMetadataChanges: true }, (snapshot) => {
    const value = snapshot.data()?.meetingVersion ?? 0
    update(!snapshot.metadata.fromCache && Number.isSafeInteger(value) && value >= 0 ? value : null)
  }, fail)
}

export function watchMeetingVersion (
  code: string,
  displayedVersion: () => number | null | undefined,
  refresh: () => Promise<void>,
): Stop {
  let active = true
  let healthy = false
  let generation = 0
  let connected = false
  let unsubscribe: Stop | undefined
  let fallback: ReturnType<typeof setTimeout> | undefined

  let observedVersion: number | undefined
  let refreshing = false
  let retry: ReturnType<typeof setTimeout> | undefined

  const needsFallback = () => !healthy || displayedVersion() == null
  const reconcile = async () => {
    if (refreshing || retry || !active || document.hidden || observedVersion === displayedVersion()) return
    refreshing = true
    const expected = observedVersion
    try {
      await refresh()
    } catch {
      if (active && !document.hidden && displayedVersion() != null) {
        retry = setTimeout(() => {
          retry = undefined
          void reconcile()
        }, 3000)
      }
    } finally {
      refreshing = false
      if (observedVersion !== expected && !retry) void reconcile()
    }
  }
  const check = (version: number | null | undefined) => {
    if (version == null && displayedVersion() != null) return
    // If the backend has no version support, preserve slow reconciliation.
    observedVersion = version ?? -1
    void reconcile()
  }
  const scheduleFallback = () => {
    if (fallback || !active || document.hidden || !needsFallback()) return
    fallback = setTimeout(async () => {
      fallback = undefined
      if (!active || document.hidden || !needsFallback()) return
      try {
        const version = await getMeetingVersion(code)
        if (active && !document.hidden && needsFallback()) check(version)
      } catch {
        // Keep the displayed data and retry the version check.
      } finally {
        start()
        scheduleFallback()
      }
    }, FALLBACK_INTERVAL_MS)
  }
  const start = () => {
    if (!active || document.hidden || connected) return
    connected = true
    const current = ++generation
    const fail = () => {
      if (generation !== current) return
      generation++
      unsubscribe?.()
      unsubscribe = undefined
      connected = false
      healthy = false
      scheduleFallback()
    }
    void connect(code, (version) => {
      if (!active || document.hidden || current !== generation) return
      healthy = version !== null
      if (healthy) check(version)
      scheduleFallback()
    }, fail).then((stop) => {
      if (!active || current !== generation || !connected) stop()
      else unsubscribe = stop
    }).catch(fail)
  }
  const onVisibility = () => {
    if (document.hidden) {
      generation++
      unsubscribe?.()
      unsubscribe = undefined
      connected = false
      healthy = false
      clearTimeout(fallback)
      clearTimeout(retry)
      fallback = retry = undefined
      return
    }
    start()
    scheduleFallback()
  }
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('online', onVisibility)
  onVisibility()

  return () => {
    active = false
    generation++
    unsubscribe?.()
    clearTimeout(fallback)
    clearTimeout(retry)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('online', onVisibility)
  }
}
