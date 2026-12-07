import { useDraggable, useDroppable } from '@dnd-kit/core'
import styles from './MonthlyCell.module.scss'
import dayjs from 'dayjs'
import { useTranslation } from '../../hooks/useTranslation'
import DailyCalendarEvents from '../daily/DailyCalendarEvents'
import type { PersonalEvent } from '../../services/googleCalendar'
import { HiCheck, HiOutlineCalendar } from 'react-icons/hi'

type MonthlyCellProps = {
  date: dayjs.Dayjs
  isSelected: boolean
  isDragged: boolean
  isCurrentMonth: boolean
  isAvailable?: boolean
  mode?: 'edit' | 'view'
  disabled?: boolean
  onClick?: () => void
  count?: number
  maxCount?: number
  isVoting?: boolean
  isPreview?: boolean
  personalEvents?: PersonalEvent[]
  timezone?: string
}

export default function MonthlyCell ({
  date, isSelected, isDragged, isCurrentMonth, isAvailable = false, mode = 'edit', disabled = false, onClick, count = 0, maxCount = 0, isVoting = false, isPreview = false, personalEvents, timezone = 'UTC',
}: MonthlyCellProps) {
  const { t } = useTranslation()
  const isBusy = Boolean(personalEvents?.length)
  const isEditMode = mode === 'edit'
  const canDrag = isEditMode && !disabled && !isPreview
  const isInteractive = !disabled && !isPreview && (isEditMode || Boolean(onClick))

  // Draft selection does not change the saved attendance count.
  const totalCount = count
  const voteRatio = maxCount > 0 ? Math.min(totalCount / maxCount, 1) : 0
  const countLabel = `${totalCount}/${maxCount}`
  const heatLevel = voteRatio >= 0.8 ? 4 : voteRatio >= 0.55 ? 3 : voteRatio >= 0.3 ? 2 : 1

  const { setNodeRef: setDragRef, attributes, listeners } = useDraggable({
    id: `drag-${date.format('YYYY-MM-DD')}`,
    data: { date },
    disabled: !canDrag,
  })

  const { setNodeRef: setDropRef } = useDroppable({
    id: `drop-${date.format('YYYY-MM-DD')}`,
    data: { date },
    disabled: !canDrag,
  })

  const dayOfWeek = date.day() // 0 = 일요일, 6 = 토요일
  const isSunday = dayOfWeek === 0
  const isSaturday = dayOfWeek === 6

  const cell = (
    <button
      type='button'
      ref={(el) => {
        setDragRef(el)
        setDropRef(el)
      }}
      {...(canDrag ? attributes : {})}
      {...(canDrag ? listeners : {})}
      onClick={disabled ? undefined : onClick}
      disabled={!isInteractive}
      aria-label={date.format('YYYY-MM-DD')}
      aria-description={isBusy ? t('personalCalendar.busy') : undefined}
      data-calendar-busy={isBusy || undefined}
      aria-pressed={isInteractive ? isSelected : undefined}
      data-heat-level={totalCount > 0 && maxCount > 0 ? heatLevel : undefined}
      className={`
        ${styles.cell}
        ${isCurrentMonth ? '' : styles.otherMonth}
        ${isEditMode && isAvailable ? styles.available : ''}
        ${isSelected ? styles.selected : ''}
        ${isDragged ? styles.dragged : ''}
        ${isVoting ? styles.voting : ''}
        ${isSunday ? styles.sunday : ''}
        ${isSaturday ? styles.saturday : ''}
        ${!isEditMode ? styles.viewMode : ''}
        ${!isEditMode && !onClick ? styles.viewModeNoClick : ''}
        ${disabled ? styles.disabled : ''}
        ${count > 0 ? styles.hasCount : ''}
      `}
    >
      {isEditMode && isSelected && <HiCheck className={styles.selectionCheck} aria-hidden='true' />}
      {isBusy && <HiOutlineCalendar className={styles.calendarIcon} aria-hidden='true' />}
      <span className={styles.dayNumber}>{date.date()}</span>
      {maxCount > 0 && totalCount > 0 && (
        <span className={styles.countBadge}>
          {!isEditMode && maxCount === 1 ? <HiCheck role='img' aria-label={countLabel} /> : countLabel}
        </span>
      )}
    </button>
  )
  if (personalEvents?.length) {
    return <DailyCalendarEvents events={personalEvents} timezone={timezone} showTouchTrigger={false}>{cell}</DailyCalendarEvents>
  }
  return cell
}
