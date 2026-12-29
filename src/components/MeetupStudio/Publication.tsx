import { $meetupSignedIn } from '../../stores/meetupSession'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from '../../hooks/useTranslation'
import { loadGoogle } from '../Admin/googleIdentity'
import Button from '../Button/Button'
import Input from '../Input/Input'
import EventSite from './EventSite'
import { fromDraft } from './PageDesign'
import {
  eventId, failure, request, stateKey, type Publication, type Registration,
} from './events'
import styles from './Workspace.module.scss'

export default function PublishedEvent () {
  const { t, locale } = useTranslation()
  const login = useRef<HTMLDivElement>(null)
  const [data, setData] = useState<Publication>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [token, setToken] = useState('')
  const [mine, setMine] = useState<Registration>()
  const path = '/' + eventId('event')
  async function update (operation: string, credential: string, body?: object) {
    setBusy(true)
    setError('')
    try {
      const result = await request<Registration>(path + '/' + operation, credential, body)
      setToken(credential)
      setMine(result)
    } catch (e) {
      setError(failure(e))
      if (failure(e) === 'studio.signAgain') {
        setToken('')
        setMine(undefined)
      }
    } finally { setBusy(false) }
  }
  useEffect(() => {
    let active = true
    async function load () {
      if (!eventId('event')) throw new Error()
      const event = await request<Publication>(path)
      if (!active) return
      setData(event)
      document.title = event.page.title
      const response = await fetch((import.meta.env.PUBLIC_API_URL || '/api') + '/v1/meetup-studio', { credentials: 'omit' })
      const { clientId } = await response.json()
      if (!clientId) throw new Error()
      const google = await loadGoogle()
      if (!active || !login.current) return
      google.initialize({
        client_id: clientId, auto_select: false, callback: ({ credential }) => {
          if (active) void update('mine', credential)
        },
      })
      google.renderButton(login.current, { theme: 'outline', size: 'large', text: 'signin_with' })
    }
    load().catch((e) => {
      if (active) setError(failure(e))
    })
    return () => {
      active = false
    }
  }, [path])
  const page = data?.page
  useEffect(() => {
    $meetupSignedIn.set(!!token)
    return () => $meetupSignedIn.set(false)
  }, [token])
  useEffect(() => {
    if (!page?.endsAt) return
    let timer: number
    const check = () => {
      clearTimeout(timer)
      const remaining = page.endsAt - Date.now()
      if (remaining > 0) timer = window.setTimeout(check, Math.min(remaining, 2147483647))
      else {
        setData(undefined)
        setMine(undefined)
        setError('studio.closed')
        document.title = t('studio.closed')
      }
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [page?.endsAt])
  return (
    <>
      {page && <EventSite {...page} accent={page.accent || '#1d65d8'} preview={null} design={fromDraft(page.design)} signup='#registration' />}
      <section id='registration' className={styles.panel + ' ' + styles.register}>
        {page && data && (
          <>
            <h2>{t('studio.register')}</h2>
            <p>{t('studio.capacity')} {page.capacity} · {page.closed ? t('studio.closed') : data.seats >= page.capacity ? t('studio.waiting') : page.automatic ? t('studio.automatic') : t('studio.review')}</p>
            {page.paid && <p>{t('studio.privatePay')}</p>}
          </>
        )}
        <div hidden={!!token} ref={login} />
        {token && <Button data-log-out='' buttonType='secondary' onClick={() => location.reload()}>{t('admin.login.logout')}</Button>}
        {error && <p role='alert'>{t(error)}</p>}
        {((!data && !error) || busy) && <p>{t('common.loading')}</p>}
        {mine && mine.state !== 'none' && (
          <div className={styles.line}>
            <strong data-status={mine.state}>{t(stateKey[mine.state])}</strong>
            <Button data-check='' disabled={busy} onClick={() => update('mine', token)}>{t('studio.refresh')}</Button>
            {mine.state === 'payment' && mine.paymentUrl?.startsWith('https://') && <a data-checkout='' href={mine.paymentUrl} target='_blank' rel='noreferrer'>{t('studio.pay')} · <bdi>{new URL(mine.paymentUrl).host}</bdi> ↗</a>}
            {!['cancelled', 'rejected'].includes(mine.state) && <Button data-withdraw='' disabled={busy} onClick={() => update('cancel', token, {})}>{t('studio.withdraw')}</Button>}
          </div>
        )}
        {page && data && !page.closed && mine && ['none', 'cancelled'].includes(mine.state) && (
          <form onSubmit={(e) => {
            e.preventDefault()
            const form = new FormData(e.currentTarget)
            void update('apply', token, {
              version: data.version, consent: form.has('consent'), shareConsent: form.has('shareConsent'), name: form.get('participant'), answers: form.getAll('answer'),
            })
          }}
          >
            <label>{t('studio.name')}<Input name='participant' maxLength={80} required /></label>
            {page.questions.map((q, i) => <label key={i}>{q}<textarea name='answer' maxLength={1000} required /></label>)}
            <div className={styles.privacy}>
              <strong>{t('studio.organizer')} · <bdi>{page.organizer}</bdi></strong>
              <p>{t('studio.consent')}</p>
              <p>{t('studio.deadline')} <bdi>{new Date(page.endsAt).toLocaleString(locale, { timeZone: page.zone })} ({page.zone})</bdi></p>
              <small>{t('studio.refuse')}</small>
              <label><input type='checkbox' name='consent' required />{t('studio.collect')}</label>
              <label><input type='checkbox' name='shareConsent' required />{t('studio.provide')}</label>
            </div>
            <Button data-submit='' disabled={busy} type='submit' buttonType='primary'>{t('studio.register')}</Button>
          </form>
        )}
      </section>
    </>
  )
}
