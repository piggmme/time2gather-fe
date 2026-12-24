import {
  useEffect, useMemo, useRef, useState,
} from 'react'
import { useStore } from '@nanostores/react'
import { $me } from '../../stores/me'
import { requestICloud, type ICloudResult, type ICloudResume } from '../../services/icloudCalendar'
import calendarPrivacy from '../../i18n/calendarPrivacy.json'
import { useTranslation } from '../../hooks/useTranslation'
import { inspectWallTime } from '../../utils/timezone'
import {
  CalendarAccessExpired, getGoogleCalendarEvents, listGoogleCalendars, loadCalendarOAuth, requestCalendarAccess,
  type PersonalEvent, type CalendarEventSlots, type CalendarAccess, type GoogleCalendar,
} from '../../services/googleCalendar'
import { LuCalendarPlus } from 'react-icons/lu'
import { Dialog } from 'radix-ui'
import { localeMeta } from '../../i18n/config'
import { CheckIcon, ChevronDownIcon } from '@radix-ui/react-icons'
import Button from '../Button/Button'
import ICloudCalendar from './ICloudCalendar'
import styles from './PersonalCalendar.module.scss'

type DateSlots = Record<string, string[]>

function dayStart (date: string, zone: string) {
  // A daylight-saving transition can skip midnight.
  for (let minute = 0; minute < 1440; minute++) {
    const time = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
    const { instant, status } = inspectWallTime(date, time, zone)
    if (instant !== undefined || status === 'invalid') return instant
  }
}

function nextDate (date: string) {
  const day = new Date(`${date}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() + 1)
  return day.toISOString().slice(0, 10)
}

export function usePersonalCalendar (clientId: string | undefined, availableDates: DateSlots, zone: string, intervalMinutes: number, icloudEnabled = false, icloudKeepAvailable = false, dateOnly = false) {
  const [open, setOpen] = useState(false)
  const [provider, setProvider] = useState<'google' | 'icloud' | undefined>()
  const userId = useStore($me)?.userId
  const [icloud, setICloud] = useState<{ userId: number, saved: boolean, result?: ICloudResult & { start: number, end: number } }>()
  const resumeRequest = useRef<AbortController>(null)
  const sessionICloud = icloud?.userId === userId ? icloud : undefined
  const selected = provider ?? (sessionICloud?.result || sessionICloud?.saved || !clientId ? 'icloud' : 'google')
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
    if (!clientId && !icloudEnabled) return []
    return Object.entries(availableDates).flatMap(([date, times]) => {
      if (dateOnly) {
        const start = dayStart(date, zone)
        if (start === undefined) return []
        const tomorrow = nextDate(date)
        const end = dayStart(tomorrow, zone) ?? dayStart(nextDate(tomorrow), zone)
        return end === undefined ? [] : [{ date, time: 'ALL_DAY', start, end }]
      }
      return times.flatMap((time) => {
        const { instant } = inspectWallTime(date, time, zone)
        return instant === undefined ? [] : [{ date, time, start: instant, end: instant + intervalMinutes * 60000 }]
      })
    })
  }, [availableDates, zone, intervalMinutes, clientId, icloudEnabled, dateOnly])
  const enabled = Boolean((clientId || icloudEnabled) && slots.length)
  const start = slots.reduce((min, slot) => Math.min(min, slot.start), Infinity)
  const end = slots.reduce((max, slot) => Math.max(max, slot.end), -Infinity)

  const lastResult = sessionICloud?.result ?? response
  const result = lastResult?.start === start && lastResult.end === end ? lastResult : undefined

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
    if (!icloudKeepAvailable || userId === undefined || !Number.isFinite(start) || !Number.isFinite(end)) return
    const controller = new AbortController()
    resumeRequest.current = controller
    void requestICloud<ICloudResume>({ action: 'resume', start, end, timezone: zone }, controller.signal).then((restored) => {
      if (!controller.signal.aborted) {
        setICloud(restored.saved ? { userId, saved: true, result: { ...restored, start, end } } : undefined)
      }
    }, () => {})
    return () => controller.abort()
  }, [icloudKeepAvailable, userId, start, end, zone])

  useEffect(() => {
    if (open && enabled && clientId && selected === 'google') prepare()
  }, [open, enabled, clientId, selected])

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
    }, (error) => {
      if (controller.signal.aborted) return
      if (error instanceof CalendarAccessExpired) {
        clear()
        setError(true)
        return
      }
      setResponse({ start, end, events: [], incomplete: true })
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
    resumeRequest.current?.abort()
    setICloud(current => current && { ...current, result: undefined })
    setResponse(undefined)
    setImportedIds([...selectedIds])
  }

  const clearICloud = () => {
    resumeRequest.current?.abort()
    setICloud(undefined)
  }

  const importICloud = (imported: ICloudResult) => {
    if (userId === undefined) return
    resumeRequest.current?.abort()
    clear()
    setICloud({ userId, saved: imported.saved === true, result: { ...imported, start, end } })
    setOpen(false)
  }

  return {
    icloudEnabled, googleEnabled: Boolean(clientId), provider: selected, setProvider, icloudImported: Boolean(sessionICloud?.result), icloudSaved: Boolean(sessionICloud?.saved),
    icloudKeepAvailable, importICloud, clearICloud, start, end, zone,
    enabled, open, setOpen, ready, loadFailed, authorizing, connected: Boolean(access), calendars, selectedIds, importedIds, error,
    result, eventSlots, connect, clear, toggle, importEvents,
  }
}

export default function PersonalCalendar ({ calendar }: { calendar: ReturnType<typeof usePersonalCalendar> }) {
  const { t, locale } = useTranslation()
  const privacy = calendarPrivacy[locale]
  const { open, setOpen } = calendar
  const selected = calendar.provider
  const applying = useRef(false)
  useEffect(() => {
    if (!open || selected !== 'google' || !calendar.connected) applying.current = false
    if (applying.current && calendar.result) {
      applying.current = false
      if (!calendar.result.incomplete) setOpen(false)
    }
  }, [open, selected, calendar.connected, calendar.result, setOpen])

  if (!calendar.enabled) return null
  const visibleResult = calendar.icloudImported === (selected === 'icloud') ? calendar.result : undefined
  const pending = (!calendar.ready && !calendar.loadFailed) || calendar.authorizing || Boolean(calendar.connected
    && (!calendar.calendars || (calendar.importedIds.length && !calendar.result)))
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <section className={styles.calendar} data-personal-calendar aria-label={t('personalCalendar.import')}>
        <div className={styles.heading}>
          <Dialog.Trigger asChild>
            <button type='button' className={calendar.result ? `${styles.importTrigger} ${styles.imported}` : styles.importTrigger}>
              <LuCalendarPlus aria-hidden='true' />
              <span>{t(calendar.result || calendar.icloudSaved ? 'personalCalendar.manage' : 'personalCalendar.import')}</span>
              <ChevronDownIcon className={styles.chevron} aria-hidden='true' />
            </button>
          </Dialog.Trigger>
        </div>
      </section>
      {!open && calendar.result && !calendar.result.incomplete && !calendar.eventSlots && (
        <p className={styles.noConflicts} role='status'>
          <CheckIcon aria-hidden='true' />
          {t('personalCalendar.noConflicts')}
        </p>
      )}
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.dialog} dir={localeMeta[locale].dir} aria-describedby={undefined}>
          <div className={styles.title}>
            <Dialog.Title>{t('personalCalendar.import')}</Dialog.Title>
            <Dialog.Close asChild><Button type='button' buttonType='ghost'>{t('common.close')}</Button></Dialog.Close>
          </div>
          {calendar.icloudEnabled && calendar.googleEnabled && (
            <div className={styles.providers}>
              {(['google', 'icloud'] as const).map((provider) => {
                const name = provider === 'google' ? 'Google' : 'iCloud'
                return (
                  <button key={provider} type='button' aria-label={`${name} Calendar`} aria-pressed={selected === provider} onClick={() => calendar.setProvider(provider)}>
                    {selected === provider && <CheckIcon aria-hidden='true' />}
                    {name}
                  </button>
                )
              })}
            </div>
          )}
          {selected === 'icloud'
            ? <ICloudCalendar start={calendar.start} end={calendar.end} timezone={calendar.zone} onImport={calendar.importICloud} onClear={calendar.clearICloud} imported={calendar.icloudImported} saved={calendar.icloudSaved} canRemember={calendar.icloudKeepAvailable} />
            : !calendar.connected
                ? (
                    <div className={styles.google}>
                      <p>{'importNotice' in privacy ? privacy.importNotice : privacy.notice}</p>
                      <a href={`/${locale}/privacy/#google-calendar`} target='_blank' rel='noreferrer'>{privacy.label} <span aria-hidden='true'>↗</span></a>
                      <Button type='button' buttonType='primary' disabled={pending} onClick={calendar.connect}>{t('personalCalendar.connect')}</Button>
                    </div>
                  )
                : (
                    <>
                      <h4>{t('icloud.choose')}</h4>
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
                      <div className={styles.actions}>
                        <Button type='button' buttonType='ghost' onClick={calendar.clear}>{t('personalCalendar.disconnect')}</Button>
                        <Button
                          type='button'
                          buttonType='primary'
                          disabled={!calendar.selectedIds.length || pending}
                          onClick={() => {
                            applying.current = true
                            calendar.importEvents()
                          }}
                        >
                          {t('personalCalendar.apply')}
                        </Button>
                      </div>
                    </>
                  )}
          <div role='status'>
            {selected === 'google' && pending && <p>{t('common.loading')}</p>}
            {((selected === 'google' && (calendar.error || calendar.loadFailed)) || visibleResult?.incomplete) && <p>{t('personalCalendar.error')}</p>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
