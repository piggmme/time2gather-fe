import type { ReactElement } from 'react'
import { Popover, Tooltip } from 'radix-ui'
import { HiOutlineCalendar } from 'react-icons/hi'
import { useTranslation } from '../../hooks/useTranslation'
import { intlLocale, localeMeta } from '../../i18n/config'
import type { PersonalEvent } from '../../services/googleCalendar'
import tooltipStyles from './DailyParticipantsTooltip.module.scss'
import styles from './DailyCell.module.scss'

export default function DailyCalendarEvents ({
  children, events, timezone,
}: { children: ReactElement, events: PersonalEvent[], timezone: string }) {
  const { t, locale } = useTranslation()
  const language = intlLocale(locale)
  const clock = new Intl.DateTimeFormat(language, { timeZone: timezone, hour: 'numeric', minute: '2-digit' })
  const date = new Intl.DateTimeFormat(language, { timeZone: timezone, dateStyle: 'short' })
  const dateAndTime = new Intl.DateTimeFormat(language, { timeZone: timezone, dateStyle: 'short', timeStyle: 'short' })
  const description = t('personalCalendar.busy')
  const contents = (
    <>
      <p className={tooltipStyles.heading}>{description}</p>
      <ul className={styles.eventList}>
        {events.map(event => (
          <li key={event.key}>
            <bdi>{event.title || description}</bdi>
            <bdi className={tooltipStyles.zone}>
              {event.allDay
                ? t('meeting.exportDialog.allDay')
                : (date.format(event.start) === date.format(event.end) ? clock : dateAndTime).formatRange(event.start, event.end)}
            </bdi>
          </li>
        ))}
      </ul>
    </>
  )

  return (
    <div className={styles.eventCell}>
      <Tooltip.Root disableHoverableContent>
        <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content data-personal-calendar-details className={tooltipStyles.content} dir={localeMeta[locale].dir} side={localeMeta[locale].dir === 'rtl' ? 'left' : 'right'} sideOffset={8} collisionPadding={12}>
            {contents}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
      <Popover.Root>
        <Popover.Trigger asChild>
          <button type='button' className={styles.touchEvents} aria-label={description} onTouchStart={event => event.stopPropagation()} onTouchEnd={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()}>
            <HiOutlineCalendar aria-hidden='true' />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content data-personal-calendar-details aria-label={description} className={`${tooltipStyles.content} ${styles.touchEventContent}`} dir={localeMeta[locale].dir} side='top' sideOffset={8} collisionPadding={12}>
            {contents}
            <Popover.Close className={styles.eventClose}>{t('common.close')}</Popover.Close>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}
