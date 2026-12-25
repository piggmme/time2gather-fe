import CreateFlowActions from './CreateFlowActions'
import dayjs from 'dayjs'
import SelectedDates from './SelectedDates'
import { trackAnalyticsEvent } from '../../utils/analytics'
import Monthly from '../Monthly/Monthly'
import styles from './CreateMeeting.module.scss'
import { navigate, navigateBack } from '../../utils/navigation'
import Button from '../Button/Button'
import useSelectedDates from './useSelectedDates'
import { useSearchParam } from 'react-use'
import { useTranslation } from '../../hooks/useTranslation'
import { type post_meetings_body } from '../../services/meetings'

export default function DatesStep () {
  const [selectedDates, setSelectedDates] = useSelectedDates()
  const title = useSearchParam('title')
  const meetingTypeParam = useSearchParam('meetingType') as post_meetings_body['selectionType'] || 'ALL_DAY'
  const { t, locale } = useTranslation()

  return (
    <>
      <h1 className={styles.title}>{t('createMeeting.datesStep.heading')}</h1>
      <div className={styles.monthlyContainer}>
        <Monthly dates={selectedDates} setDates={setSelectedDates} />
      </div>
      {selectedDates.length === 0
        ? (
            <Button
              type='button'
              data-next-week
              onClick={() => {
                const today = dayjs()
                setSelectedDates(Array.from({ length: 7 }, (_, index) => today.add(index + 1, 'day')))
                trackAnalyticsEvent('meeting_week_selected')
              }}
            >
              {t('growth.week')}
            </Button>
          )
        : <SelectedDates dates={selectedDates} locale={locale} />}
      <CreateFlowActions>
        <Button
          buttonType='ghost'
          onClick={() => {
            return navigateBack(`/meetings/create?step=title&meetingType=${meetingTypeParam}&title=${encodeURIComponent(title ?? '')}`)
          }}
        >
          {t('common.previous')}
        </Button>
        {meetingTypeParam === 'TIME' && (
          <Button
            buttonType='primary'
            disabled={selectedDates.length === 0}
            onClick={() => {
              if (selectedDates.length === 0) return

              const dateStrings = selectedDates.map(date => date.format('YYYY-MM-DD'))
              const newUrl = `/meetings/create?step=timeRange&meetingType=${meetingTypeParam}&dates=${dateStrings.join(',')}&title=${encodeURIComponent(title ?? '')}`
              return navigate(newUrl)
            }}
          >
            {t('common.next')}
          </Button>
        )}
        {meetingTypeParam === 'ALL_DAY' && (
          <Button
            buttonType='primary'
            disabled={selectedDates.length === 0}
            onClick={() => {
              if (selectedDates.length === 0) return

              const dateStrings = selectedDates.map(date => date.format('YYYY-MM-DD'))
              const newUrl = `/meetings/create?step=location&meetingType=${meetingTypeParam}&dates=${dateStrings.join(',')}&title=${encodeURIComponent(title as string)}`
              return navigate(newUrl)
            }}
          >
            {t('common.next')}
          </Button>
        )}
      </CreateFlowActions>
    </>
  )
}
