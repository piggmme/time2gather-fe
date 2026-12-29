import OnlineLink from '../meetings/OnlineLink'
import { confirmedAttendance } from '../../utils/confirmationSlots'
import DecisionSummary from './DecisionSummary'
import ConfirmedPlan from './ConfirmedPlan'
import ParticipantAvailabilityButton from './ParticipantAvailabilityButton'
import CalendarParticipantFilter from './CalendarParticipantFilter'
import { getCalendarAvailability } from '../../utils/calendarAvailability'
import { Dialog as ParticipantDialog } from 'radix-ui'
import { useDialogReturnFocus } from '../../hooks/useDialogReturnFocus'
import {
  useMemo, useState, useEffect, useRef, type ReactNode, type Ref,
} from 'react'
import { type get_meetings_$meetingCode_response, type LocationVoteInfo } from '../../services/meetings'
import Daily from '../daily/Daily'
import Avatar from '../Avatar/Avatar'
import ResultPeople from './ResultPeople'
import disclosureStyles from './ResultDisclosure.module.scss'
import dayjs from 'dayjs'
import styles from './ResultContent.module.scss'
import { formatDate, formatTime } from '../../utils/time'
import { useDisplayTimeZone } from '../../hooks/useDisplayTimeZone'
import { projectResultTimeZone } from '../../utils/resultTimeZone'
import { inspectWallTime } from '../../utils/timezone'
import TimeZoneSelect from '../Timezone/TimeZoneSelect'
import { useStore } from '@nanostores/react'
import { $locale } from '../../stores/locale'
import {
  HiChevronDown, HiX, HiOutlinePencil,
} from 'react-icons/hi'
import { localeMeta } from '../../i18n/config'
import { useTranslation } from '../../hooks/useTranslation'
import { $me } from '../../stores/me'
import { Tabs } from '../Tabs/Tabs'
import { usePageState, usePageScrollRestoration } from '../../hooks/usePageState'
import Monthly from '../Monthly/Monthly'
import { hasUserScheduleSelection, getConfirmedAvailabilityTime } from '../../utils/meetingSelection'

export default function ResultContent ({
  meetingData,
  onMeetingUpdated,
  actions,
  comments,
  commentShortcut,
  onTabChange,
}: {
  meetingData: get_meetings_$meetingCode_response['data']
  onMeetingUpdated?: () => void
  actions?: ReactNode
  comments?: ReactNode
  commentShortcut?: ReactNode
  onTabChange?: (tab: string) => void
}) {
  const { t, locale } = useTranslation()
  const [activeTab, setActiveTab] = usePageState('resultTab', 'summary')
  const [calendarFilter, setCalendarFilter] = useState<CalendarFilter>(() => ({ include: false, ids: new Set() }))
  const calendarRef = useRef<HTMLDivElement>(null)
  const jumpToCalendar = useRef(false)
  function openAvailability (userId: number) {
    setCalendarFilter({ include: true, ids: new Set([userId]) })
    jumpToCalendar.current = true
    setActiveTab('calendar')
  }
  useEffect(() => {
    if (activeTab !== 'calendar' || !jumpToCalendar.current) return
    jumpToCalendar.current = false
    calendarRef.current?.focus({ preventScroll: true })
    calendarRef.current?.scrollIntoView({ block: 'start' })
  }, [activeTab])
  usePageScrollRestoration()
  useEffect(() => {
    onTabChange?.(activeTab)
  }, [activeTab, onTabChange])
  const me = useStore($me)
  const myResponse = meetingData.participants.find(person => person.userId === me?.userId)?.availabilityResponse
  const [displayZone, setDisplayZone] = useDisplayTimeZone(meetingData.meeting.timezone)
  const projection = useMemo(() => meetingData.meeting.selectionType === 'TIME'
    ? projectResultTimeZone(meetingData, displayZone)
    : undefined, [meetingData, displayZone])
  const resultZone = projection || meetingData.meeting.selectionType === 'ALL_DAY' ? displayZone : meetingData.meeting.timezone
  const zoneOffsets = useMemo(() => {
    const formatter = new Intl.DateTimeFormat('en', { timeZone: resultZone, timeZoneName: 'shortOffset' })
    return [...new Set(Object.entries(meetingData.meeting.availableDates).flatMap(([date, times]) => times.flatMap((time) => {
      const { instant } = inspectWallTime(date, time, meetingData.meeting.timezone)
      return instant === undefined ? [] : [formatter.formatToParts(instant).find(part => part.type === 'timeZoneName')?.value.replace('GMT', 'UTC') ?? '']
    })))].filter(Boolean).join(' / ')
  }, [meetingData.meeting.availableDates, meetingData.meeting.timezone, resultZone])
  const displayedMeetingData = useMemo(() => projection
    ? {
        ...meetingData,
        meeting: { ...meetingData.meeting, timezone: resultZone, availableDates: projection.availableDates },
        schedule: projection.schedule,
        summary: { ...meetingData.summary, bestSlots: projection.bestSlots },
      }
    : meetingData, [meetingData, projection, resultZone])
  const isConfirmed = !!displayedMeetingData.meeting.confirmedDate

  // availableDates에서 모든 날짜를 dayjs 객체로 변환
  const dates = useMemo(() => {
    return Object.keys(displayedMeetingData.meeting.availableDates)
      .sort()
      .map(date => dayjs(date))
  }, [displayedMeetingData.meeting.availableDates])

  // availableDates에서 모든 시간 슬롯을 추출하여 정렬
  const availableTimes = useMemo(() => {
    const timeSet = new Set<string>()
    Object.values(displayedMeetingData.meeting.availableDates).forEach((times) => {
      times.forEach(time => timeSet.add(time))
    })
    return Array.from(timeSet).sort()
  }, [displayedMeetingData.meeting.availableDates])

  return (
    <Tabs.Root
      value={activeTab}
      onValueChange={(tab) => {
        setActiveTab(tab)
        onTabChange?.(tab)
      }}
      dir={localeMeta[locale].dir}
    >
      <div className={styles.ResultLayout} data-calendar-view={activeTab === 'calendar' && meetingData.meeting.selectionType === 'TIME'} data-has-actions={Boolean(actions)} data-confirmed={isConfirmed} data-voting-summary={activeTab === 'summary' && !isConfirmed}>
        <div className={styles.ResultHeader}>
          {meetingData.meeting.selectionType === 'TIME' && (
            <div className={styles.ResultTimezone}>
              <TimeZoneSelect value={resultZone} onChange={setDisplayZone} label={t('timezone.display')} hideTriggerLabel valueSuffix={zoneOffsets ? `(${zoneOffsets})` : undefined} />
              {!projection && displayZone !== resultZone && <p role='status'>{t('timezone.overlap')}</p>}
            </div>
          )}
          <Tabs.List aria-label={t('meeting.result.tabs.summary')} resultNavigation>
            <Tabs.Trigger value='summary'>
              {t(isConfirmed ? 'meeting.result.tabs.confirmed' : 'meeting.result.tabs.summary')}
            </Tabs.Trigger>
            <Tabs.Trigger value='calendar'>
              {t('meeting.result.tabs.calendar')}
            </Tabs.Trigger>
            {displayedMeetingData.locationVote?.enabled && (
              <Tabs.Trigger value='location'>
                {t('meeting.result.tabs.location')}
              </Tabs.Trigger>
            )}
            <Tabs.Trigger value='participants'>
              {t('meeting.result.tabs.participants')} {displayedMeetingData.participants.length > 0 ? `(${displayedMeetingData.participants.length})` : ''}
            </Tabs.Trigger>
          </Tabs.List>
        </div>
        <div className={styles.ResultPanels}>
          <SummaryContent
            commentShortcut={commentShortcut}
            meetingData={meetingData}
            resultZone={resultZone}
            onMeetingUpdated={onMeetingUpdated}
            onOpenAvailability={openAvailability}
          />
          <CalendarContent
            key={meetingData.meeting.code}
            meetingData={displayedMeetingData}
            dates={dates}
            availableTimes={availableTimes}
            filter={calendarFilter}
            setFilter={setCalendarFilter}
            calendarRef={calendarRef}
            voteAction={!isConfirmed && <AvailabilityAction meetingData={meetingData} className={styles.CalendarVoteAction} />}
          />
          {displayedMeetingData.locationVote?.enabled && (
            <LocationContent locationVote={displayedMeetingData.locationVote} />
          )}
          <ParticipantsContent meetingData={meetingData} onOpenAvailability={openAvailability} />
        </div>
        {actions && (
          <div className={styles.ResultActions}>
            {myResponse && !isConfirmed && (
              <p className={styles.ResponseStatus} role='status'>
                {t(myResponse === 'NEEDS_RESPONSE'
                  ? 'meeting.unavailable.pending'
                  : meetingData.meeting.selectionType === 'TIME' ? 'meeting.unavailable.times' : 'meeting.unavailable.dates')}
              </p>
            )}
            {actions}
          </div>
        )}
        {comments && <div className={styles.ResultComments} hidden={activeTab !== 'summary'}>{comments}</div>}
      </div>
    </Tabs.Root>
  )
}

// 요약 탭 컴포넌트
function SummaryContent ({
  commentShortcut,
  meetingData,
  resultZone,
  onMeetingUpdated,
  onOpenAvailability,
}: {
  meetingData: get_meetings_$meetingCode_response['data']
  resultZone: string
  commentShortcut?: ReactNode
  onMeetingUpdated?: () => void
  onOpenAvailability: OpenAvailability
}) {
  const { t } = useTranslation()

  const locationVote = meetingData.locationVote

  const confirmedDate = meetingData.meeting.confirmedDate
  const confirmedAvailabilityTime = getConfirmedAvailabilityTime(meetingData.meeting)
  const confirmedBestSlot = confirmedDate
    ? meetingData.summary.bestSlots.find((slot) => {
        const [slotStart] = slot.time.split(' ~ ')
        return slot.date === confirmedDate && slotStart === confirmedAvailabilityTime
      })
    : undefined
  const confirmedSchedule = confirmedDate
    ? meetingData.schedule[confirmedDate]?.[confirmedAvailabilityTime]
    : undefined
  const attendance = confirmedAttendance(meetingData)
  const confirmedParticipants = attendance?.full ?? confirmedBestSlot?.participants ?? confirmedSchedule?.participants ?? []

  return (
    <Tabs.Content value='summary'>
      <div className={styles.AISummaryContainer}>
        {meetingData.meeting.confirmedDate && (
          <ConfirmedPlan commentShortcut={commentShortcut} data={meetingData} resultZone={resultZone} availableCount={confirmedParticipants.length} onMeetingUpdated={onMeetingUpdated}>
            <AttendanceGroups participants={meetingData.participants} selected={confirmedParticipants} partial={attendance?.partial} />
          </ConfirmedPlan>
        )}

        {!meetingData.meeting.confirmedDate && (
          <DecisionSummary
            commentShortcut={commentShortcut}
            data={meetingData}
            displayZone={resultZone}
            onOpenAvailability={onOpenAvailability}
          />
        )}

        {!confirmedDate && meetingData.meeting.online && <OnlineLink meeting={meetingData.meeting} refresh={onMeetingUpdated} />}
        {!confirmedDate && locationVote?.enabled && locationVote.locations.length > 0 && (
          <section className={styles.SummaryLocations}>
            <h2 className={styles.SummaryLocationTitle}>
              {t('meeting.result.summarySections.location')}
            </h2>
            <LocationResults locationVote={locationVote} />
          </section>
        )}
      </div>
    </Tabs.Content>
  )
}

// 참여자 모달 컴포넌트
function ParticipantsModal ({
  isOpen,
  onClose,
  date,
  time,
  participants,
  allParticipants,
  confirmed,
}: {
  isOpen: boolean
  onClose: () => void
  date: string
  time?: string
  participants: get_meetings_$meetingCode_response['data']['participants']
  allParticipants: Participants
  confirmed: boolean
}) {
  const locale = useStore($locale)
  const { t } = useTranslation()

  const returnFocus = useDialogReturnFocus()

  const formattedDate = date ? formatDate(date, locale) : ''

  return (
    <ParticipantDialog.Root open={isOpen} onOpenChange={(open) => { if (!open) onClose() }}>
      <ParticipantDialog.Portal>
        <ParticipantDialog.Overlay className={styles.ModalOverlay} />
        <ParticipantDialog.Content className={styles.ModalContent} aria-describedby={undefined} {...returnFocus}>
          <div className={styles.ModalHeader}>
            <ParticipantDialog.Title className={styles.ModalTitle}>
              <span>{formattedDate}</span>
              {time && <span className={styles.ModalTime}>{time}</span>}
            </ParticipantDialog.Title>
            <button type='button' className={styles.ModalCloseButton} onClick={onClose} aria-label={t('common.close')}>
              <HiX />
            </button>
          </div>
          <div className={styles.ModalBody}>
            <AttendanceGroups participants={allParticipants} selected={participants} confirmed={confirmed} />
            {allParticipants.length === 0 && <p className={styles.ModalEmptyText}>{t('meeting.participantsEmpty')}</p>}
          </div>
        </ParticipantDialog.Content>
      </ParticipantDialog.Portal>
    </ParticipantDialog.Root>
  )
}

function AvailabilityAction ({ meetingData, className = '' }: {
  meetingData: get_meetings_$meetingCode_response['data']
  className?: string
}) {
  const me = useStore($me)
  const { t } = useTranslation()
  const response = meetingData.participants.find(person => person.userId === me?.userId)?.availabilityResponse
  const hasSelection = response !== 'NEEDS_RESPONSE' && (response === 'NONE' || hasUserScheduleSelection(meetingData.schedule, me?.userId))
  const appearance = hasSelection ? 'secondary' : 'primary'

  return (
    <a href={`/meetings/${meetingData.meeting.code}/select/${meetingData.meeting.selectionType.toLowerCase()}`} className={`${styles.SummaryVoteAction} ${className}`} data-appearance={appearance}>
      <HiOutlinePencil aria-hidden='true' />
      {t(`meeting.result.buttons.${hasSelection ? 'editAvailability' : 'enterAvailability'}`)}
    </a>
  )
}

type CalendarFilter = { include: boolean, ids: Set<number> }
type OpenAvailability = (userId: number) => void

function CalendarContent ({
  meetingData, dates, availableTimes, voteAction, filter, setFilter, calendarRef,
}: {
  meetingData: get_meetings_$meetingCode_response['data']
  dates: dayjs.Dayjs[]
  availableTimes: string[]
  voteAction: ReactNode
  filter: CalendarFilter
  setFilter: (update: (previous: CalendarFilter) => CalendarFilter) => void
  calendarRef: Ref<HTMLDivElement>
}) {
  const { t } = useTranslation()
  // A shortcut selects only its recipient even if the live roster gains new participants.
  const selectedParticipants = useMemo(() => meetingData.participants.filter(person => filter.ids.has(person.userId) === filter.include), [meetingData.participants, filter])
  const selectedIds = useMemo(() => new Set(selectedParticipants.map(person => person.userId)), [selectedParticipants])
  const filteredSchedule = useMemo(() => getCalendarAvailability(meetingData.schedule, meetingData.meeting.availableDates, selectedIds, meetingData.meeting.selectionType), [meetingData.schedule, meetingData.meeting.availableDates, selectedIds, meetingData.meeting.selectionType])

  return (
    <Tabs.Content value='calendar' forceMount>
      <div className={styles.Calendar} ref={calendarRef} tabIndex={-1} role='group' aria-label={t('meeting.result.calendarTitle')}>
        {meetingData.meeting.selectionType === 'TIME'
          ? <DailyCalendarContent meetingData={meetingData} dates={dates} availableTimes={availableTimes} filteredSchedule={filteredSchedule} selectedParticipants={selectedParticipants} />
          : <MonthlyCalendarContent meetingData={meetingData} dates={dates} filteredSchedule={filteredSchedule} selectedParticipants={selectedParticipants} />}
        {voteAction}
        <CalendarParticipantFilter
          participants={meetingData.participants}
          selectedIds={selectedIds}
          hasAvailability={Object.keys(filteredSchedule).length > 0}
          selectionType={meetingData.meeting.selectionType}
          onToggle={userId => setFilter((previous) => {
            const ids = new Set(previous.ids)
            if (ids.has(userId)) ids.delete(userId)
            else ids.add(userId)
            return { ...previous, ids }
          })}
          onSelectAll={checked => setFilter(() => ({
            include: checked ? false : filter.include,
            ids: new Set(checked || filter.include ? [] : meetingData.participants.map(person => person.userId)),
          }))}
        />
      </div>
    </Tabs.Content>
  )
}

// 달력 탭 컴포넌트
function MonthlyCalendarContent ({
  meetingData,
  dates,
  filteredSchedule,
  selectedParticipants,
}: {
  meetingData: get_meetings_$meetingCode_response['data']
  dates: dayjs.Dayjs[]
  filteredSchedule: get_meetings_$meetingCode_response['data']['schedule']
  selectedParticipants: Participants
}) {
  const { t } = useTranslation()
  const [modalState, setModalState] = useState<{
    isOpen: boolean
    date: string
  }>({
    isOpen: false,
    date: '',
  })

  const closeModal = () => {
    setModalState({
      isOpen: false,
      date: '',
    })
  }

  const participants = useMemo(() => {
    if (!modalState.isOpen || !modalState.date) return []
    const scheduleForDate = meetingData.schedule[modalState.date]
    if (!scheduleForDate) return []
    const slotData = scheduleForDate['ALL_DAY']
    return slotData?.participants.filter(person => selectedParticipants.some(selected => selected.userId === person.userId)) || []
  }, [modalState, meetingData.schedule, selectedParticipants])

  const dateSchedule = useMemo(() => Object.fromEntries(
    Object.entries(filteredSchedule).flatMap(([date, slots]) => slots.ALL_DAY ? [[date, slots.ALL_DAY]] : []),
  ), [filteredSchedule])

  return (
    <>
      <div className={styles.CalendarHeading}>
        <p className={styles.Title}>{t('meeting.result.calendarTitle')}</p>
      </div>
      <Monthly
        mode='view'
        dates={[]}
        availableDates={dates}
        dateSchedule={dateSchedule}
        participantsCount={selectedParticipants.length}
        onDateClick={selectedParticipants.length > 0
          ? (date) => {
              setModalState({
                isOpen: true,
                date: date.format('YYYY-MM-DD'),
              })
            }
          : undefined}
      />
      <ParticipantsModal
        isOpen={modalState.isOpen}
        onClose={closeModal}
        date={modalState.date}
        participants={participants}
        allParticipants={selectedParticipants}
        confirmed={Boolean(meetingData.meeting.confirmedDate)}
      />
    </>
  )
}

function DailyCalendarContent ({
  meetingData,
  dates,
  filteredSchedule,
  selectedParticipants,
  availableTimes,
}: {
  meetingData: get_meetings_$meetingCode_response['data']
  dates: dayjs.Dayjs[]
  filteredSchedule: get_meetings_$meetingCode_response['data']['schedule']
  selectedParticipants: Participants
  availableTimes: string[]
}) {
  const { t, locale } = useTranslation()
  const [modalState, setModalState] = useState<{
    isOpen: boolean
    date: string
    time: string
  }>({
    isOpen: false,
    date: '',
    time: '',
  })

  const handleCellClick = (date: string, time: string) => {
    setModalState({
      isOpen: true,
      date,
      time,
    })
  }

  const closeModal = () => {
    setModalState({
      isOpen: false,
      date: '',
      time: '',
    })
  }

  const participants = useMemo(() => {
    if (!modalState.isOpen || !modalState.date || !modalState.time) return []
    const scheduleForDate = meetingData.schedule[modalState.date]
    if (!scheduleForDate) return []
    const slotData = scheduleForDate[modalState.time]
    return slotData?.participants.filter(person => selectedParticipants.some(selected => selected.userId === person.userId)) || []
  }, [modalState, meetingData.schedule, selectedParticipants])

  return (
    <>
      <Daily
        heading={t('meeting.result.calendarTitle')}
        timezone={meetingData.meeting.timezone}
        intervalMinutes={meetingData.meeting.intervalMinutes}
        availableDates={meetingData.meeting.availableDates}
        dates={dates}
        availableTimes={availableTimes}
        selections={{}}
        schedule={filteredSchedule}
        participantsCount={selectedParticipants.length}
        mode='view'
        onCellClick={selectedParticipants.length > 0 ? handleCellClick : undefined}
      />
      <ParticipantsModal
        isOpen={modalState.isOpen}
        onClose={closeModal}
        date={modalState.date}
        time={modalState.time ? formatTime(modalState.time, locale, '') : ''}
        participants={participants}
        allParticipants={selectedParticipants}
        confirmed={Boolean(meetingData.meeting.confirmedDate)}
      />
    </>
  )
}

type Participants = get_meetings_$meetingCode_response['data']['participants']

function ParticipantGroup ({
  label, participants, status, compact = false, onOpenAvailability, dateOnly,
}: {
  label: string
  participants: Participants
  status: string
  compact?: boolean
  onOpenAvailability?: OpenAvailability
  dateOnly?: boolean
}) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  if (participants.length === 0) return null
  const visible = expanded ? participants : participants.slice(0, 6)
  return (
    <section className={styles.ResponseGroup} data-response-group={status} aria-label={compact ? label : undefined}>
      {!compact && <h3 className={styles.ResponseGroupHeading}>{label}<span>{t('meeting.result.participantsCount', { count: participants.length })}</span></h3>}
      <ul className={styles.ResponsePeople}>
        {visible.map(person => (
          <li key={person.userId} className={styles.ParticipantItem}>
            {onOpenAvailability && person.availabilityResponse !== 'NEEDS_RESPONSE'
              ? <ParticipantAvailabilityButton person={person} dateOnly={dateOnly} onOpen={onOpenAvailability} />
              : (
                  <>
                    <Avatar src={person.profileImageUrl} name={person.username} size={32} />
                    <bdi className={styles.ParticipantName}>{person.username}</bdi>
                  </>
                )}
          </li>
        ))}
      </ul>
      {participants.length > 6 && (
        <button type='button' className={styles.ResponseLink} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
          {t(expanded ? 'meeting.unavailable.lessPeople' : 'meeting.unavailable.morePeople', { count: participants.length - 6 })}
        </button>
      )}
    </section>
  )
}

function AttendanceGroups ({
  participants, selected, partial, confirmed = false, compact = false, onOpenAvailability, dateOnly,
}: {
  participants: Participants
  selected: Participants
  partial?: Participants
  confirmed?: boolean
  compact?: boolean
  onOpenAvailability?: OpenAvailability
  dateOnly?: boolean
}) {
  const { t } = useTranslation()
  const selectedIds = new Set([...selected, ...partial ?? []].map(person => person.userId))
  const others = participants.filter(person => !selectedIds.has(person.userId))
  return (
    <div className={styles.ResponseGroups}>
      <ParticipantGroup status='available' label={t(partial ? 'meeting.confirmDialog.fullRange' : confirmed ? 'meeting.result.attendance.available' : 'meeting.unavailable.picked')} participants={selected} compact={compact} onOpenAvailability={onOpenAvailability} dateOnly={dateOnly} />
      {!!partial?.length && <ParticipantGroup status='other' label={t('meeting.confirmDialog.partialRange')} participants={partial} onOpenAvailability={onOpenAvailability} dateOnly={dateOnly} />}
      {confirmed
        ? <ParticipantGroup status='unavailable' label={t('meeting.result.attendance.unavailable')} participants={others} onOpenAvailability={onOpenAvailability} dateOnly={dateOnly} />
        : (
            <>
              <ParticipantGroup status='other' label={t('meeting.unavailable.otherSelection')} participants={others.filter(person => !person.availabilityResponse)} />
              <ParticipantGroup status='none' label={t('meeting.unavailable.noneStatus')} participants={others.filter(person => person.availabilityResponse === 'NONE')} />
              <ParticipantGroup status='pending' label={t('meeting.unavailable.pending')} participants={others.filter(person => person.availabilityResponse === 'NEEDS_RESPONSE')} />
            </>
          )}
    </div>
  )
}

function ParticipantsContent ({ meetingData, onOpenAvailability }: {
  meetingData: get_meetings_$meetingCode_response['data']
  onOpenAvailability: OpenAvailability
}) {
  const { t } = useTranslation()
  const { participants, meeting } = meetingData
  const shortcut = { onOpenAvailability, dateOnly: meeting.selectionType === 'ALL_DAY' }
  const confirmed = Boolean(meeting.confirmedDate)
  const selectedParticipants = participants.filter(person => !person.availabilityResponse)
  const otherResponses = participants.filter(person => person.availabilityResponse)
  const confirmedTime = getConfirmedAvailabilityTime(meeting)
  const attendance = confirmedAttendance(meetingData)
  const confirmedParticipants = attendance?.full ?? (meeting.confirmedDate
    ? meetingData.summary.bestSlots.find(slot => slot.date === meeting.confirmedDate && slot.time.split(' ~ ')[0] === confirmedTime)?.participants
    ?? meetingData.schedule[meeting.confirmedDate]?.[confirmedTime]?.participants ?? []
    : [])
  return (
    <Tabs.Content value='participants'>
      <div className={styles.Card}>
        <div className={`${styles.Summary} ${styles.ParticipantsSummary}`}>
          <div className={styles.ParticipantsHeading}>
            <h2 className={styles.Title}>{t('meeting.unavailable.respondents')}</h2>
            <p className={styles.DetailText}>{t('meeting.result.participantsCount', { count: participants.length })}</p>
          </div>
          {confirmed && <p className={styles.ResponseBasis}>{t('meeting.unavailable.basis')}</p>}
          {participants.length === 0
            ? <p className={styles.DetailText}>{t('meeting.participantsEmpty')}</p>
            : confirmed
              ? <AttendanceGroups participants={participants} selected={confirmedParticipants} partial={attendance?.partial} confirmed {...shortcut} />
              : (
                  <div className={styles.ResponseGroups}>
                    <ParticipantGroup status='selected' label={t('meeting.unavailable.selected')} participants={selectedParticipants} compact={otherResponses.length === 0} {...shortcut} />
                    <ParticipantGroup status='none' label={t('meeting.unavailable.noneStatus')} participants={otherResponses} {...shortcut} />
                  </div>
                )}
        </div>
      </div>
    </Tabs.Content>
  )
}

function LocationContent ({ locationVote }: { locationVote: LocationVoteInfo }) {
  const { t } = useTranslation()

  return (
    <Tabs.Content value='location'>
      <div className={styles.LocationTab}>
        <h2 className={styles.SummaryLocationTitle}>{t('locationVote.title')}</h2>
        <LocationResults locationVote={locationVote} />
      </div>
    </Tabs.Content>
  )
}

function LocationResults ({ locationVote }: { locationVote: LocationVoteInfo }) {
  const { t } = useTranslation()
  const sortedLocations = [...locationVote.locations].sort((a, b) => b.voteCount - a.voteCount)

  return (
    <>
      {locationVote.confirmedLocation && (
        <div className={styles.ConfirmedLocationBanner}>
          {t('locationVote.confirmedLocation')}: <strong>{locationVote.confirmedLocation.name}</strong>
        </div>
      )}
      <ul className={`${disclosureStyles.List} ${disclosureStyles.Group}`}>
        {sortedLocations.map((location) => {
          const hasVoters = location.voters.length > 0
          const heading = (
            <>
              <span className={`${disclosureStyles.Primary} ${styles.LocationName}`}>
                <bdi>{location.name}</bdi>
                {locationVote.confirmedLocation?.id === location.id && (
                  <span className={styles.ConfirmedBadge}>{t('locationVote.confirmed')}</span>
                )}
              </span>
              <span className={disclosureStyles.Secondary}>
                {t('meeting.result.voteCount', { count: location.voteCount, percentage: location.percentage })}
              </span>
            </>
          )

          return (
            <li key={location.id}>
              {hasVoters
                ? (
                    <details>
                      <summary className={disclosureStyles.Toggle}>
                        {heading}
                        <HiChevronDown className={disclosureStyles.Chevron} aria-hidden='true' />
                      </summary>
                      <ResultPeople people={location.voters} label={t('locationVote.voters')} inDetails />
                    </details>
                  )
                : <div className={disclosureStyles.Row}>{heading}</div>}
            </li>
          )
        })}
      </ul>
    </>
  )
}
