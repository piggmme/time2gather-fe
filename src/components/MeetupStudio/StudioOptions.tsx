import { useTranslation } from '../../hooks/useTranslation'
import Input from '../Input/Input'
import styles from './Studio.module.scss'

export const defaults = {
  audience: '', topic: '', type: '', style: '', medium: '', direction: '', color: '',
}
type Options = typeof defaults
type Props = {
  options: Options
  change: (options: Options) => void
}

export default function StudioOptions ({ options, change }: Props) {
  const { t } = useTranslation()
  const labels = {
    type: t('studio.type'), style: t('studio.style'),
    seminar: t('studio.seminar'), workshop: t('studio.workshop'), networking: t('studio.networking'),
    tech: t('studio.tech'), elegant: t('studio.elegant'), playful: t('studio.playful'),
    medium: t('studio.medium'), model: '3D', illustration: t('studio.illustration'), photo: t('studio.photo'), abstract: t('studio.abstract'),
    minimal: t('studio.minimal'), warm: t('studio.warm'), bold: t('studio.bold'),
  }
  const group = (key: 'type' | 'style' | 'medium', choices: (keyof typeof labels)[]) => (
    <div role='group' aria-label={labels[key]} className={styles.choices} data-group={key}>
      <span>{labels[key]}</span>
      {choices.map(option => (
        <button
          type='button'
          key={option}
          data-option={option}
          aria-pressed={options[key] === option}
          onClick={() => change({ ...options, [key]: options[key] === option ? '' : option })}
        >
          {options[key] === option && '✓ '}{labels[option]}
        </button>
      ))}
    </div>
  )
  return (
    <details className={styles.options}>
      <summary>{t('studio.options')}</summary>
      {group('type', ['seminar', 'workshop', 'networking'])}
      <label>{t('studio.audience')}<Input name='audience' maxLength={120} value={options.audience} onChange={e => change({ ...options, audience: e.target.value })} /></label>
      <label>{t('studio.topic')}<textarea name='topic' rows={2} maxLength={300} value={options.topic} onChange={e => change({ ...options, topic: e.target.value })} /></label>
      {group('style', ['minimal', 'warm', 'bold', 'tech', 'elegant', 'playful'])}
      {group('medium', ['model', 'illustration', 'photo', 'abstract'])}
      <label>{t('studio.direction')}<Input name='direction' maxLength={200} value={options.direction} onChange={e => change({ ...options, direction: e.target.value })} /></label>
      <div className={styles.choices} role='group' aria-label={t('studio.color')}>
        <span>{t('studio.color')}</span>
        <button type='button' aria-pressed={!options.color} onClick={() => change({ ...options, color: '' })}>
          {!options.color && '✓ '}{t('studio.auto')}
        </button>
        {['#1D65D8', '#174C38', '#B23C12', '#643AC2', '#202124'].map(color => (
          <button
            key={color}
            type='button'
            data-color={color}
            aria-label={color}
            aria-pressed={options.color === color}
            style={{ backgroundColor: color, color: 'white' }}
            onClick={() => change({ ...options, color })}
          >
            {options.color === color && '✓'}
          </button>
        ))}
        <input type='color' aria-label={t('studio.color')} value={options.color || '#1d65d8'} onChange={e => change({ ...options, color: e.target.value.toUpperCase() })} />
      </div>
    </details>
  )
}
