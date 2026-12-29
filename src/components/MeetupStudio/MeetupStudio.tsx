import { $meetupSignedIn } from '../../stores/meetupSession'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from '../../hooks/useTranslation'
import { loadGoogle } from '../Admin/googleIdentity'
import Button from '../Button/Button'
import Input from '../Input/Input'
import Agenda, { parseAgenda, serializeAgenda, validAgenda, type Slot } from './Agenda'
import PageDesign, { fromDraft, initialBlocks, initialDesign, type Design } from './PageDesign'
import { readImage } from './readImage'
import EventSite from './EventSite'
import VisualEditor from './VisualEditor'
import { emptyStyles } from './elementStyles'
import StudioOptions, { defaults } from './StudioOptions'
import EventWhen, { eventTime, fromTime } from './EventWhen'
import ExternalLinks, { destination, type ExternalLink } from './ExternalLinks'
import Workspace, { type Account } from './Workspace'
import { eventId, request, type DraftPage } from './events'
import styles from './Studio.module.scss'

type Draft = Partial<Design> & { title: string, intro: string, program: string, color: string }
type Result = {
  state: 'limit' | 'ready' | 'resume' | 'busy' | 'failed' | 'done'
  retryAt?: number
  draft?: Draft
  image?: string
}
const endpoint = (import.meta.env.PUBLIC_API_URL || '/api') + '/v1/meetup-studio'
const empty = { title: '', intro: '', program: '', color: '#1d65d8' }
const getResult = async (token: string, body?: object): Promise<Result> => {
  const response = await fetch(endpoint, {
    method: body ? 'POST' : 'GET',
    credentials: 'omit',
    headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  })
  if (!response.ok) throw new Error('Studio request failed')
  return response.json()
}

function exportPage (element: HTMLElement, previewOnly = false) {
  const page = document.implementation.createHTMLDocument(element.querySelector('h2')?.textContent || '')
  page.documentElement.lang = document.documentElement.lang
  page.documentElement.dir = document.documentElement.dir
  const css = page.createElement('style')
  css.textContent = 'body{margin:0}*{box-sizing:border-box}'
  page.head.append(css)
  page.body.append(element.cloneNode(true))
  page.head.insertAdjacentHTML('afterbegin', '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">')
  const file = new Blob(['<!doctype html>', page.documentElement.outerHTML], { type: 'text/html' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  if (previewOnly) {
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
  } else link.download = 'invitation.html'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

export type Example = {
  draft: Draft
  rows: Slot[]
  time: string
  venue: string
  organizer?: string
  paymentUrl: string
  cover?: string
}

export default function MeetupStudio ({ example }: { example?: Example }) {
  const { t, locale } = useTranslation()
  const [auth, setAuth] = useState<'loading' | 'ready' | 'off' | 'error'>('loading')
  const login = useRef<HTMLDivElement>(null)
  const preview = useRef<HTMLElement>(null)
  const generating = useRef(false)
  const token = useRef('')
  const [session, setSession] = useState<{ token: string, account: Account }>()
  const signedIn = useRef('')
  const [consumeGeneration, setConsumeGeneration] = useState(false)
  const [recovery, setRecovery] = useState<Result>()
  const [expired, setExpired] = useState(false)
  const [share, setShare] = useState('')
  const [restoring, setRestoring] = useState(() => !example && typeof location !== 'undefined' && !!eventId('edit'))
  const [state, setState] = useState<Result['state'] | 'guest' | 'off'>('guest')
  const [draft, setDraft] = useState<Draft>(example?.draft || empty)
  const [editing, setEditing] = useState(false)
  const [elements, setElements] = useState(emptyStyles)
  const [design, setDesign] = useState<Design>(() => example ? fromDraft(example.draft) : initialDesign)
  const overrides = useRef<Partial<Design>>({})
  const arranged = useRef(false)
  const [blocks, setBlocks] = useState(initialBlocks)
  const customize = (patch: Partial<Design>) => {
    Object.assign(overrides.current, patch)
    setDesign(previous => ({ ...previous, ...patch }))
  }
  const [manual, setManual] = useState(false)
  const [rows, setRows] = useState<Slot[]>(example?.rows || [])
  const program = serializeAgenda(rows)
  const [pendingPaste, setPendingPaste] = useState(false)
  const invalid = rows.some(row => row.speakers?.some(person => person.loading)) || pendingPaste || !validAgenda(rows) || program.length > 1000
  const [options, setOptions] = useState(defaults)
  const [image, setImage] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const [background, setBackground] = useState('')
  const [reading, setReading] = useState(false)
  const [poster, setPoster] = useState(example?.cover || '')
  const [art, setArt] = useState(true)
  const [when, setWhen] = useState(() => fromTime(example?.time || ''))
  const time = eventTime(when)
  const [links, setLinks] = useState<ExternalLink[]>(() => example?.paymentUrl
    ? [{ id: 'example', label: t('studio.pay'), url: example.paymentUrl }]
    : [])
  const [paymentUrl, setPaymentUrl] = useState('')
  const [privatePayment, setPrivatePayment] = useState(false)
  const invalidPayment = !!paymentUrl.trim() && !destination(paymentUrl)
  const invalidLink = invalidPayment || links.some(link => !link.label.trim() || !destination(link.url))
  const [organizer, setOrganizer] = useState(example?.organizer || '')
  const [venue, setVenue] = useState(example?.venue || '')
  const [retryAt, setRetryAt] = useState(0)
  const [error, setError] = useState(false)

  const apply = (data: Result) => {
    setRetryAt(data.retryAt || 0)
    setState(data.state)
    setError(data.state === 'failed')
    if (data.state === 'done' && data.draft) {
      setConsumeGeneration(true)
      const saved = data.draft
      setDraft(saved)
      setDesign({ ...fromDraft(saved), ...overrides.current })
      if (!arranged.current) setBlocks(saved.order === 'program' ? [...initialBlocks].reverse() : initialBlocks)
      // Keep local-only speaker files and notes when the server echoes this agenda.
      setRows(previous => serializeAgenda(previous) === saved.program
        ? previous
        : parseAgenda(saved.program).map(row => ({ ...row, pause: row.title === t('studio.pause') })))
      setImage(data.image ? 'data:image/jpeg;base64,' + data.image : '')
    }
  }

  useEffect(() => {
    let active = true
    async function init () {
      if (example) {
        setState('off')
        return
      }
      const config = await fetch(endpoint, { credentials: 'omit' })
      if (!config.ok) throw new Error()
      const { clientId, events, aiEnabled } = await config.json()
      if (!clientId) {
        if (active) {
          setState('off')
          setAuth('off')
        }
        return
      }
      const google = await loadGoogle()
      if (!active || !login.current) return
      google.initialize({
        client_id: clientId,
        auto_select: false,
        callback: async ({ credential }) => {
          if (!active) return
          token.current = credential
          try {
            const result = await getResult(credential)
            if (!active || token.current !== credential) return
            if (events) {
              const account = await request<Account>('', credential)
              const { email } = account
              if (!active || token.current !== credential) return
              if (!email || (signedIn.current && signedIn.current !== email)) throw new Error()
              signedIn.current = email
              setExpired(false)
              setSession({ token: credential, account })
              if (result.state === 'done' && result.draft) setRecovery(result)
              if (!aiEnabled) setState('off')
              else apply({ ...result, draft: undefined })
            } else apply(result)
          } catch { if (active) setError(true) }
        },
      })
      setAuth('ready')
      google.renderButton(login.current, { theme: 'outline', size: 'large', text: 'signin_with' })
    }
    init().catch(() => {
      if (active) setAuth('error')
    })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (state !== 'busy' && state !== 'failed') return
    let active = true
    let timer: number
    async function poll () {
      try {
        const result = await getResult(token.current)
        if (!active) return
        if (result.state !== 'busy') {
          if (result.state === 'done' && signedIn.current && eventId('edit') && !generating.current) {
            setRecovery(result)
            setState('done')
            return
          }
          apply(result)
          return
        }
        timer = window.setTimeout(poll, 5000)
      } catch {
        if (active) {
          setState('guest')
          setError(true)
        }
      }
    }
    timer = window.setTimeout(poll, Math.max(5000, retryAt - Date.now() + 200))
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [state, retryAt])

  const upload = async (input: HTMLInputElement, applyImage: (source: string) => void) => {
    const file = input.files?.[0]
    if (!file) return
    input.value = ''
    setReading(true)
    try {
      const source = await readImage(file)
      applyImage(source)
      setError(false)
    } catch {
      setError(true)
    } finally {
      setReading(false)
    }
  }

  const generate = async () => {
    if (!window.confirm(t('studio.notice'))) return
    setError(false)
    generating.current = true
    setState('busy')
    try {
      const selected = Object.fromEntries(Object.entries({ ...options, program })
        .filter(([, value]) => value.trim()))
      const fields = state === 'resume' ? { brief: 'resume' } : { title: draft.title.trim(), ...selected }
      apply(await getResult(token.current, { ...fields, locale, image: art && !poster ? 'yes' : 'no' }))
    } catch { setError(true) }
  }
  const restore = (page: DraftPage) => {
    setDraft({ title: page.title, intro: page.intro, color: page.accent, program: serializeAgenda(page.rows) })
    setDesign(fromDraft(page.design))
    overrides.current = page.design
    arranged.current = true
    setBlocks(page.blocks)
    setRows(page.rows)
    setElements(page.styles)
    setWhen(page.when || fromTime(page.time))
    setLinks(page.links || [])
    setPrivatePayment(!!page.paymentUrl)
    setVenue(page.venue)
    setOrganizer(page.organizer)
    setPaymentUrl(page.paymentUrl)
    setOptions({ ...defaults, ...page.options })
    setPoster(page.cover)
    setBackground(page.background)
    setManual(page.manual)
    setArt(page.art)
    setRestoring(false)
  }
  const busy = state === 'busy' || reading || restoring
  const cover = poster || image
  const guided = state === 'ready' && !manual
  const accent = guided && options.color ? options.color : draft.color
  const content = {
    organizer, background, design, blocks, rows, cover, title: draft.title, intro: draft.intro,
    time, venue, accent, links, styles: elements,
  }
  const site = content
  const authenticated = !!session && !expired
  useEffect(() => {
    $meetupSignedIn.set(authenticated)
    return () => $meetupSignedIn.set(false)
  }, [authenticated])
  return (
    <>
      {!example && (
        <div id='meetup-login' className={styles.account} tabIndex={-1}>
          <strong>{authenticated ? <bdi>{session.account.email}</bdi> : t('studio.signIn')}</strong>
          {auth === 'off' && <span data-login-off=''>{t('studio.loginOff')}</span>}
          {auth === 'error' && <span role='alert'>{t('admin.login.unavailable')}</span>}
          {auth === 'loading' && <span>{t('admin.login.checking')}</span>}
          <div hidden={auth !== 'ready' || authenticated} ref={login} />
          {authenticated && <Button data-log-out='' buttonType='secondary' onClick={() => location.reload()}>{t('admin.login.logout')}</Button>}
        </div>
      )}
      {session && (
        <Workspace
          session={session}
          consumeGeneration={consumeGeneration}
          expire={() => setExpired(true)}
          content={{
            ...content, when, paymentUrl, options, manual, art,
          }}
          restore={restore}
          blocked={busy || pendingPaste || rows.some(row => row.speakers?.some(person => person.loading))}
          invalid={invalid || invalidLink || (privatePayment && !paymentUrl.trim())}
          share={share}
          setShare={setShare}
        />
      )}
      <div className={styles.studio}>
        <div>
          <label>{t('studio.eventName')}<Input name='title' required disabled={busy} maxLength={120} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
          <fieldset disabled={busy}>
            <EventWhen value={when} change={setWhen} />
            <label>{t('meeting.result.confirmedPlan.location')}<Input name='eventVenue' maxLength={500} value={venue} onChange={e => setVenue(e.target.value)} /></label>
            <label>{t('studio.organizer')}<Input name='organizer' disabled={!!share} required={!!session} maxLength={100} value={organizer} onChange={e => setOrganizer(e.target.value)} /></label>
            <ExternalLinks links={links} change={setLinks} />
            {session && (
              <>
                <label>
                  <input
                    type='checkbox'
                    data-private-payment=''
                    checked={privatePayment}
                    onChange={(e) => {
                      setPrivatePayment(e.target.checked)
                      if (!e.target.checked) setPaymentUrl('')
                    }}
                  /> {t('studio.paymentLink')}
                </label>
                {privatePayment && (
                  <>
                    <Input name='paymentUrl' type='url' dir='ltr' maxLength={2048} placeholder='https://' aria-label={t('studio.paymentLink')} aria-invalid={invalidPayment} aria-describedby='paymentHelp' value={paymentUrl} onChange={e => setPaymentUrl(e.target.value)} />
                    <p id='paymentHelp' role={invalidPayment ? 'alert' : undefined}>{t('studio.privatePay')}</p>
                  </>
                )}
              </>
            )}
            {!guided && (<label>{t('studio.intro')}<textarea rows={4} value={draft.intro} onChange={e => setDraft({ ...draft, intro: e.target.value })} /></label>)}
            {!guided && (<label>{t('studio.color')} <input type='color' value={draft.color} onChange={e => setDraft({ ...draft, color: e.target.value })} /></label>)}
          </fieldset>
          <div className={styles.poster}>
            <Button buttonType='secondary' disabled={busy} onClick={() => fileInput.current?.click()}>{t('studio.poster')}</Button>
            <input
              ref={fileInput}
              hidden
              aria-label={t('studio.poster')}
              type='file'
              disabled={busy}
              accept='image/jpeg,image/png,image/webp'
              onChange={event => upload(event.target, setPoster)}
            />
          </div>
          {poster && (
            <Button
              disabled={busy}
              onClick={() => {
                setPoster('')
                if (fileInput.current) fileInput.current.value = ''
              }}
            >{t('common.cancel')}
            </Button>
          )}
          {state === 'ready' && (
            <div className={styles.mode}>
              <Button active={!manual} aria-pressed={!manual} onClick={() => setManual(false)}>AI</Button>
              <Button active={manual} aria-pressed={manual} onClick={() => setManual(true)}>{t('comments.edit')}</Button>
            </div>
          )}
          {guided && <StudioOptions options={options} change={setOptions} />}
          <PageDesign
            design={design}
            background={background}
            upload={input => upload(input, (source) => {
              setBackground(source)
              customize({ backdrop: 'poster' })
            })}
            removeBackground={() => setBackground('')}
            change={customize}
            cover={cover}
            disabled={busy}
            blocks={blocks}
            arrange={(next) => {
              arranged.current = true
              setBlocks(next)
            }}
          />
          <Agenda pending={setPendingPaste} rows={rows} change={setRows} disabled={busy} />
          {guided && (
            <>
              <label><input type='checkbox' disabled={!!poster} checked={art && !poster} onChange={e => setArt(e.target.checked)} /> {t('studio.image')}</label>
              <p>{t('studio.notice')}</p>
              <Button buttonType='primary' disabled={busy || invalid || !draft.title.trim()} onClick={generate}>{t('studio.generate')}</Button>
            </>
          )}
          {state === 'limit' && <p role='status'>{t('studio.limit')}</p>}
          {state === 'resume' && <Button onClick={generate}>{t('studio.resume')}</Button>}
          {recovery && !restoring && (
            <Button
              data-recover-ai=''
              onClick={() => {
                if (!window.confirm(t('studio.recoverAI') + '?')) return
                apply(recovery)
                setRecovery(undefined)
              }}
            >{t('studio.recoverAI')}
            </Button>
          )}
          {state === 'done' && <p role='status'>{t('studio.used')}</p>}
          {busy && <p role='status'>{t('common.loading')}</p>}
          {error && <p role='alert'>{t('common.error')} {retryAt > 0 && new Date(retryAt).toLocaleTimeString()}</p>}

        </div>
        <div>
          <div className={styles.previewBar}>
            <Button data-launch-editor='' buttonType='secondary' disabled={busy || rows.some(row => row.speakers?.some(person => person.loading))} onClick={() => setEditing(true)}>{t('studio.element')}</Button>
            <Button data-open-preview='' disabled={invalid || invalidLink || busy} onClick={() => { if (preview.current) exportPage(preview.current, true) }}>{t('studio.preview')} ↗</Button>
            <Button disabled={busy || invalid || invalidLink || !draft.title.trim() || !time.trim()} onClick={() => { if (preview.current) exportPage(preview.current) }}>{t('studio.download')}</Button>
          </div>
          <EventSite signup={share} preview={preview} {...site} />
        </div>
      </div>
      {editing && (
        <VisualEditor
          initial={site}
          cancel={() => setEditing(false)}
          apply={(value) => {
            setElements(value.styles)
            setDraft({ ...draft, title: value.title, intro: value.intro })
            if (!share) setOrganizer(value.organizer)
            setVenue(value.venue)
            if (value.time !== time) setWhen(fromTime(value.time))
            setLinks(value.links || [])
            setRows(value.rows)
            if (value.blocks !== blocks) arranged.current = true
            setBlocks(value.blocks)
            setEditing(false)
          }}
        />
      )}
    </>
  )
}
