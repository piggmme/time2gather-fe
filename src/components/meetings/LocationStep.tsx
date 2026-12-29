import { OnlineField, parseOnlineLink } from './OnlineLink'
import CreateFlowActions from './CreateFlowActions'
import { trackAnalyticsEvent } from '../../utils/analytics'
import { usePageState } from '../../hooks/usePageState'
import { $creationTimeZone, clearCreationTimeZone } from '../../stores/timezone'
import { inspectWallTime, isTimeZone } from '../../utils/timezone'
import { showCautionToast } from '../../stores/toast'
import { useEffect, useState } from 'react'
import styles from './CreateMeeting.module.scss'
import Button from '../Button/Button'
import { navigate, navigateBack } from '../../utils/navigation'
import { useSearchParam } from 'react-use'
import Input from '../Input/Input'
import { useTranslation } from '../../hooks/useTranslation'
import { meetings, type post_meetings_body } from '../../services/meetings'
import useSelectedDates from './useSelectedDates'
import { convertTo24Hour, getCreationTimeSlots } from '../../utils/time'
import type { AmPm } from '../../utils/time'
import { useStore } from '@nanostores/react'
import { $me } from '../../stores/me'
import { auth } from '../../services/auth'
import { PlusIcon } from '@radix-ui/react-icons'

const MAX_LOCATIONS = 5
const MIN_LOCATIONS = 2

export default function LocationStep () {
  const [mode, setMode] = usePageState<'schedule' | 'places' | 'online'>('meetingMode', 'schedule')
  const [link, setLink] = useState('')
  const locationVoteEnabled = mode === 'places'
  const online = mode === 'online'
  const [locations, setLocations] = usePageState<string[]>('locations', ['', ''])
  const [isSubmitting, setIsSubmitting] = useState(false)
  const timezone = useStore($creationTimeZone)
  const me = useStore($me)
  const [hostName, setHostName] = usePageState('hostName', me && me.username.length <= 30 ? me.username : '')

  useEffect(() => {
    if (me && !hostName && me.username.length <= 30) setHostName(me.username)
  }, [me?.userId])

  const [selectedDates] = useSelectedDates()
  const title = useSearchParam('title')
  const meetingTypeParam = useSearchParam('meetingType') as post_meetings_body['selectionType']
  const startTime12Param = useSearchParam('startTime12')
  const endTime12Param = useSearchParam('endTime12')
  const startAmPmParam = useSearchParam('startAmPm') as AmPm
  const endAmPmParam = useSearchParam('endAmPm') as AmPm
  const intervalParam = useSearchParam('intervalMinutes')
  const intervalMinutes = intervalParam === '30' ? 30 : 60
  const { t } = useTranslation()

  const validLocations = locations.filter(loc => loc.trim() !== '')
  const hasIdentity = hostName.trim().length > 0 && hostName.length <= 30
  const canSubmit = hasIdentity && (!online || !link.trim() || !!parseOnlineLink(link)) && (!locationVoteEnabled || validLocations.length >= MIN_LOCATIONS)

  const handleAddLocation = () => {
    if (locations.length < MAX_LOCATIONS) {
      setLocations([...locations, ''])
    }
  }

  const handleRemoveLocation = (index: number) => {
    if (locations.length > MIN_LOCATIONS) {
      setLocations(locations.filter((_, i) => i !== index))
    }
  }

  const handleLocationChange = (index: number, value: string) => {
    const newLocations = [...locations]
    newLocations[index] = value
    setLocations(newLocations)
  }

  const buildAvailableDates = () => {
    if (meetingTypeParam === 'ALL_DAY') {
      return selectedDates.reduce((acc, d) => {
        acc[d.format('YYYY-MM-DD')] = null
        return acc
      }, {} as { [date: string]: null })
    } else {
      const startTime24 = convertTo24Hour(startTime12Param || '9:00', startAmPmParam || 'AM')
      const endTime24 = convertTo24Hour(endTime12Param || '10:00', endAmPmParam || 'PM')
      return selectedDates.reduce((acc, d) => {
        acc[d.format('YYYY-MM-DD')] = getCreationTimeSlots(startTime24, endTime24, intervalMinutes)
        return acc
      }, {} as { [date: string]: string[] })
    }
  }

  const handleSubmit = async () => {
    if (isSubmitting || !canSubmit) return
    if (!isTimeZone(timezone)) {
      showCautionToast({ message: t('timezone.invalid') })
      return
    }
    const availableDates = buildAvailableDates()
    for (const [date, times] of Object.entries(availableDates)) {
      for (const time of times ?? []) {
        const result = inspectWallTime(date, time, timezone)
        if (result.status !== 'valid') {
          showCautionToast({ message: `${date} ${time}: ${t(result.status === 'gap' ? 'timezone.gap' : result.status === 'overlap' ? 'timezone.overlap' : 'timezone.invalid')}` })
          return
        }
      }
    }
    setIsSubmitting(true)

    try {
      if (!me) {
        const response = await auth.anonymous.post(hostName.trim())
        $me.set({
          userId: response.data.userId,
          username: response.data.username,
          provider: 'ANONYMOUS',
          role: 'USER',
        })
      }

      const body: post_meetings_body = {
        hostName: hostName.trim(),
        title: title as string,
        timezone,
        selectionType: meetingTypeParam,
        availableDates,
        ...(meetingTypeParam === 'TIME' ? { intervalMinutes } : {}),
      }

      if (locationVoteEnabled && validLocations.length >= MIN_LOCATIONS) {
        body.locationVoteEnabled = true
        body.locations = validLocations
      }

      if (online) {
        body.online = true
        body.onlineUrl = parseOnlineLink(link)?.href
      }
      const response = await meetings.post(body)
      if (response.success) {
        trackAnalyticsEvent('meeting_created', {
          selection_type: meetingTypeParam,
          actor_role: 'host',
          location_vote_enabled: !!body.locationVoteEnabled,
        })
        clearCreationTimeZone()
        await navigate(`/meetings/${response.data.meetingCode}`, { history: 'replace' })
      } else {
        console.error(response.message)
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleBack = () => {
    const dateStrings = selectedDates.map(date => date.format('YYYY-MM-DD')).join(',')
    if (meetingTypeParam === 'TIME') {
      const timeParams = `&intervalMinutes=${intervalMinutes}&startTime12=${startTime12Param}&endTime12=${endTime12Param}&startAmPm=${startAmPmParam}&endAmPm=${endAmPmParam}`
      return navigateBack(`/meetings/create?step=timeRange&meetingType=${meetingTypeParam}&dates=${dateStrings}&title=${encodeURIComponent(title ?? '')}${timeParams}`)
    } else {
      return navigateBack(`/meetings/create?step=dates&meetingType=${meetingTypeParam}&dates=${dateStrings}&title=${encodeURIComponent(title ?? '')}`)
    }
  }

  return (
    <>
      <h1 className={styles.title}>{t('createMeeting.locationStep.heading')}</h1>

      <section className={styles.formSection} aria-labelledby='creator-section-title'>
        <div className={styles.sectionHeader}>
          <div className={styles.sectionHeading}>
            <h3 id='creator-section-title'>{t('createMeeting.locationStep.creatorHeading')}</h3>
            <span className={styles.requiredBadge}>{t('createMeeting.locationStep.requiredLabel')}</span>
          </div>
          <p>{t('createMeeting.locationStep.creatorDescription')}</p>
        </div>

        <div className={styles.identityField}>
          <label htmlFor='meeting-host-name'>{t('createMeeting.locationStep.usernameLabel')}</label>
          <Input
            id='meeting-host-name'
            type='text'
            autoComplete='nickname'
            maxLength={30}
            placeholder={t('createMeeting.locationStep.usernamePlaceholder')}
            value={hostName}
            onChange={e => setHostName(e.target.value)}
          />
        </div>
      </section>

      <section className={styles.formSection} aria-labelledby='location-section-title'>
        <div className={styles.sectionHeader}>
          <div className={styles.sectionHeading}>
            <h3 id='location-section-title'>{t('online.where')}</h3>
            <span className={styles.optionalBadge}>{t('createMeeting.locationStep.optionalLabel')}</span>
          </div>
        </div>

        <div className={styles.modes} role='radiogroup' aria-labelledby='location-section-title'>
          {(['schedule', 'places', 'online'] as const).map(option => (
            <label className={styles.locationToggleContainer} key={option}>
              <span className={styles.locationToggle}>
                <input type='radio' name='meeting-mode' value={option} checked={mode === option} onChange={() => setMode(option)} />
                <span className={styles.locationToggleLabel}>
                  {t(option === 'online' ? 'online.meet' : option === 'places' ? 'online.places' : 'online.schedule')}
                </span>
              </span>
            </label>
          ))}
        </div>
        {online && <OnlineField value={link} onChange={setLink} />}

        {locationVoteEnabled && (
          <div className={styles.locationInputsContainer}>
            {locations.map((location, index) => (
              <div key={index} className={styles.locationInputRow}>
                <Input
                  placeholder={t('createMeeting.locationStep.locationPlaceholder')}
                  value={location}
                  onChange={e => handleLocationChange(index, e.target.value)}
                />
                {locations.length > MIN_LOCATIONS && (
                  <button
                    type='button'
                    className={styles.locationRemoveButton}
                    onClick={() => handleRemoveLocation(index)}
                    aria-label={t('createMeeting.locationStep.removeLocation')}
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}

            {locations.length < MAX_LOCATIONS && (
              <button
                type='button'
                className={styles.locationAddButton}
                onClick={handleAddLocation}
              >
                <PlusIcon aria-hidden='true' />
                <span>{t('createMeeting.locationStep.addLocation')}</span>
              </button>
            )}

            {validLocations.length < MIN_LOCATIONS && (
              <p className={styles.locationWarning}>
                {t('createMeeting.locationStep.minLocationsWarning')}
              </p>
            )}
          </div>
        )}
      </section>

      <CreateFlowActions>
        <Button buttonType='ghost' onClick={handleBack}>
          {t('common.previous')}
        </Button>
        <Button
          buttonType='primary'
          disabled={!canSubmit || isSubmitting}
          onClick={handleSubmit}
        >
          {isSubmitting
            ? t('createMeeting.locationStep.creatingButton')
            : t('createMeeting.locationStep.createButton')}
        </Button>
      </CreateFlowActions>
    </>
  )
}
