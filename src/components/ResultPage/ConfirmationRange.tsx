import type { get_meetings_$meetingCode_response } from '../../services/meetings'
import { HiChevronDown } from 'react-icons/hi'
import { useTranslation } from '../../hooks/useTranslation'
import { intlLocale } from '../../i18n/config'
import { formatTime } from '../../utils/time'
import { convertWallTime } from '../../utils/timezone'
import { slotTime, type confirmationRanges } from '../../utils/confirmationSlots'
import styles from './ConfirmationSchedule.module.scss'

type Range = ReturnType<typeof confirmationRanges>[number]

export default function ConfirmationRange ({
  inputId, disabled, date, times, start, range, ranges, interval, zone, displayZone, schedule, total, onStart, onEnd,
}: {
  inputId?: string
  disabled?: boolean
  date: string
  times: string[]
  start: number
  range: Range
  ranges: Range[]
  interval: number
  zone: string
  displayZone: string
  schedule: get_meetings_$meetingCode_response['data']['schedule']
  total: number
  onStart: (index: number) => void
  onEnd: (index: number) => void
}) {
  const { t, locale } = useTranslation()
  const first = convertWallTime(date, slotTime(start, interval), zone, displayZone)?.date ?? date
  const clock = (index: number) => {
    const time = slotTime(index, interval)
    const day = index * interval === 1440 ? new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10) : date
    const shown = convertWallTime(day, time, zone, displayZone) ?? { date: day, time }
    const offset = shown.date === first ? '' : shown.date > first ? ' (+1)' : ' (−1)'
    return formatTime(shown.time, locale, '') + offset
  }
  const starts = [...new Set(times)].sort().map((time) => {
    const [h, m] = time.split(':').map(Number)
    return (h * 60 + m) / interval
  })
  const votes = (index: number) => {
    const count = schedule[date]?.[slotTime(index, interval)]?.count ?? 0
    const percentage = total ? Math.round(count / total * 100) : 0
    return t('meeting.result.voteCount', { count, percentage: `${percentage}%` })
  }
  const duration = (minutes: number) => [
    Math.floor(minutes / 60), minutes % 60,
  ].map((n, i) => n
    ? new Intl.NumberFormat(intlLocale(locale), {
        style: 'unit', unit: i ? 'minute' : 'hour', unitDisplay: 'short',
      }).format(n)
    : '').filter(Boolean).join(' ')
  const end = range.endSlotIndex
  return (
    <div className={styles.range}>
      <div className={styles.fields}>
        <label>
          {t('createMeeting.timeRangeStep.startTime')}
          <span>
            <bdi>{clock(start)}</bdi><HiChevronDown aria-hidden />
            <select disabled={disabled} id={inputId} value={start} onChange={e => onStart(Number(e.target.value))} aria-label={t('createMeeting.timeRangeStep.startTime')}>
              {starts.map(index => <option key={index} value={index}>{clock(index)} · {votes(index)}</option>)}
            </select>
          </span>
        </label>
        <i aria-hidden>–</i>
        <label>
          {t('createMeeting.timeRangeStep.endTime')}
          <span>
            <bdi>{clock(end + 1)}</bdi><HiChevronDown aria-hidden />
            <select disabled={disabled} value={end} onChange={e => onEnd(Number(e.target.value))} aria-label={t('createMeeting.timeRangeStep.endTime')}>
              {ranges.map(r => (
                <option key={r.endSlotIndex} value={r.endSlotIndex}>
                  {clock(r.endSlotIndex + 1)} · {duration(r.minutes)}
                </option>
              ))}
            </select>
          </span>
        </label>
      </div>
    </div>
  )
}
