import {
  useEffect, useLayoutEffect, useId, useRef, useState,
} from 'react'
import {
  CalendarIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ClockIcon,
} from '@radix-ui/react-icons'
import { useTranslation } from '../../hooks/useTranslation'
import Input from '../Input/Input'
import ui from './EventFields.module.scss'

export type When = { date: string, clock: string, custom?: string }
const pad = (n: number) => String(n).padStart(2, '0')
const digits = (s: string) => s.normalize('NFKC').trim().replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) % 16))
const dateKey = (d: Date) => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
function dateValue (text: string) {
  const m = /^(\d{4})(?:[-/.](\d{1,2})[-/.](\d{1,2})|(\d{2})(\d{2}))$/.exec(digits(text))
  if (!m) return ''
  const year = Number(m[1])
  const month = Number(m[2] || m[4])
  const day = Number(m[3] || m[5])
  const value = year + '-' + pad(month) + '-' + pad(day)
  return year >= 1000 && dateKey(new Date(year, month - 1, day)) === value ? value : ''
}

function clockValue (text: string) {
  const m = /^(\d{1,2})(?::?(\d{2}))?$/.exec(digits(text))
  if (!m || +m[1] > 23 || Number(m[2]) > 59) return ''
  return pad(+m[1]) + ':' + (m[2] || '00')
}

export function fromTime (time: string): When {
  if (!time) return { date: '', clock: '' }
  const [date,
    clock,
    ...rest] = time.split(' ')
  if (clock && !rest.length && dateValue(date) && clockValue(clock)) return { date, clock }
  return { date: '', clock: '', custom: time }
}

export function eventTime (when: When) {
  if (when.custom) return when.custom
  const date = dateValue(when.date)
  const clock = clockValue(when.clock)
  return date && clock ? date + ' ' + clock : ''
}

const slots = Array.from({ length: 48 }, (_, i) => pad(Math.floor(i / 2)) + (i % 2 ? ':30' : ':00'))
type Props = { value: When, change: (when: When) => void }
export default function EventWhen ({ value, change }: Props) {
  const { t, locale } = useTranslation()
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState<'date' | 'clock' | null>(null)
  const [month, setMonth] = useState(new Date())
  const [index, setIndex] = useState(0)
  const date = dateValue(value.date)
  const clock = clockValue(value.clock)
  const dateLabel = t('meeting.result.confirmedPlan.date')
  const timeLabel = t('meeting.result.confirmedPlan.time')
  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const dayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short' })
  const invalid = (value.date && !date) || (value.clock && !clock)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(null)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])
  useLayoutEffect(() => {
    if (open !== 'clock') return
    const slot = root.current?.querySelector<HTMLElement>('[data-active=true]')
    const list = slot?.parentElement
    if (slot && list) list.scrollTop = slot.offsetTop - (list.clientHeight - slot.offsetHeight) / 2
  }, [open, index])
  function toggle (panel: 'date' | 'clock') {
    if (panel === 'date') setMonth(date ? new Date(date + 'T12:00') : new Date())
    else setIndex(clock ? Math.max(0, slots.findLastIndex(slot => slot <= clock)) : 18)
    setOpen(open === panel ? null : panel)
  }
  function select (key: 'date' | 'clock', next: string) {
    change({ ...value, [key]: next })
    setOpen(null)
  }
  if (value.custom) {
    return (
      <div className={ui.legacy}>
        <label>{dateLabel} · {timeLabel}<Input name='eventTime' maxLength={180} value={value.custom} onChange={e => change({ ...value, custom: e.target.value })} /></label>
        <button type='button' aria-label={dateLabel} onClick={() => change(fromTime(''))}><CalendarIcon /></button>
      </div>
    )
  }
  return (
    <div
      ref={root}
      className={ui.when}
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(null) }}
      onKeyDown={(e) => { if (e.key === 'Escape') setOpen(null) }}
    >
      <div>
        <label htmlFor={id + '-date'}>{dateLabel}</label>
        <div className={ui.control}>
          <Input
            id={id + '-date'}
            name='eventDate'
            placeholder='YYYY-MM-DD'
            autoComplete='off'
            dir='ltr'
            maxLength={32}
            value={value.date}
            aria-invalid={!!value.date && !date}
            onChange={e => change({ ...value, date: e.target.value })}
            onBlur={() => { if (date) change({ ...value, date }) }}
            onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) toggle('date') }}
          />
          <button type='button' data-calendar='' aria-label={dateLabel} aria-expanded={open === 'date'} onClick={() => toggle('date')}><CalendarIcon /></button>
        </div>
      </div>
      <div>
        <label htmlFor={id + '-time'}>{timeLabel}</label>
        <div className={ui.control}>
          <Input
            id={id + '-time'}
            name='eventTime'
            placeholder='HH:mm'
            autoComplete='off'
            dir='ltr'
            maxLength={16}
            role='combobox'
            aria-expanded={open === 'clock'}
            aria-controls={id + '-slots'}
            aria-activedescendant={open === 'clock' ? id + '-' + index : undefined}
            value={value.clock}
            aria-invalid={!!value.clock && !clock}
            onChange={(e) => {
              setOpen(null)
              change({ ...value, clock: e.target.value })
            }}
            onBlur={() => { if (clock) change({ ...value, clock }) }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                if (open !== 'clock') toggle('clock')
                else setIndex(Math.max(0, Math.min(47, index + (e.key === 'ArrowDown' ? 1 : -1))))
              } else if (e.key === 'Enter' && open === 'clock') {
                e.preventDefault()
                select('clock', slots[index])
              }
            }}
          />
          <button type='button' data-times='' aria-label={timeLabel} aria-expanded={open === 'clock'} onClick={() => toggle('clock')}><ClockIcon /><ChevronDownIcon /></button>
        </div>
      </div>
      {invalid && <span role='alert'>{!date && value.date ? 'YYYY-MM-DD' : '00:00 – 23:59'}</span>}
      {open === 'date' && (
        <div className={ui.calendar} role='group' aria-label={dateLabel}>
          <div>
            <button type='button' aria-label={t('common.previous')} onClick={() => setMonth(new Date(first.getFullYear(), first.getMonth() - 1, 1))}><ChevronLeftIcon /></button>
            <strong>{first.toLocaleDateString(locale, { year: 'numeric', month: 'long', calendar: 'gregory' })}</strong>
            <button type='button' aria-label={t('common.next')} onClick={() => setMonth(new Date(first.getFullYear(), first.getMonth() + 1, 1))}><ChevronRightIcon /></button>
          </div>
          {Array.from({ length: 7 }, (_, i) => <span key={i}>{dayFormat.format(new Date(2023, 0, 1 + i))}</span>)}
          {Array.from({ length: count }, (_, i) => {
            const d = new Date(first.getFullYear(), first.getMonth(), i + 1)
            const key = dateKey(d)
            return <button type='button' key={key} data-date={key} aria-label={key} aria-pressed={date === key} style={i === 0 ? { gridColumnStart: first.getDay() + 1 } : undefined} onClick={() => select('date', key)}>{i + 1}</button>
          })}
        </div>
      )}
      {open === 'clock' && (
        <div className={ui.slots} id={id + '-slots'} role='listbox' aria-label={timeLabel}>
          {slots.map((slot, i) => <button type='button' key={slot} role='option' id={id + '-' + i} data-clock={slot} data-active={index === i} aria-selected={clock === slot} onClick={() => select('clock', slot)}>{slot}</button>)}
        </div>
      )}
    </div>
  )
}
