import { useStore } from '@nanostores/react'
import { $me } from '../../stores/me'
import { meetingProfileChanged } from '../../services/meetingProfile'
import Button from '../Button/Button'
import Comments from '../Comments/Comments'
import { useTranslation } from '../../hooks/useTranslation'
import commentStyles from '../Comments/Comments.module.scss'
import { HiOutlineChatAlt2 } from 'react-icons/hi'
import TimezoneNotice from '../Timezone/TimezoneNotice'
import { useCallback, useEffect, useRef, useState } from 'react'
import { meetings, type get_meetings_$meetingCode_response } from '../../services/meetings'
import type { CreatorShareLabels } from '../../utils/share'
import ResultButtons from './ResultButtons'
import ResultContent from './ResultContent'
import styles from './MeetingLiveView.module.scss'
import { trackMeetingCodeOpened } from '../../utils/analytics'
import { watchMeetingVersion } from '../../utils/meetingSignals'

type MeetingData = get_meetings_$meetingCode_response['data']

export default function MeetingLiveView ({ initialData, shareLabels }: { initialData: MeetingData, shareLabels: CreatorShareLabels | null }) {
  const { t, locale } = useTranslation()
  const [commentCount, setCommentCount] = useState(0)
  const [activeTab, setActiveTab] = useState('summary')
  const onCommentSummary = useCallback((count: number) => setCommentCount(count), [])
  const [meetingData, setMeetingData] = useState(initialData)
  const latestSnapshotRef = useRef(JSON.stringify(initialData))
  const pendingRefreshRef = useRef<Promise<void> | null>(null)
  const refreshQueuedRef = useRef(false)
  const versionRef = useRef(initialData.meetingVersion)
  const currentCodeRef = useRef(initialData.meeting.code)
  currentCodeRef.current = initialData.meeting.code
  const isMountedRef = useRef(true)

  useEffect(() => {
    trackMeetingCodeOpened(initialData.meeting.code)
  }, [initialData.meeting.code])

  const refreshMeeting = useCallback(() => {
    refreshQueuedRef.current = true
    pendingRefreshRef.current ??= Promise.resolve().then(async () => {
      const code = initialData.meeting.code
      do {
        refreshQueuedRef.current = false
        if (!isMountedRef.current || currentCodeRef.current !== code) return
        try {
          const response = await meetings.$meetingCode.get(code, {
            live: true,
            suppressErrorToast: true,
          })
          if (!isMountedRef.current || currentCodeRef.current !== code) return

          versionRef.current = response.data.meetingVersion
          const nextSnapshot = JSON.stringify(response.data)
          if (nextSnapshot !== latestSnapshotRef.current) {
            latestSnapshotRef.current = nextSnapshot
            setMeetingData(response.data)
          }
        } catch (error) {
          if (!refreshQueuedRef.current) throw error
        }
      } while (refreshQueuedRef.current)
    }).finally(() => { pendingRefreshRef.current = null })
    return pendingRefreshRef.current
  }, [initialData.meeting.code])

  useEffect(() => {
    isMountedRef.current = true
    const unwatch = watchMeetingVersion(initialData.meeting.code, () => versionRef.current, refreshMeeting)
    return () => {
      isMountedRef.current = false
      unwatch()
    }
  }, [initialData.meeting.code, refreshMeeting])

  const requestRefresh = useCallback(() => {
    void refreshMeeting().catch(() => {})
  }, [refreshMeeting])

  // The shared server-rendered snapshot never contains an unconfirmed link.
  const viewer = useStore($me)
  const privateLink = initialData.meeting.online && !initialData.meeting.confirmedDate
    && viewer?.userId === initialData.meeting.host.id
  useEffect(() => {
    if (privateLink) requestRefresh()
  }, [privateLink, requestRefresh])

  useEffect(() => {
    const changed = (event: Event) => {
      if ((event as CustomEvent<{ code: string }>).detail.code === initialData.meeting.code) requestRefresh()
    }
    window.addEventListener(meetingProfileChanged, changed)
    return () => window.removeEventListener(meetingProfileChanged, changed)
  }, [initialData.meeting.code, requestRefresh])

  useEffect(() => {
    const name = document.querySelector('[data-meeting-host-name]')
    if (name) name.textContent = meetingData.meeting.host.username
  }, [meetingData.meeting.host.username])

  return (
    <div className={styles.LiveView}>
      {meetingData.meeting.selectionType === 'ALL_DAY' && <TimezoneNotice zone={meetingData.meeting.timezone} dateOnly={!meetingData.meeting.confirmedTime || meetingData.meeting.confirmedTime === 'ALL_DAY'} />}
      <ResultContent
        meetingData={meetingData}
        onMeetingUpdated={requestRefresh}
        onTabChange={setActiveTab}
        commentShortcut={commentCount > 0 && (
          <a className={commentStyles.shortcut} href='#comments'>
            <HiOutlineChatAlt2 size={18} aria-hidden='true' />
            <span>{t('comments.title')} ({commentCount})</span>
          </a>
        )}
        comments={<Comments code={meetingData.meeting.code} onSummary={onCommentSummary} />}
        actions={<ResultButtons data={meetingData} shareLabels={shareLabels} onMeetingUpdated={requestRefresh} summaryTab={activeTab === 'summary'} />}
      />
      <div className={styles.NextPoll}>
        <Button as='a' data-next-poll href={`/meetings/create?lang=${locale}&meetingType=${meetingData.meeting.selectionType}&from=result`}>
          {t('growth.next')}
        </Button>
      </div>
    </div>
  )
}
