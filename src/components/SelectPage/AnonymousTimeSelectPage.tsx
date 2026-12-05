import { trackMeetingResponseSaved } from '../../utils/meetingAnalytics'
import UnavailableOption from './UnavailableOption'
import { useUnavailableResponse } from '../../hooks/useUnavailableResponse'
import { useMeetingName } from '../../hooks/useMeetingName'
import MeetingNameField from '../MeetingIdentity/MeetingNameField'
import { useStepScrollRestoration } from '../../hooks/useStepScrollRestoration'
import Daily from '../daily/Daily'
import PersonalCalendar, { usePersonalCalendar } from '../PersonalCalendar/PersonalCalendar'
import dayjs from 'dayjs'
import { useTranslation } from '../../hooks/useTranslation'
import styles from './SelectPage.module.scss'
import { useEffect, useRef, useState, useMemo } from 'react'
import Button from '../Button/Button'
import { meetings, type get_meetings_$meetingCode_response } from '../../services/meetings'
import { useStore } from '@nanostores/react'
import { $me } from '../../stores/me'
import { navigateBack } from '../../utils/navigation'
import { showCautionToast, showDefaultToast } from '../../stores/toast'
import Input from '../Input/Input'
import { auth } from '../../services/auth'
import LocationVoteSection, { type LocationSelectionStatus } from './LocationVoteSection'
import { getOtherParticipantCount } from '../../utils/participantCount'
import { useAnonymousMeetingData } from '../../hooks/useAnonymousMeetingData'

export default function AnonymousTimeSelectPage (
  {
    meetingCode, initialData, calendarClientId, icloudEnabled, icloudKeepAvailable,
  }:
  {
    meetingCode: string
    initialData: get_meetings_$meetingCode_response['data']
    calendarClientId?: string
    icloudEnabled?: boolean
    icloudKeepAvailable?: boolean
  },
) {
  const { t } = useTranslation()
  const { data, status, retry } = useAnonymousMeetingData(meetingCode, initialData)

  if (status === 'checking' || status === 'loading') {
    return <p className={styles.anonymousMeetingState} role='status'>{t('common.loading')}</p>
  }

  if (status === 'error') {
    return (
      <div className={styles.anonymousLoginForm} role='alert'>
        <p>{t('common.error')}</p>
        <Button buttonType='secondary' onClick={retry}>{t('locationVote.retry')}</Button>
      </div>
    )
  }

  if (status === 'login') return <AnonymousLoginForm />
  if (!data) return null

  return <TimeSelectForm data={data} meetingCode={meetingCode} calendarClientId={calendarClientId} icloudEnabled={icloudEnabled} icloudKeepAvailable={icloudKeepAvailable} />
}

function AnonymousLoginForm () {
  const { t } = useTranslation()
  const [username, setUsername] = useState<string>('')

  return (
    <div className={styles.anonymousLoginForm}>
      <p>{t('meeting.anonymous.description')}</p>
      <Input
        type='text'
        dir='auto'
        autoComplete='nickname'
        maxLength={30}
        aria-label={t('meeting.anonymous.usernamePlaceholder')}
        placeholder={t('meeting.anonymous.usernamePlaceholder')}
        value={username}
        onChange={e => setUsername(e.target.value)}
      />
      <Button
        buttonType='primary'
        disabled={!username.trim()}
        onClick={async () => {
          await auth.anonymous.post(username.trim())
          const response = await auth.me.get()
          if (response.data) {
            $me.set(response.data)
          }
        }}
      >
        {t('meeting.anonymous.anonymousLogin')}
      </Button>
    </div>
  )
}

function TimeSelectForm ({
  data,
  meetingCode,
  calendarClientId,
  icloudEnabled,
  icloudKeepAvailable,
}: {
  data: get_meetings_$meetingCode_response['data']
  meetingCode: string
  calendarClientId?: string
  icloudEnabled?: boolean
  icloudKeepAvailable?: boolean
}) {
  const { t } = useTranslation()
  const identity = useMeetingName(meetingCode)
  const responseSaved = useRef(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<string>('100svh')
  const [selections, setSelections] = useState<{ [date: string]: string[] }>({})
  const [selectedLocationIds, setSelectedLocationIds] = useState<string[]>([])
  const [locationStatus, setLocationStatus] = useState<LocationSelectionStatus>(data.locationVote?.enabled ? 'loading' : 'ready')
  const [step, setStep] = useState<'schedule' | 'location'>('schedule')
  const locationVote = data.locationVote?.enabled ? data.locationVote : null
  const personalCalendar = usePersonalCalendar(
    calendarClientId, data.meeting.availableDates, data.meeting.timezone ?? 'UTC', data.meeting.intervalMinutes ?? 60, icloudEnabled, icloudKeepAvailable,
  )
  const isLocationStep = step === 'location'

  useEffect(() => {
    if (containerRef.current) {
      // containerRef 의 왼쪽 상단 모서리 위치 계산
      const leftTop = containerRef.current.getBoundingClientRect()
      setHeight(`calc(100svh - ${leftTop.top}px - 30px - 60px)`)
    }
  }, [])

  const me = useStore($me)
  const dates = Object.keys(data.meeting.availableDates)
  const dateList = dates.map(date => dayjs(date)).sort((a, b) => a.diff(b))
  const availableTimes = Object.values(data.meeting.availableDates)[0] || []
  const responseStatus = me ? data.participants.find(person => person.userId === me.userId)?.availabilityResponse : undefined
  const none = useUnavailableResponse(responseStatus ?? undefined, selections, setSelections, () => ({}))
  const participantCount = getOtherParticipantCount(
    data.participants,
    me?.userId,
    data.summary.totalParticipants,
  )

  // schedule에서 내가 선택한 날짜와 시간대를 selections의 초기값으로 설정
  useEffect(function initializeSelections () {
    if (!me || !data.schedule) return

    const initialSelections: { [date: string]: string[] } = {}

    for (const [date, timeSlots] of Object.entries(data.schedule)) {
      const selectedTimes: string[] = []

      for (const [time, slot] of Object.entries(timeSlots)) {
        const isMeIncluded = slot.participants.some(p => p.userId === me.userId)
        if (isMeIncluded) {
          selectedTimes.push(time)
        }
      }

      if (selectedTimes.length > 0) {
        initialSelections[date] = selectedTimes
      }
    }

    setSelections(initialSelections)
  }, [me, data.schedule])

  // schedule에서 자신이 포함된 경우 count를 1 낮춤
  const schedule = useMemo(() => {
    if (!me) return undefined

    const processedSchedule: typeof data.schedule = {}
    for (const [date, timeSlots] of Object.entries(data.schedule)) {
      processedSchedule[date] = {}
      for (const [time, slot] of Object.entries(timeSlots)) {
        const isMeIncluded = slot.participants.some(p => p.userId === me.userId)
        processedSchedule[date][time] = {
          ...slot,
          count: isMeIncluded ? Math.max(0, slot.count - 1) : slot.count,
        }
      }
    }
    return processedSchedule
  }, [data.schedule, me])

  const hasTimeSelections = Object.values(selections).some(times => times.length > 0)

  const moveToStep = useStepScrollRestoration(step, setStep)

  const handleCancel = () => {
    return navigateBack(`/meetings/${meetingCode}`)
  }

  const handleSubmit = async () => {
    try {
      await identity.save()
      const timeSelectionsPromise = none.unavailable
        ? meetings.$meetingCode.unavailable(meetingCode, Object.keys(data.meeting.availableDates))
        : meetings.$meetingCode.selections.put(meetingCode, {
            selections: Object.entries(selections).filter(([, times]) => times.length > 0).map(([date, times]) => ({
              date,
              type: 'TIME',
              times,
            })),
          })
      const locationSelectionsPromise = !none.unavailable && locationVote && locationStatus === 'ready'
        ? meetings.$meetingCode.locationSelections.put(meetingCode, { locationIds: selectedLocationIds })
        : Promise.resolve()

      await Promise.all([timeSelectionsPromise, locationSelectionsPromise])
      trackMeetingResponseSaved(data, me?.userId, none.unavailable, responseSaved.current)
      responseSaved.current = true
      setTimeout(() => {
        showDefaultToast({
          message: t('meeting.resultSaved'),
          duration: 3000,
        })
      }, 500)
      await navigateBack(`/meetings/${meetingCode}`)
    } catch (error) {
      const errorResponse = error as { response?: { data?: { messageKey?: string } } }
      if (errorResponse.response?.data?.messageKey === 'error.meeting.already.confirmed') {
        showCautionToast({ message: t('meeting.alreadyConfirmedError'), duration: 4000 })
        await navigateBack(`/meetings/${meetingCode}`)
      } else {
        showDefaultToast({ message: t('common.error'), duration: 3000 })
      }
    }
  }

  return (
    <div>
      <div hidden={isLocationStep}>
        <MeetingNameField identity={identity} />
        <div className={styles.selectedDatesInfo}>
          <span>{t('meeting.anonymous.votingAsCompact', { username: identity.name })}</span>
          <span className={styles.metaDivider} aria-hidden='true'>·</span>
          <span>{t('meeting.participantsCountCompact', { count: participantCount })}</span>
        </div>
        <div
          className={`${styles.container} ${styles.timeSelectionContainer}`}
          ref={containerRef}
        >
          <Daily
            className={styles.timeSelectionCalendar}
            timezone={data.meeting.timezone}
            intervalMinutes={data.meeting.intervalMinutes}
            dates={dateList}
            availableTimes={availableTimes}
            availableDates={data.meeting.availableDates}
            height={height}
            selections={selections}
            setSelections={none.select}
            schedule={schedule}
            personalEvents={personalCalendar.eventSlots}
            calendarAction={personalCalendar.enabled && <PersonalCalendar calendar={personalCalendar} />}
            participantsCount={participantCount}
          />
        </div>
      </div>

      {!isLocationStep && (
        <UnavailableOption
          checked={none.unavailable}
          onChange={none.toggle}
          time={true}
        />
      )}

      {locationVote && (
        <div className={styles.locationStep} hidden={!isLocationStep}>
          <LocationVoteSection
            meetingCode={meetingCode}
            locations={locationVote.locations}
            confirmedLocation={locationVote.confirmedLocation}
            onSelectionsChange={setSelectedLocationIds}
            onStatusChange={setLocationStatus}
          />
        </div>
      )}
      <div className={`${styles.buttonContainer} ${!isLocationStep ? styles.timeSelectionActions : ''}`}>
        <Button
          buttonType='ghost'
          onClick={() => {
            if (isLocationStep) return moveToStep('schedule')
            return handleCancel()
          }}
        >
          {t(isLocationStep ? 'common.previous' : 'common.cancel')}
        </Button>
        <Button
          buttonType='primary'
          disabled={!identity.ready || !identity.name.trim() || (!hasTimeSelections && !none.unavailable) || (isLocationStep && locationStatus === 'loading')}
          onClick={() => {
            if (locationVote && !isLocationStep && !none.unavailable) {
              return moveToStep('location')
            }
            return handleSubmit()
          }}
        >
          {t(locationVote && !isLocationStep && !none.unavailable ? 'common.next' : 'common.submit')}
        </Button>
      </div>
    </div>
  )
}
