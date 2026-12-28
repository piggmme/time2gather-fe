import { useState, type Dispatch, type SetStateAction } from 'react'
import Input from '../Input/Input'
import { useTranslation } from '../../hooks/useTranslation'
import { SessionEditor, type SessionFields } from './Sessions'
import styles from './Studio.module.scss'

export type Slot = SessionFields & { start: string, end: string, title: string, pause?: boolean }
export function parseAgenda (source: string): Slot[] {
  return source.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map((line) => {
    const parsed = line.match(/^(\d{1,2}:\d{2})(?:\s*[-–—~]\s*(\d{1,2}:\d{2}))?(?:\s+|$)(.*)$/)
    if (!parsed) return { id: crypto.randomUUID(), start: '', end: '', title: line }
    return { id: crypto.randomUUID(), start: parsed[1].padStart(5, '0'), end: parsed[2]?.padStart(5, '0') || '', title: parsed[3] }
  })
}

export function serializeAgenda (rows: Slot[]) {
  return rows.map(row => [row.start + (row.end ? '–' + row.end : ''), row.title.trim()].filter(Boolean).join(' ')).join('\n')
}

const clock = /^([01]\d|2[0-3]):[0-5]\d$/
export function validAgenda (rows: Slot[]) {
  const timed = rows.some(row => row.start || row.end)
  return rows.every(({ start, end, title }, i) => {
    const last = rows[i - 1]
    return !!title.trim() && (!timed || (clock.test(start) && (!end || (clock.test(end) && end > start))
      && (!last || (last.end ? start >= last.end : start > last.start))))
  })
}

function nextTime (last?: Slot) {
  if (!last?.start) return ''
  if (last.end) return last.end
  const [hours, minutes] = last.start.split(':').map(Number)
  const sum = hours * 60 + minutes + (last.pause ? 10 : 30)
  if (sum >= 1440) return ''
  return [Math.floor(sum / 60), sum % 60].map(value => String(value).padStart(2, '0')).join(':')
}

type Props = { pending: (value: boolean) => void, rows: Slot[], change: Dispatch<SetStateAction<Slot[]>>, disabled: boolean }
export default function Agenda ({ rows, change, disabled, pending }: Props) {
  const { t } = useTranslation()
  const [paste, setText] = useState<string | null>(null)
  const setPaste = (value: string | null) => {
    setText(value)
    pending(!!value?.trim())
  }
  const add = (pause: boolean) => change([...rows, {
    id: crypto.randomUUID(), start: nextTime(rows.at(-1)), end: '', title: pause ? t('studio.pause') : '', pause,
  }])
  const update = (index: number, patch: Partial<Slot>) => change(rows.map((row, i) => i === index ? { ...row, ...patch } : row))
  const length = serializeAgenda(rows).length
  return (
    <div className={styles.agenda} role='group' aria-label={t('studio.program')}>
      <strong>{t('studio.program')}</strong>
      {rows.map((row, index) => (
        <div key={row.id}>
          <div className={styles.slot}>
            <div>
              <Input disabled={disabled} aria-label={t('meeting.result.confirmedPlan.time') + ' ' + (index + 1)} type='time' name='sessionStart' value={row.start} onChange={e => update(index, { start: e.target.value })} />
              {row.end && <Input disabled={disabled} aria-label={t('meeting.result.confirmedPlan.time') + ' – ' + (index + 1)} type='time' value={row.end} onChange={e => update(index, { end: e.target.value })} />}
            </div>
            <Input disabled={disabled} name='sessionTitle' aria-label={t('studio.session') + ' ' + (index + 1)} placeholder={t('studio.session')} value={row.title} onChange={e => update(index, { title: e.target.value })} />
            <button type='button' disabled={disabled} aria-label={t('studio.remove') + ' ' + (index + 1)} data-remove={index} onClick={() => change(rows.filter((_, i) => i !== index))}>×</button>
          </div>
          {!row.pause && <SessionEditor row={row} change={change} disabled={disabled} />}
        </div>
      ))}
      <div className={styles.tools}>
        <button type='button' disabled={disabled} data-add='session' onClick={() => add(false)}>＋ {t('studio.add')}</button>
        <button type='button' disabled={disabled} data-add='break' onClick={() => add(true)}>＋ {t('studio.pause')}</button>
        <button type='button' disabled={disabled} aria-expanded={paste !== null} onClick={() => setPaste(paste === null ? '' : null)}>{t('studio.paste')}</button>
      </div>
      {paste !== null && (
        <div className={styles.tools}>
          <textarea disabled={disabled} rows={4} maxLength={10000} aria-label={t('studio.paste')} placeholder={'14:00 ' + t('studio.session') + '\n14:30 ' + t('studio.pause')} value={paste} onChange={e => setPaste(e.target.value)} />
          <button
            type='button'
            disabled={disabled || !paste.trim()}
            onClick={() => {
              change([...rows, ...parseAgenda(paste).map(row => ({ ...row, pause: row.title === t('studio.pause') }))])
              setPaste(null)
            }}
          >{t('common.submit')}
          </button>
          <button type='button' disabled={disabled} onClick={() => setPaste(null)}>{t('common.cancel')}</button>
        </div>
      )}
      {!validAgenda(rows) && <p role='alert'>{t('studio.invalid')}</p>}
      {length > 1000 && <p role='alert'>{length} / 1000</p>}
    </div>
  )
}
