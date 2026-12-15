import { useEffect, useId, useRef, type ReactNode } from 'react'
import { HiChevronDown, HiChevronUp } from 'react-icons/hi'
import { useTranslation } from '../../hooks/useTranslation'
import { formatDate } from '../../utils/time'
import { slotTime, type DisplayedConfirmationSlot } from '../../utils/confirmationSlots'
import ZonedTime from '../Timezone/ZonedTime'
import styles from './ConfirmationSchedule.module.scss'
import dialogStyles from './CalendarExportDialog.module.scss'

export default function ConfirmationSchedule ({
  dates, selectedDate, onSelect, zone, displayZone, interval, expanded, onExpand, editing, onEdit, children,
}: {
  dates: DisplayedConfirmationSlot[]
  selectedDate: string
  onSelect: (date: string) => void
  zone: string
  displayZone: string
  interval: number
  expanded: boolean
  onExpand: () => void
  editing: boolean
  onEdit: () => void
  children: ReactNode
}) {
  const { t, locale } = useTranslation()
  const editorId = useId()
  const current = useRef<HTMLDivElement>(null)
  const timed = dates[0]?.time !== 'ALL_DAY'
  const visible = expanded ? dates : dates.slice(0, 3)
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' })
  }, [editing, selectedDate])

  return (
    <fieldset className={styles.times}>
      <legend className={styles.label}>
        {t('meeting.confirmDialog.scheduleTitle')}
        {timed && <bdi className={styles.zone}>{displayZone}</bdi>}
      </legend>
      <div className={dialogStyles.slotList}>
        {visible.map((slot) => {
          const selected = selectedDate === slot.displayDate
          const open = timed && selected && editing
          const end = slotTime(slot.endSlotIndex + 1, interval)
          return (
            <div key={slot.displayDate} ref={selected ? current : undefined} className={styles.option}>
              <label className={styles.choice}>
                <input
                  type='radio'
                  name='selectedSlot'
                  value={slot.displayDate}
                  checked={selected}
                  onChange={() => onSelect(slot.displayDate)}
                  className={dialogStyles.radioInput}
                />
                <span className={dialogStyles.slotInfo}>
                  <bdi className={dialogStyles.slotDate}>{formatDate(slot.displayDate, locale)}</bdi>
                  {timed && !open && (
                    <bdi className={styles.time}>
                      <ZonedTime date={slot.date} time={slot.time + '–' + end} zone={zone} targetZone={displayZone} compact />
                      {end <= slot.time && zone === displayZone && ' (+1)'}
                    </bdi>
                  )}
                  <span className={styles.attendance}>
                    {timed && slot.endSlotIndex !== slot.startSlotIndex && t('createMeeting.timeRangeStep.startTime') + ' · '}
                    {t('meeting.result.voteCount', { count: slot.count, percentage: slot.percentage })}
                  </span>
                </span>
              </label>
              {timed && selected && dates.length > 1 && (
                <button type='button' data-edit-range className={styles.edit} onClick={onEdit} aria-expanded={open} aria-controls={editorId}>
                  {t('meeting.confirmDialog.changeTime')}
                  {open ? <HiChevronUp aria-hidden /> : <HiChevronDown aria-hidden />}
                </button>
              )}
              {timed && selected && <div id={editorId} className={styles.editor} hidden={!open}>{open && children}</div>}
            </div>
          )
        })}
      </div>
      {!expanded && dates.length > 3 && (
        <button type='button' className={styles.more} data-more-dates onClick={onExpand}>
          {t('meeting.result.showMoreOptions', { count: dates.length - 3 })} <HiChevronDown aria-hidden />
        </button>
      )}
    </fieldset>
  )
}
