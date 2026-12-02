import { useEffect, useId, useMemo, useState } from 'react'
import { useTranslation } from '../../hooks/useTranslation'
import { inspectWallTime } from '../../utils/timezone'
import {
  getGoogleCalendarEvents, listGoogleCalendars, loadCalendarOAuth, requestCalendarAccess,
  type PersonalEvent, type CalendarEventSlots, type CalendarAccess, type GoogleCalendar,
} from '../../services/googleCalendar'
import { LuCalendarPlus } from 'react-icons/lu'
import { ChevronDownIcon } from '@radix-ui/react-icons'
import Button from '../Button/Button'
import styles from './PersonalCalendar.module.scss'

type DateSlots = Record<string, string[]>

export function usePersonalCalendar (clientId: string | undefined, availableDates: DateSlots, zone: string, intervalMinutes: number) {
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [authorizing, setAuthorizing] = useState(false)
  const [access, setAccess] = useState<CalendarAccess>()
  const [calendars, setCalendars] = useState<GoogleCalendar[]>()
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [importedIds, setImportedIds] = useState<string[]>([])
  const [error, setError] = useState(false)
  const [response, setResponse] = useState<{ start: number, end: number, events: PersonalEvent[], incomplete: boolean }>()
  const slots = useMemo(() => {
    if (!clientId) return []
    return Object.entries(availableDates).flatMap(([date, times]) => times.flatMap((time) => {
      const { instant } = inspectWallTime(date, time, zone)
      return instant === undefined ? [] : [{ date, time, start: instant, end: instant + intervalMinutes * 60000 }]
    }))
  }, [availableDates, zone, intervalMinutes, clientId])
  const enabled = Boolean(clientId && slots.length)
  const start = slots.reduce((min, slot) => Math.min(min, slot.start), Infinity)
  const end = slots.reduce((max, slot) => Math.max(max, slot.end), -Infinity)

  const result = response?.start === start && response.end === end ? response : undefined

  const prepare = () => {
    setLoadFailed(false)
    void loadCalendarOAuth().then(() => setReady(true), () => setLoadFailed(true))
  }

  const clear = () => {
    setAccess(undefined)
    setCalendars(undefined)
    setSelectedIds([])
    setImportedIds([])
    setResponse(undefined)
    setError(false)
  }

  const connect = async () => {
    if (!clientId || authorizing) return
    if (!ready) return prepare()
    setError(false)
    setAuthorizing(true)
    try {
      setAccess(await requestCalendarAccess(clientId))
    } catch {
      setError(true)
    } finally {
      setAuthorizing(false)
    }
  }

  useEffect(() => {
    if (enabled) prepare()
  }, [enabled])

  useEffect(() => {
    if (!access) return
    const controller = new AbortController()
    const expiry = window.setTimeout(() => {
      clear()
      setError(true)
    }, Math.max(0, access.expiresAt - Date.now()))
    void listGoogleCalendars(access.token, controller.signal).then((list) => {
      if (controller.signal.aborted) return
      setCalendars(list)
      const initial = list.find(calendar => calendar.primary) ?? list[0]
      setSelectedIds(initial ? [initial.id] : [])
    }, () => {
      if (controller.signal.aborted) return
      clear()
      setError(true)
    })
    return () => {
      controller.abort()
      window.clearTimeout(expiry)
    }
  }, [access])

  useEffect(() => {
    if (!access || !importedIds.length || !Number.isFinite(start) || !Number.isFinite(end)) return
    const controller = new AbortController()
    void getGoogleCalendarEvents(access.token, importedIds, start, end, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResponse({ start, end, ...data })
    }, () => {
      if (!controller.signal.aborted) setResponse({ start, end, events: [], incomplete: true })
    })
    return () => controller.abort()
  }, [access, importedIds, start, end])

  const eventSlots = useMemo(() => {
    if (!result?.events.length) return undefined
    const dates: CalendarEventSlots = {}
    for (const slot of slots) {
      const events = result.events.filter(event => event.start < slot.end && slot.start < event.end)
      if (events.length) (dates[slot.date] ??= {})[slot.time] = events
    }
    return Object.keys(dates).length ? dates : undefined
  }, [result, slots])

  const toggle = (id: string) => {
    setSelectedIds(ids => ids.includes(id) ? ids.filter(selected => selected !== id) : [...ids, id])
  }

  const importEvents = () => {
    setResponse(undefined)
    setImportedIds([...selectedIds])
  }

  return {
    enabled, open, setOpen, ready, loadFailed, authorizing, connected: Boolean(access), calendars, selectedIds, importedIds, error,
    result, eventSlots, connect, clear, toggle, importEvents,
  }
}

export default function PersonalCalendar ({ calendar }: { calendar: ReturnType<typeof usePersonalCalendar> }) {
  const { t } = useTranslation()
  const { open, setOpen } = calendar
  const panelId = useId()
  if (!calendar.enabled) return null
  const pending = (!calendar.ready && !calendar.loadFailed) || calendar.authorizing || Boolean(calendar.connected
    && (!calendar.calendars || (calendar.importedIds.length && !calendar.result)))
  return (
    <section className={styles.calendar} data-personal-calendar aria-label={t('personalCalendar.import')}>
      <div className={styles.heading}>
        <button type='button' className={calendar.result ? `${styles.importTrigger} ${styles.imported}` : styles.importTrigger} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
          <LuCalendarPlus aria-hidden='true' />
          <span>{t(calendar.result ? 'personalCalendar.manage' : 'personalCalendar.import')}</span>
          <ChevronDownIcon className={styles.chevron} aria-hidden='true' />
        </button>
      </div>
      <div id={panelId} hidden={!open} className={styles.panel}>
        {!calendar.connected
          ? (
              <Button type='button' disabled={(!calendar.ready && !calendar.loadFailed) || calendar.authorizing} onClick={calendar.connect}>
                {t('personalCalendar.connect')}
              </Button>
            )
          : (
              <>
                <strong>Google Calendar</strong>
                {calendar.calendars?.length
                  ? (
                      <div className={styles.calendars}>
                        {calendar.calendars.map(item => (
                          <label key={item.id} className={styles.option}>
                            <input type='checkbox' checked={calendar.selectedIds.includes(item.id)} onChange={() => calendar.toggle(item.id)} />
                            <bdi>{item.summaryOverride || item.summary || item.id}</bdi>
                          </label>
                        ))}
                      </div>
                    )
                  : calendar.calendars && <p>{t('personalCalendar.empty')}</p>}
                <div className={styles.heading}>
                  <Button type='button' buttonType='primary' disabled={!calendar.selectedIds.length || pending} onClick={calendar.importEvents}>
                    {t('personalCalendar.apply')}
                  </Button>
                  <Button type='button' buttonType='ghost' onClick={calendar.clear}>{t('personalCalendar.disconnect')}</Button>
                </div>
              </>
            )}
        <div role='status'>
          {pending && <p>{t('common.loading')}</p>}
          {(calendar.error || calendar.loadFailed || calendar.result?.incomplete) && <p>{t('personalCalendar.error')}</p>}
          {calendar.result && !calendar.eventSlots && !calendar.result.incomplete && <p>{t('personalCalendar.noConflicts')}</p>}
        </div>
      </div>
    </section>
  )
}
