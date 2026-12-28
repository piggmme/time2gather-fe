import { useEffect, useRef, useState } from 'react'
import { useTranslation } from '../../hooks/useTranslation'
import Button from '../Button/Button'
import Input from '../Input/Input'
import {
  eventId, failure, request, localInput, stateKey, type DraftPage, type Revision, type State, type Settings,
} from './events'
import styles from './Workspace.module.scss'

type Item = { id: string, title: string }
export type Account = { email: string, hosted: Item[], joined: (Item & { state: State })[] }
type Person = {
  id: string
  name: string
  email: string
  questions: string[]
  answers: string[]
  state: State
}
type List = { seats: number, capacity: number, people: Person[] }

function People ({ path, token, expire }: { path: string, token: string, expire: () => void }) {
  const { t } = useTranslation()
  const [list, setList] = useState<List>()
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  async function refresh (person?: Person, action?: string) {
    setWorking(true)
    setError('')
    try {
      if (person) await request(path + '/decision', token, { id: person.id, previous: person.state, state: action })
      setList(await request<List>(path + '/people', token))
    } catch (e) {
      if (failure(e) === 'studio.signAgain') expire()
      setError(failure(e))
    } finally {
      setWorking(false)
    }
  }
  useEffect(() => {
    void refresh()
  }, [path, token])
  return (
    <>
      <div className={styles.line}>
        <strong>{t('studio.applicants')} {list?.people.length} · {t('studio.capacity')} {list && `${list.seats}/${list.capacity}`}</strong>
        <Button data-refresh='' disabled={working} onClick={() => refresh()}>{t('studio.refresh')}</Button>
      </div>
      {error && <p role='alert'>{t(error)}</p>}
      {list?.people.map((person) => {
        const review = person.state === 'pending' || person.state === 'waiting'
        const action = (key: string, label: string) => <Button data-decision={key} disabled={working} onClick={() => refresh(person, key)}>{label}</Button>
        return (
          <div key={person.id} data-person={person.state}>
            <div className={styles.line}><strong>{person.name}</strong><bdi>{person.email}</bdi>{t(stateKey[person.state])}</div>
            {person.questions.map((q, i) => <div key={i}><small>{q}</small><p>{person.answers[i]}</p></div>)}
            <div className={styles.line}>
              {review && action('approved', t('studio.accept'))}
              {person.state === 'pending' && action('waiting', t('studio.waiting'))}
              {person.state === 'payment' && action('paid', t('studio.confirmPaid'))}
              {(review || person.state === 'payment' || person.state === 'approved') && action('rejected', t('studio.decline'))}
            </div>
          </div>
        )
      })}
    </>
  )
}

type Props = {
  session: { token: string, account: Account }
  expire: () => void
  consumeGeneration: boolean
  content: Omit<DraftPage, keyof Settings>
  restore: (page: DraftPage) => void
  blocked: boolean
  invalid: boolean
  share: string
  setShare: (value: string) => void
}
export default function Workspace ({
  session, expire, consumeGeneration, content, restore, blocked, invalid, share, setShare,
}: Props) {
  const { t } = useTranslation()
  const { token } = session
  const [existing] = useState(() => eventId('edit'))
  const [id] = useState(() => existing || crypto.randomUUID())
  const path = '/' + id
  const [account, setAccount] = useState<Account>()
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const [settings, setSettings] = useState<Settings>({
    capacity: 30, questions: [], automatic: false, closed: false, endsAt: 0, zone,
  })
  const [version, setVersion] = useState<Revision>({ live: 0, version: 0 })
  const [saved, setSaved] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const lock = useRef(false)
  const page = { ...content, ...settings }
  const snapshot = JSON.stringify(page)
  const dirty = saved !== snapshot && (!!page.title.trim() || !!saved)
  const link = location.origin + '/meetup?event=' + id
  useEffect(() => {
    if (ready) {
      setError('')
      return
    }
    let active = true
    async function load () {
      setAccount(session.account)
      if (existing) {
        const data = await request<Revision & { page: DraftPage }>(path + '/edit', token)
        if (!active) return
        const {
          capacity, automatic, closed, questions, endsAt, zone, ...values
        } = data.page
        setSettings({
          capacity, questions, automatic, closed, endsAt, zone,
        })
        setVersion({ live: data.live, version: data.version })
        if (data.live) setShare(link)
        setSaved(JSON.stringify({
          ...values, capacity, questions, automatic, closed, endsAt, zone,
        }))
        restore(data.page)
      }
      setReady(true)
    }
    load().catch((e) => {
      if (!active) return
      if (failure(e) === 'studio.signAgain') expire()
      setError(failure(e))
    })
    return () => {
      active = false
    }
  }, [session])

  async function save (publish: boolean) {
    if (lock.current || !ready || blocked) return
    lock.current = true
    setSaving(true)
    setError('')
    try {
      const result = await request<Revision>(path + '/save', token, { consumeGeneration, page: { ...page, paymentUrl: page.paymentUrl.trim() }, publish, version: version.version })
      setVersion(result)
      setAccount(old => old && { ...old, hosted: [{ id, title: page.title }, ...old.hosted.filter(item => item.id !== id)] })
      setSaved(snapshot)
      const url = new URL(location.href)
      url.searchParams.set('edit', id)
      history.replaceState(history.state, '', url)
      if (publish) setShare(link)
    } catch (e) {
      if (failure(e) === 'studio.signAgain') expire()
      setError(failure(e))
    } finally {
      setSaving(false)
      lock.current = false
    }
  }
  useEffect(() => {
    if (!ready || !dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    const timer = !saving && !blocked && !error ? window.setTimeout(() => save(false), 950) : undefined
    return () => {
      clearTimeout(timer)
      window.removeEventListener('beforeunload', warn)
    }
  }, [snapshot, ready, dirty, saving, blocked, error, version.version])
  const disabled = !ready || saving || blocked
  return (
    <section className={styles.panel}>
      {account && (
        <details>
          <summary>{t('studio.myEvents')} · <bdi>{account.email}</bdi></summary>
          <div className={styles.line}>
            <a href='/meetup-studio'>＋ {t('studio.newEvent')}</a>
            {account.hosted.map(item => <a key={item.id} href={'?edit=' + item.id}>{item.title || t('studio.eventName')}</a>)}
            {account.joined.map(item => <a key={item.id} href={'/meetup?event=' + item.id}>{item.title} · {t(stateKey[item.state])}</a>)}
          </div>
        </details>
      )}
      {ready && (
        <>
          <label>{t('createMeeting.timeRangeStep.endTime')} · {zone}
            <Input
              name='endsAt'
              required
              disabled={!!version.live}
              type='datetime-local'
              value={localInput(settings.endsAt)}
              onChange={e => setSettings({ ...settings, endsAt: Date.parse(e.target.value) || 0, zone })}
            />
            <small>{t('studio.deadline')}</small>
          </label>
          <div className={styles.fields}>
            <label>{t('studio.capacity')}<Input name='capacity' type='number' min={1} max={10000} value={settings.capacity || ''} onChange={e => setSettings({ ...settings, capacity: Number(e.target.value) })} /></label>
            <label>{t('studio.questions')}<textarea rows={2} name='questions' value={settings.questions.join('\n')} onChange={e => setSettings({ ...settings, questions: e.target.value ? e.target.value.split('\n') : [] })} /></label>
          </div>
          <div className={styles.line}>
            {(['automatic', 'closed'] as const).map(k => <label key={k}><span><input type='checkbox' checked={settings[k]} onChange={e => setSettings({ ...settings, [k]: e.target.checked })} /> {t(k === 'closed' ? 'studio.closed' : 'studio.automatic')}</span></label>)}
          </div>
          <div className={styles.line}>
            <Button onClick={() => save(false)} disabled={disabled || !dirty}>{t('comments.save')}</Button>
            <Button data-publish='' buttonType='primary' onClick={() => save(true)} disabled={disabled || invalid || !page.title.trim() || !page.time.trim() || !page.venue.trim() || !page.organizer.trim() || settings.endsAt <= Date.now() || !settings.capacity || settings.questions.some(q => !q.trim())}>{t('studio.publish')}</Button>
            <small role='status' data-saved={!!saved && !dirty && !saving}>{saving ? t('common.loading') : saved && !dirty && (version.live === version.version ? t('studio.live') : t('studio.saved'))}</small>
          </div>
        </>
      )}
      {error && <p role='alert'>{t(error)}</p>}
      {share && (
        <>
          <label>{t('common.share')}<Input data-share-url='' dir='ltr' readOnly value={share} onFocus={e => e.target.select()} /></label>
          <a href={share} target='_blank' rel='noreferrer'>{t('studio.live')} ↗</a>
          <People key={version.live} path={path} token={token} expire={expire} />
        </>
      )}
    </section>
  )
}
