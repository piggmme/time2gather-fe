import {
  useEffect, useId, useRef, useState, type FormEvent,
} from 'react'
import { requestICloud, type ICloudResult } from '../../services/icloudCalendar'
import { Dialog } from 'radix-ui'
import { localeMeta } from '../../i18n/config'
import { useTranslation } from '../../hooks/useTranslation'
import Button from '../Button/Button'
import styles from './PersonalCalendar.module.scss'

type Calendar = { id: string, name: string }
type Credentials = { email: string, password: string }
type ErrorKind = 'credentials' | 'rate' | 'session' | 'unavailable'

export default function ICloudCalendar ({
  start, end, timezone, onImport, onCancel, onClear, imported, saved, canRemember, onReturnFocus,
}: {
  start: number
  end: number
  timezone: string
  onImport: (result: ICloudResult) => void
  onCancel: () => void
  onClear: () => void
  imported: boolean
  saved: boolean
  canRemember: boolean
  onReturnFocus: () => void
}) {
  const { t, locale } = useTranslation()
  const id = useId()
  const emailControl = useRef<HTMLInputElement>(null)
  const passwordControl = useRef<HTMLInputElement>(null)
  const pickerHeading = useRef<HTMLHeadingElement>(null)
  const activeRequest = useRef<AbortController>(null)
  const credentials = useRef<Credentials>(null)
  const [email, setEmail] = useState('')
  const [calendars, setCalendars] = useState<Calendar[] | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [pending, setPending] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<ErrorKind>()
  const [replace, setReplace] = useState(false)
  const [remember, setRemember] = useState(false)
  const connected = imported || saved
  const showingForm = (!connected || replace) && !calendars

  useEffect(() => () => {
    activeRequest.current?.abort()
    credentials.current = null
  }, [])

  useEffect(() => {
    if (calendars) pickerHeading.current?.focus()
  }, [calendars])

  useEffect(() => {
    if (showingForm && error === 'credentials') passwordControl.current?.focus()
  }, [showingForm, error])

  const run = async (action: (signal: AbortSignal) => Promise<void>) => {
    if (activeRequest.current) return
    const controller = new AbortController()
    activeRequest.current = controller
    setPending(true)
    setError(undefined)
    try {
      await action(controller.signal)
    } catch (failure) {
      if (controller.signal.aborted) return
      const kind = failure instanceof Error ? failure.message : 'unavailable'
      setError(kind === 'credentials' || kind === 'rate' || kind === 'session' ? kind : 'unavailable')
      if (kind === 'credentials') {
        credentials.current = null
        setCalendars(null)
        setShowPassword(false)
      }
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  const connect = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const account = {
      email: emailControl.current?.value.trim() ?? '',
      password: passwordControl.current?.value.trim() ?? '',
    }
    setEmail(account.email)
    if (!/^[a-z]{4}(?:-[a-z]{4}){3}$/i.test(account.password)) {
      setError('credentials')
      passwordControl.current?.focus()
      return
    }
    if (passwordControl.current) passwordControl.current.value = ''
    return run(async (signal) => {
      const { calendars } = await requestICloud<{ calendars: Calendar[] }>({ action: 'list', ...account }, signal)
      if (signal.aborted) return
      credentials.current = calendars.length ? account : null
      setCalendars(calendars)
      setPicked(calendars.slice(0, 8).map(calendar => calendar.id))
      setShowPassword(false)
    })
  }

  const importCalendars = () => {
    const account = credentials.current
    if (!account || !picked.length) return
    return run(async (signal) => {
      const result = await requestICloud<ICloudResult>({
        action: 'import', ...account, calendarIds: picked, start, end, timezone,
        remember: canRemember ? remember : undefined,
      }, signal)
      if (signal.aborted) return
      if (result.incomplete && result.events.length === 0) throw new Error('unavailable')
      credentials.current = null
      setCalendars(null)
      setPicked([])
      setReplace(false)
      onImport(result)
    })
  }

  const disconnect = () => run(async (signal) => {
    if (saved) await requestICloud({ action: 'disconnect' }, signal)
    if (!signal.aborted) onClear()
  })

  const backToAccount = () => {
    credentials.current = null
    setCalendars(null)
    setPicked([])
    setError(undefined)
  }

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onCancel() }}>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.icloudOverlay} />
        <Dialog.Content
          className={styles.icloud}
          dir={localeMeta[locale].dir}
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            onReturnFocus()
          }}
        >
          <div className={styles.icloudHeading}>
            <Dialog.Title>iCloud Calendar</Dialog.Title>
            <Dialog.Close asChild><Button type='button' buttonType='ghost'>{t('common.close')}</Button></Dialog.Close>
          </div>
          {showingForm && (
            <form className={styles.icloudForm} data-icloud-login onSubmit={connect} aria-busy={pending}>
              <p>{t('icloud.explain')}</p>
              <a href='https://account.apple.com/' target='_blank' rel='noreferrer'>{t('icloud.createPassword')} ↗</a>
              <label htmlFor={`${id}-email`}>
                {t('icloud.email')}
                <input id={`${id}-email`} ref={emailControl} type='email' dir='ltr' autoComplete='email' defaultValue={email} maxLength={254} required disabled={pending} />
              </label>
              <label htmlFor={`${id}-password`}>{t('icloud.password')}</label>
              <div className={styles.passwordField}>
                <input id={`${id}-password`} ref={passwordControl} type={showPassword ? 'text' : 'password'} dir='ltr' placeholder='xxxx-xxxx-xxxx-xxxx' autoComplete='off' autoCapitalize='none' spellCheck={false} maxLength={25} required disabled={pending} />
                <button type='button' aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{t('icloud.showPassword')}</button>
              </div>
              {canRemember && (
                <label className={`${styles.option} ${styles.remember}`}>
                  <input type='checkbox' checked={remember} disabled={pending} aria-describedby={`${id}-privacy`} onChange={event => setRemember(event.currentTarget.checked)} />
                  {t('icloud.remember')}
                </label>
              )}
              <p className={styles.privacy} id={`${id}-privacy`}>{t(remember ? 'icloud.rememberHelp' : 'icloud.private')}</p>
              {error && <p role='alert'>{t(`icloud.errors.${error}`)}</p>}
              <Button type='submit' buttonType='primary' disabled={pending}>{t(pending ? 'common.loading' : 'icloud.connect')}</Button>
            </form>
          )}
          {calendars && (
            <div data-icloud-picker aria-busy={pending}>
              <h4 ref={pickerHeading} tabIndex={-1}>{t('icloud.choose')}</h4>
              {calendars.length
                ? (
                    <div className={styles.calendars}>
                      {calendars.map(calendar => (
                        <label key={calendar.id} className={styles.option}>
                          <input type='checkbox' checked={picked.includes(calendar.id)} disabled={pending || (picked.length >= 8 && !picked.includes(calendar.id))} onChange={() => setPicked(prev => prev.includes(calendar.id) ? prev.filter(id => id !== calendar.id) : [...prev, calendar.id])} />
                          <bdi>{calendar.name || t('icloud.unnamed')}</bdi>
                        </label>
                      ))}
                    </div>
                  )
                : <p>{t('personalCalendar.empty')}</p>}
              {error && <p role='alert'>{t(`icloud.errors.${error}`)}</p>}
              <div className={styles.heading}>
                <Button type='button' buttonType='primary' disabled={!picked.length || pending} onClick={importCalendars}>{t(pending ? 'common.loading' : 'personalCalendar.apply')}</Button>
                <Button type='button' buttonType='ghost' disabled={pending} onClick={backToAccount}>{t('icloud.reconnect')}</Button>
              </div>
            </div>
          )}
          {connected && !replace && !calendars && (
            <>
              {error && <p role='alert'>{t(`icloud.errors.${error}`)}</p>}
              <div className={styles.heading} aria-busy={pending}>
                <Button type='button' disabled={pending} onClick={() => setReplace(true)}>{t('icloud.reconnect')}</Button>
                <Button type='button' buttonType='ghost' disabled={pending} onClick={disconnect}>{t('personalCalendar.disconnect')}</Button>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
