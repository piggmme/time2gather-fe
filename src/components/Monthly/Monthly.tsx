import { formatMonth as localizedMonth, getWeekStart } from '../../utils/time'
import type { CalendarEventSlots } from '../../services/googleCalendar'
import MonthlyGrid from './MonthlyGrid'
import dayjs from 'dayjs'
import 'dayjs/locale/ko'
import 'dayjs/locale/en'
import styles from './Monthly.module.scss'
import { useState } from 'react'
import { HiOutlineCalendar, HiCheck, HiChevronLeft, HiChevronRight } from 'react-icons/hi'
import type { get_meetings_$meetingCode_response } from '../../services/meetings'
import { useTranslation } from '../../hooks/useTranslation'
import { localeMeta } from '../../i18n/config'

function getMonthDays (year: number, month: number, weekStart: number) {
  const start = dayjs().year(year).month(month).date(1)
  const end = start.endOf('month')

  const days: dayjs.Dayjs[] = []

  // 해당 월의 첫 날의 요일 (0 = 일요일, 6 = 토요일)
  const firstDayOfWeek = (start.day() - weekStart + 7) % 7

  // 이전 달의 마지막 날들 추가 (첫 날이 일요일이 아니면)
  if (firstDayOfWeek > 0) {
    const prevMonthEnd = start.subtract(1, 'day')
    for (let i = firstDayOfWeek - 1; i >= 0; i--) {
      days.push(prevMonthEnd.subtract(i, 'day'))
    }
  }

  // 해당 월의 모든 날짜 추가
  let cur = start
  while (cur.isBefore(end) || cur.isSame(end, 'day')) {
    days.push(cur)
    cur = cur.add(1, 'day')
  }

  // 해당 월의 마지막 날의 요일 (0 = 일요일, 6 = 토요일)
  const lastDayOfWeek = (end.day() - weekStart + 7) % 7

  // 마지막 날이 토요일이 아니면 다음 달의 날짜를 추가해서 마지막 주를 채움
  if (lastDayOfWeek < 6) {
    const nextMonthStart = end.add(1, 'day')
    const remainingDays = 6 - lastDayOfWeek // 토요일까지 남은 일수
    for (let i = 0; i < remainingDays; i++) {
      days.push(nextMonthStart.add(i, 'day'))
    }
  }

  return days
}

type DateSchedule = {
  [date: string]: {
    count: number
    participants: get_meetings_$meetingCode_response['data']['participants']
  }
}

type MonthlyProps
  = | {
    dates: dayjs.Dayjs[]
    setDates: (dates: dayjs.Dayjs[]) => void
    mode?: 'edit'
    onDateClick?: (date: dayjs.Dayjs) => void
    availableDates?: dayjs.Dayjs[]
    dateSchedule?: DateSchedule
    participantsCount?: number
    allowPastSelected?: boolean
  }
  | {
    dates?: dayjs.Dayjs[]
    setDates?: never
    mode: 'view'
    onDateClick?: (date: dayjs.Dayjs) => void
    availableDates?: dayjs.Dayjs[]
    dateSchedule?: DateSchedule
    participantsCount?: number
    allowPastSelected?: boolean
  }

type PersonalCalendarProps = {
  personalEvents?: CalendarEventSlots
  timezone?: string
}

export default function Monthly ({
  dates,
  setDates,
  mode = 'edit',
  onDateClick,
  availableDates,
  dateSchedule,
  participantsCount,
  allowPastSelected = false,
  personalEvents,
  timezone,
}: MonthlyProps & PersonalCalendarProps) {
  const isEditMode = mode === 'edit'
  const { t, locale } = useTranslation()
  const availableMonths = Array.from(
    (availableDates ?? []).reduce((months, date) => {
      const key = date.format('YYYY-MM')
      months.set(key, {
        key,
        date: date.startOf('month'),
      })
      return months
    }, new Map<string, { key: string, date: dayjs.Dayjs }>()).values(),
  ).sort((a, b) => a.date.diff(b.date))
  const [currentDate, setCurrentDate] = useState(() => availableMonths[0]?.date ?? dates?.[0]?.startOf('month') ?? dayjs())
  const weekStart = getWeekStart(locale)
  const monthDays = getMonthDays(currentDate.year(), currentDate.month(), weekStart)
  const currentMonthKey = currentDate.format('YYYY-MM')
  const currentAvailableMonthIndex = availableMonths.findIndex(month => month.key === currentMonthKey)
  const showMonthTabs = availableMonths.length > 1
  const canSwipeMonths = showMonthTabs || (!isEditMode && availableMonths.length === 0)
  const isRtl = localeMeta[locale].dir === 'rtl'
  const PreviousIcon = isRtl ? HiChevronRight : HiChevronLeft
  const NextIcon = isRtl ? HiChevronLeft : HiChevronRight
  const spansYears = new Set(availableMonths.map(month => month.date.year())).size > 1

  const today = dayjs()
  const isCurrentMonthBeforeToday = isEditMode
    && (currentDate.year() < today.year()
      || (currentDate.year() === today.year() && currentDate.month() <= today.month()))
  const hasAvailabilityRange = availableMonths.length > 0
  const isPreviousDisabled = hasAvailabilityRange
    ? currentAvailableMonthIndex <= 0
    : isCurrentMonthBeforeToday
  const isNextDisabled = hasAvailabilityRange
    ? currentAvailableMonthIndex < 0 || currentAvailableMonthIndex >= availableMonths.length - 1
    : false

  const getAdjacentMonth = (step: -1 | 1) => {
    if (step === -1 ? isPreviousDisabled : isNextDisabled) return
    return hasAvailabilityRange
      ? availableMonths[currentAvailableMonthIndex + step].date
      : currentDate.add(step, 'month')
  }

  const moveMonth = (step: -1 | 1) => {
    const date = getAdjacentMonth(step)
    if (date) setCurrentDate(date)
  }

  const getSwipeMonth = (step: -1 | 1) => {
    const date = getAdjacentMonth(step)
    if (date) return { date, days: getMonthDays(date.year(), date.month(), weekStart) }
  }

  const formatMonthYear = (date: dayjs.Dayjs) => localizedMonth(date, locale, true)
  const formatMonth = (date: dayjs.Dayjs) => localizedMonth(date, locale)

  return (
    <div className={styles.container} data-calendar-month={currentMonthKey}>
      {showMonthTabs && (
        <div className={styles.availableMonths} role='group' aria-label={t('meeting.dateCalendar.availableMonths')}>
          {availableMonths.map(month => (
            <button
              type='button'
              key={month.key}
              data-available-month={month.key}
              className={month.key === currentMonthKey ? styles.current : ''}
              onClick={() => setCurrentDate(month.date)}
              aria-pressed={month.key === currentMonthKey}
              aria-label={formatMonthYear(month.date)}
            >
              {spansYears ? formatMonthYear(month.date) : formatMonth(month.date)}
            </button>
          ))}
        </div>
      )}
      <div className={styles.header}>
        <button
          type='button'
          onClick={() => moveMonth(-1)}
          disabled={isPreviousDisabled}
          aria-label={t('meeting.dateCalendar.previousMonth')}
        >
          <PreviousIcon aria-hidden='true' />
        </button>
        <h2 className={styles.title} aria-live='polite'>{formatMonthYear(currentDate)}</h2>
        <button
          type='button'
          onClick={() => moveMonth(1)}
          disabled={isNextDisabled}
          aria-label={t('meeting.dateCalendar.nextMonth')}
        >
          <NextIcon aria-hidden='true' />
        </button>
      </div>
      {isEditMode && availableDates && (
        <div className={`${styles.availabilityMeta} ${styles.legendOnly}`}>
          <div className={styles.availabilityLegend}>
            <span><i className={styles.availableSwatch} />{t('meeting.dateCalendar.available')}</span>
            <span><i className={styles.unavailableSwatch} />{t('meeting.dateCalendar.unavailable')}</span>
          </div>
        </div>
      )}
      <MonthlyGrid
        key={canSwipeMonths ? currentMonthKey : undefined}
        swipeMonths={canSwipeMonths
          ? {
              left: getSwipeMonth(isRtl ? -1 : 1),
              right: getSwipeMonth(isRtl ? 1 : -1),
              select: setCurrentDate,
            }
          : undefined}
        dates={dates ?? []}
        setDates={isEditMode ? setDates : undefined}
        monthDays={monthDays}
        currentYear={currentDate.year()}
        currentMonth={currentDate.month()}
        mode={mode}
        onDateClick={onDateClick}
        availableDates={availableDates}
        dateSchedule={dateSchedule}
        participantsCount={participantsCount}
        allowPastSelected={allowPastSelected}
        personalEvents={personalEvents}
        timezone={timezone}
      />
      {isEditMode && availableDates && (
        <div className={styles.voteLegend}>
          <span><HiCheck aria-hidden='true' />{t('meeting.dateCalendar.mySelection')}</span>
          {personalEvents && <span><HiOutlineCalendar aria-hidden='true' />{t('personalCalendar.busy')}</span>}
          <span className={styles.densityLegend}>
            {t('meeting.dateCalendar.fewerVotes')}
            <i aria-hidden='true' /><i aria-hidden='true' />
            {t('meeting.dateCalendar.moreVotes')}
          </span>
        </div>
      )}
    </div>
  )
}
