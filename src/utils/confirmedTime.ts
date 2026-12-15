import type { get_meetings_$meetingCode_response } from '../services/meetings'

type Plan = Pick<get_meetings_$meetingCode_response['data']['meeting'], 'confirmedTime' | 'confirmedEndSlotIndex' | 'intervalMinutes' | 'selectionType'>

export function confirmedRange (plan: Plan) {
  const start = plan.confirmedTime
  if (!start || start === 'ALL_DAY' || plan.selectionType !== 'TIME') return start ?? 'ALL_DAY'
  const [hour, minute] = start.split(':').map(Number)
  const interval = plan.intervalMinutes ?? 60
  const end = plan.confirmedEndSlotIndex == null ? hour * 60 + minute + interval : (plan.confirmedEndSlotIndex + 1) * interval
  return start + '–' + [Math.floor(end / 60) % 24, end % 60].map(n => String(n).padStart(2, '0')).join(':')
}
