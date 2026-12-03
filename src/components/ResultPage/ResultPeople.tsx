import type { get_meetings_$meetingCode_response } from '../../services/meetings'
import ParticipantAvailabilityButton from './ParticipantAvailabilityButton'
import Avatar from '../Avatar/Avatar'
import styles from './ResultPeople.module.scss'

type Participants = get_meetings_$meetingCode_response['data']['participants']

export default function ResultPeople ({
  people, label, inDetails = false, onOpenAvailability, dateOnly,
}: {
  people: Participants
  label?: string
  inDetails?: boolean
  onOpenAvailability?: (userId: number) => void
  dateOnly?: boolean
}) {
  return (
    <ul className={inDetails ? `${styles.List} ${styles.Detail}` : styles.List} aria-label={label}>
      {people.map(person => (
        <li key={person.userId}>
          {onOpenAvailability
            ? <ParticipantAvailabilityButton person={person} dateOnly={dateOnly} onOpen={onOpenAvailability} />
            : (
                <>
                  <Avatar src={person.profileImageUrl} name={person.username} size={32} />
                  <bdi>{person.username}</bdi>
                </>
              )}
        </li>
      ))}
    </ul>
  )
}
