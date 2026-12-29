import { createServer } from 'node:http'

export function fixture (code) {
  const date = '2027-01-04'
  const people = [{ userId: 1, username: 'Alex', profileImageUrl: '' }]
  const confirmed = code === 'mtg_onlineYes'
  return {
    meeting: {
      id: 1, code, title: 'Book Club', host: { id: 1, username: 'Alex', profileImageUrl: '' },
      timezone: 'Asia/Seoul', selectionType: 'ALL_DAY', intervalMinutes: 60, availableDates: { [date]: [] },
      online: true, ...confirmed && { confirmedDate: date, confirmedTime: 'ALL_DAY', onlineUrl: 'https://example.org/book?pwd=A%2Bb&id=123#join' },
    },
    participants: people, schedule: { [date]: { ALL_DAY: { count: 1, participants: people } } },
    summary: {
      totalParticipants: 1, bestSlots: [{
        date, time: 'ALL_DAY', count: 1, participants: people, percentage: '100%', startSlotIndex: -1, endSlotIndex: -1,
      }],
    },
    locationVote: null,
  }
}

if (process.argv[1]?.endsWith('/online-fixture.mjs')) {
  createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ success: true, data: fixture(req.url.split('?')[0].split('/').pop()) }))
  }).listen(14458, '127.0.0.1')
}
