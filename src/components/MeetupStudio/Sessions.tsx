import type { Dispatch, SetStateAction } from 'react'
import Input from '../Input/Input'
import Button from '../Button/Button'
import type { Slot } from './Agenda'
import { useTranslation } from '../../hooks/useTranslation'
import styles from './Studio.module.scss'
import sessionCss from './sessions.css?inline'

type Speaker = {
  id: string
  name: string
  role: string
  photo?: string
  loading?: boolean
  error?: boolean
}
export type SessionFields = { id: string, description?: string, points?: string, speakers?: Speaker[] }

// Only an embedded, resized copy goes into the exported invitation.
async function portrait (file: File) {
  if (file.size > 8000000 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error()
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 240
    const context = canvas.getContext('2d')
    if (!context) throw new Error()
    const edge = Math.min(image.width, image.height)
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, 240, 240)
    context.drawImage(image, (image.width - edge) / 2, (image.height - edge) / 2, edge, edge, 0, 0, 240, 240)
    return canvas.toDataURL('image/jpeg', 0.87)
  } finally { image.close() }
}

type Props = { row: Slot, change: Dispatch<SetStateAction<Slot[]>>, disabled: boolean }
export function SessionEditor ({ row, change, disabled }: Props) {
  const { t } = useTranslation()
  const speakers = row.speakers || []
  const update = (patch: Partial<SessionFields>) => change(previous => previous.map(item => item.id === row.id ? { ...item, ...patch } : item))
  const edit = (id: string, patch: Partial<Speaker>) => change(previous => previous.map(item => item.id === row.id
    ? { ...item, speakers: item.speakers?.map(person => person.id === id ? { ...person, ...patch } : person) }
    : item))
  const upload = async (id: string, file: File) => {
    edit(id, { loading: true, error: false })
    try {
      edit(id, { photo: await portrait(file), loading: false })
    } catch { edit(id, { loading: false, error: true }) }
  }
  return (
    <details data-session-edit className={styles.sessionEdit}>
      <summary>{t('studio.sessionDetails')}{speakers.length > 0 && ' · ' + speakers.length}</summary>
      <label>{t('studio.description')}<textarea disabled={disabled} rows={3} maxLength={1500} name='sessionDescription' value={row.description || ''} onChange={e => update({ description: e.target.value })} /></label>
      <label>{t('studio.points')}<textarea disabled={disabled} rows={2} maxLength={800} name='sessionPoints' value={row.points || ''} onChange={e => update({ points: e.target.value })} /></label>
      {speakers.map((person, index) => (
        <div key={person.id} className={styles.personEdit}>
          <label>{t('studio.speaker')} {index + 1}<Input name='speakerName' maxLength={80} disabled={disabled} value={person.name} onChange={e => edit(person.id, { name: e.target.value })} /></label>
          <label>{t('studio.role')}<Input name='speakerRole' maxLength={120} disabled={disabled} value={person.role} onChange={e => edit(person.id, { role: e.target.value })} /></label>
          {person.photo && <img src={person.photo} alt='' />}
          <label>
            {t('studio.portrait')}
            <input
              type='file'
              name='speakerPhoto'
              accept='image/jpeg,image/png,image/webp'
              disabled={disabled || person.loading}
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void upload(person.id, file)
              }}
            />
          </label>
          {person.error && <p role='alert'>{t('common.error')} · JPEG / PNG / WebP · 8 MB</p>}
          {person.loading && <span role='status'>{t('common.loading')}</span>}
          {person.photo && <Button buttonType='ghost' disabled={disabled || person.loading} onClick={() => edit(person.id, { photo: '', error: false })}>{t('studio.portrait')} · {t('studio.remove')}</Button>}
          <Button buttonType='ghost' disabled={disabled} onClick={() => update({ speakers: speakers.filter(entry => entry.id !== person.id) })}>{t('studio.speaker')} {index + 1} · {t('studio.remove')}</Button>
        </div>
      ))}
      <Button data-add-speaker='' buttonType='secondary' disabled={disabled} onClick={() => update({ speakers: [...speakers, { id: crypto.randomUUID(), name: '', role: '' }] })}>＋ {t('studio.addSpeaker')}</Button>
    </details>
  )
}

export function SessionList ({ rows }: { rows: Slot[] }) {
  const { t } = useTranslation()
  return (
    <div data-program=''>
      <style>{sessionCss}</style>
      <h3 data-piece='program'>{t('studio.program')}</h3>
      {rows.map((row) => {
        const points = row.points?.split('\n').map(text => text.trim()).filter(Boolean) || []
        return (
          <section data-piece={'row-' + row.id} key={row.id} data-pause={!!row.pause}>
            {row.start && <bdi data-piece={'start-' + row.id} dir='ltr'>{row.start}{row.end && '–' + row.end}</bdi>}
            <div>
              <h4 data-piece={'session-' + row.id} dir='auto'>{row.title}</h4>
              {row.speakers?.map(person => (person.name.trim() || person.role.trim() || person.photo) && (
                <div key={person.id} data-piece={'speaker-' + person.id} data-speaker=''>
                  {person.photo
                    ? <img data-piece={'portrait-' + person.id} src={person.photo} alt='' />
                    : <span data-piece={'portrait-' + person.id} aria-hidden='true'>{Array.from(person.name.trim())[0] || '•'}</span>}
                  <div><strong data-piece={'name-' + person.id} dir='auto'>{person.name}</strong><small data-piece={'role-' + person.id} dir='auto'>{person.role}</small></div>
                </div>
              ))}
              {(row.description?.trim() || points.length > 0) && (
                <details>
                  <summary data-piece={'summary-' + row.id}>{t('studio.description')}</summary>
                  {row.description?.trim() && <p data-piece={'desc-' + row.id} dir='auto'>{row.description}</p>}
                  {points.length > 0 && <ul>{points.map((point, i) => <li data-piece={'point' + i + '-' + row.id} dir='auto' key={i}>{point}</li>)}</ul>}
                </details>
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}
