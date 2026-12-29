import { useState, type ReactNode } from 'react'
import { CopyIcon } from '@radix-ui/react-icons'
import { showDefaultToast } from '../../stores/toast'
import { useStore } from '@nanostores/react'
import { $me } from '../../stores/me'
import { useTranslation } from '../../hooks/useTranslation'
import { meetings, type get_meetings_$meetingCode_response } from '../../services/meetings'
import Button from '../Button/Button'
import Input from '../Input/Input'
import styles from './OnlineLink.module.scss'

export function parseOnlineLink (text: string) {
  const value = text.trim()
  if (value.length > 2048 || !/^https:\/\/[^/\s?#@]+(?:[/?#]|$)/i.test(value) || /[\s\\]/.test(value)) return null
  try {
    const url = new URL(value)
    return url.hostname && !url.username && !url.password && url.href.length <= 2048 ? url : null
  } catch {
    return null
  }
}

export function OnlineField ({ value, onChange, children }: { value: string, onChange: (value: string) => void, children?: ReactNode }) {
  const { t } = useTranslation()
  const invalid = !!value.trim() && !parseOnlineLink(value)
  return (
    <div className={styles.field}>
      <label htmlFor='online-url'>{t('online.link')} ({t('createMeeting.locationStep.optionalLabel')})</label>
      <div className={styles.row}>
        <Input
          id='online-url'
          dir='ltr'
          type='url'
          inputMode='url'
          autoComplete='off'
          placeholder='https://'
          aria-invalid={invalid}
          aria-describedby='online-hint'
          value={value}
          onChange={event => onChange(event.target.value)}
        />
        {children}
      </div>
      <p id='online-hint' aria-live='polite' className={invalid ? styles.error : undefined}>
        {t(invalid ? 'online.invalid' : 'online.hint')}
      </p>
    </div>
  )
}

function CopyLink ({ href }: { href: string }) {
  const { t } = useTranslation()
  const [manual, setManual] = useState(false)

  async function copy () {
    try {
      await navigator.clipboard.writeText(href)
      setManual(false)
      showDefaultToast({ message: t('comments.copied') })
    } catch {
      setManual(true)
    }
  }

  return (
    <>
      <Button
        type='button'
        data-copy-online
        buttonType='ghost'
        className={styles.copy}
        aria-label={t('online.copy') + ' (' + t('online.link') + ')'}
        onClick={copy}
      >
        <CopyIcon aria-hidden='true' />{t('online.copy')}
      </Button>
      {manual && (
        <label className={styles.manual} role='status'>
          {t('meeting.result.share.manualCopyDescription')}
          <Input dir='ltr' readOnly value={href} onFocus={event => event.currentTarget.select()} onClick={event => event.currentTarget.select()} />
        </label>
      )}
    </>
  )
}

type Meeting = get_meetings_$meetingCode_response['data']['meeting']

export default function OnlineLink ({ meeting, refresh }: { meeting: Meeting, refresh?: () => void }) {
  const { t } = useTranslation()
  const me = useStore($me)
  const host = me?.userId === meeting.host.id
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const url = parseOnlineLink(meeting.onlineUrl ?? '')
  const updatedUrl = parseOnlineLink(draft ?? '')
  if (!meeting.confirmedDate && !host) return null

  async function save (value: string) {
    setSaving(true)
    try {
      await meetings.$meetingCode.onlineLink(meeting.code, value)
      setDraft(null)
      refresh?.()
    } catch {
      // The API interceptor displays the error. Keep the draft for retry.
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={styles.section} data-online-link>
      {host && draft !== null
        ? (
            <>
              <OnlineField value={draft} onChange={setDraft}>
                {updatedUrl && <CopyLink key={updatedUrl.href} href={updatedUrl.href} />}
              </OnlineField>
              <div className={styles.actions}>
                <Button buttonType='primary' disabled={saving || !updatedUrl} onClick={() => updatedUrl ? save(updatedUrl.href) : undefined}>{t('comments.save')}</Button>
                <Button buttonType='secondary' disabled={saving} onClick={() => setDraft(null)}>{t('common.cancel')}</Button>
                {url && <Button buttonType='ghost' disabled={saving} onClick={() => save('')}>{t('comments.delete')}</Button>}
              </div>
            </>
          )
        : (
            <>
              {url && meeting.confirmedDate && (
                <Button as='a' buttonType='primary' href={url.href} target='_blank' rel='noopener noreferrer'>{t('online.join')}</Button>
              )}
              <div className={styles.actions}>
                {url ? <bdi dir='ltr'>{url.host}</bdi> : <span>{t('online.pending')}</span>}
                {url && <CopyLink key={url.href} href={url.href} />}
                {host && <Button data-manage-online buttonType='secondary' onClick={() => setDraft(meeting.onlineUrl ?? '')}>{t('online.link')} ({t(url ? 'comments.edit' : 'comments.post')})</Button>}
              </div>
            </>
          )}
    </div>
  )
}
