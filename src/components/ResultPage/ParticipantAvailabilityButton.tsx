import { HiOutlineCalendar } from 'react-icons/hi'
import { useTranslation } from '../../hooks/useTranslation'
import type { get_meetings_$meetingCode_response } from '../../services/meetings'
import Avatar from '../Avatar/Avatar'
import styles from './ParticipantAvailabilityButton.module.scss'

export default function ParticipantAvailabilityButton ({ person, dateOnly, onOpen }: {
  person: get_meetings_$meetingCode_response['data']['participants'][number]
  dateOnly?: boolean
  onOpen: (userId: number) => void
}) {
  const { t } = useTranslation()
  return (
    <button type='button' className={styles.Person} onClick={() => onOpen(person.userId)}>
      <span className={styles.Profile}>
        <span aria-hidden='true'><Avatar src={person.profileImageUrl} name={person.username} size={32} /></span>
        <bdi>{person.username}</bdi>
      </span>
      <span className={styles.Action}>
        {t(dateOnly ? 'meeting.result.calendarFilter.openPersonDates' : 'meeting.result.calendarFilter.openPerson')}
        <HiOutlineCalendar aria-hidden='true' />
      </span>
    </button>
  )
}
