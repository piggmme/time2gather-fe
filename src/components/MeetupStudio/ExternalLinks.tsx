import {
  ArrowDownIcon, ArrowUpIcon, Link2Icon, PlusIcon, TrashIcon,
} from '@radix-ui/react-icons'
import { useTranslation } from '../../hooks/useTranslation'
import Button from '../Button/Button'
import Input from '../Input/Input'
import ui from './EventFields.module.scss'

export type ExternalLink = { id: string, label: string, url: string }

export function destination (value: string) {
  const text = value.trim()
  if (!/^https:\/\/[^/]/i.test(text) || /[\s\\]/.test(text)) return null
  try {
    const url = new URL(text)
    return url.username || url.password ? null : url
  } catch { return null }
}

type Props = { links: ExternalLink[], change: (links: ExternalLink[]) => void }
export default function ExternalLinks ({ links, change }: Props) {
  const { t } = useTranslation()
  function move (i: number, step: number) {
    const next = links.slice()
    next.splice(i + step, 0, ...next.splice(i, 1))
    change(next)
  }
  return (
    <div className={ui.links}>
      {links.map((link, i) => {
        const edit = (patch: Partial<ExternalLink>) => change(links.map(item => item === link ? { ...item, ...patch } : item))
        const invalid = !!link.url && !destination(link.url)
        return (
          <div key={link.id} className={ui.link}>
            <div className={ui.actions}>
              <Link2Icon /><strong>{t('studio.linkButton')} {i + 1}</strong>
              <button type='button' data-link-up='' aria-label={t('common.previous')} disabled={!i} onClick={() => move(i, -1)}><ArrowUpIcon /></button>
              <button type='button' data-link-down='' aria-label={t('common.next')} disabled={i === links.length - 1} onClick={() => move(i, 1)}><ArrowDownIcon /></button>
              <button type='button' data-link-remove='' aria-label={t('studio.remove') + ' ' + (link.label || i + 1)} onClick={() => change(links.filter(item => item !== link))}><TrashIcon /></button>
            </div>
            <Input name='linkLabel' required maxLength={80} aria-label={t('studio.linkText')} placeholder={t('studio.linkText')} value={link.label} onChange={e => edit({ label: e.target.value })} />
            <Input name='linkUrl' required type='url' dir='ltr' maxLength={2048} placeholder='https://' aria-label='URL' aria-invalid={invalid} value={link.url} onChange={e => edit({ url: e.target.value })} />
            {invalid && <span role='alert'>{t('studio.linkHelp')}</span>}
          </div>
        )
      })}
      <Button type='button' data-add-link='' buttonType='secondary' onClick={() => change([...links, { id: crypto.randomUUID(), label: '', url: '' }])}>
        <PlusIcon /> {t('studio.addLink')}
      </Button>
      {links.length > 0 && <span>{t('studio.linkHelp')}</span>}
    </div>
  )
}
