import type { CSSProperties, Ref } from 'react'
import { destination, type ExternalLink } from './ExternalLinks'
import type { Slot } from './Agenda'
import { SessionList } from './Sessions'
import { hasDarkTone, type Block, type Design } from './PageDesign'
import { useTranslation } from '../../hooks/useTranslation'
import { elementStyles, type Styles } from './elementStyles'
import StageArt from './StageArt'
import invitationCss from './invitation.css?inline'

function Artwork ({ image, accent, immersive }: { image: string, accent: string, immersive: boolean }) {
  if (image) return <img src={image} alt='' />
  if (immersive) {
    return (
      <svg viewBox='0 0 800 1000' preserveAspectRatio='xMidYMid slice' aria-hidden='true'>
        {Array.from({ length: 180 }, (_, i) => <circle key={i} cx={(i * 431) % 801} cy={(i * i * 137) % 1003} r={i % 6 === 0 ? 1.6 : 0.7} fill='currentColor' />)}
        <g transform='translate(636 207) rotate(-38)' fill='none' stroke='currentColor'>
          {Array.from({ length: 54 }, (_, i) => <ellipse key={i} rx={310 - i * 3} ry={68 + i * 2} transform={`rotate(${i * 1.75})`} strokeWidth='1' />)}
        </g>
        <circle cx='597' cy='241' r='58' fill={accent} />
        <g transform='translate(100 915) rotate(32)' fill='none' stroke='currentColor'>
          {Array.from({ length: 40 }, (_, i) => <ellipse key={i} rx={365 - i * 5} ry={65 + i * 2} transform={`rotate(${i * 1.2})`} />)}
        </g>
      </svg>
    )
  }
  return (
    <svg viewBox='0 0 800 320' aria-hidden='true'>
      <rect width='800' height='320' fill={accent} />
      <circle cx='463' cy='102' r='78' fill='#ff973e' />
      {Array.from({ length: 16 }, (_, i) => (
        <path key={i} transform={`translate(${i * 9} ${i * 14})`} d='M-160 220 Q 60 -75 250 133 T 620 174 Q 715 57 945 196 V900 H-160Z' stroke='#172344' strokeWidth='3' fill='#fff6df' />
      ))}
    </svg>
  )
}

export type SiteProps = {
  styles: Styles
  canvas?: boolean
  signup?: string
  preview: Ref<HTMLElement>
  design: Design
  blocks: Block[]
  organizer: string
  title: string
  intro: string
  venue: string
  time: string
  accent: string
  background: string
  cover: string
  links?: ExternalLink[]
  rows: Slot[]
}

export default function EventSite ({
  preview, styles, canvas, signup, design, blocks, title, organizer, intro, venue, time, accent, cover, background, links = [], rows,
}: SiteProps) {
  const { t } = useTranslation()
  const {
    layout, scope, surface, motion, backdrop, portraits, tone, shade, blur, opacity,
  } = design
  // Keep long unbroken words inside the title column before resorting to wrapping.
  const longest = Math.max(1, ...title.split(/\s+/).map(word => Array.from(word).length))
  const stage = layout === 'stage'
  const illustrated = stage && !background && !cover
  const lead = stage && blocks[0]?.id === 'intro' && intro.trim()
  const dark = hasDarkTone(tone)
  const scene = (area: string) => scope === area && (
    <div data-piece='scene' data-scene='' aria-hidden='true'>
      {backdrop === 'poster' && !illustrated && <Artwork image={background || cover} accent={accent} immersive />}
    </div>
  )
  return (
    <article
      ref={preview}
      data-invite=''
      data-site={canvas ? 'canvas' : 'page'}
      data-illustrated={illustrated}
      data-length={Array.from(title).length > 22 ? 'long' : 'short'}
      data-layout={layout}
      data-scope={scope}
      data-surface={surface}
      data-backdrop={backdrop}
      data-motion={motion}
      data-portraits={portraits}
      data-dark={dark}
      style={{
        '--word-size': 72 / longest + 'cqw',
        '--focus-x': design.focusX + '%', '--focus-y': design.focusY + '%',
        '--tone': tone, '--shade': shade, '--accent': accent,
        '--blur': blur + 'px', '--opacity': Number(opacity) / 100,
        '--button-text': hasDarkTone(accent) ? '#fff' : '#10121a',
      } as CSSProperties}
    >
      <style>{invitationCss}</style>
      <style>{elementStyles(styles, !!canvas)}</style>
      {scene('full')}
      <div data-frame=''>
        <div data-piece='hero' data-hero=''>
          {scene('hero')}
          {(organizer || (stage && rows.length > 0)) && (
            <div data-piece='masthead' data-masthead=''>
              {organizer && (
                <strong data-piece='organizer' dir='auto'>
                  {stage && (
                    <svg data-piece='mark' width='32' height='32' viewBox='0 0 32 32' aria-hidden='true'>
                      {Array.from({ length: 8 }, (_, i) => <rect key={i} x='14' y='1' width='4' height='30' fill='currentColor' transform={`rotate(${i * 22.5} 16 16)`} />)}
                    </svg>
                  )}
                  {organizer}
                </strong>
              )}
              {stage && rows.length > 0 && <a data-piece='jump' href='#event-program'>{t('studio.program')} ↓</a>}
            </div>
          )}
          {illustrated
            ? <div data-piece='art' data-art=''><StageArt /></div>
            : (backdrop !== 'poster' || (background && cover)) && <div data-piece='art' data-art=''><Artwork image={cover} accent={accent} immersive={false} /></div>}
          <div data-piece='info' data-panel=''>
            <h2 data-piece='title' dir='auto'>{title || t('studio.eventName')}</h2>
            {lead && <p data-piece='intro' data-lead='' dir='auto'>{intro}</p>}
            {time && <div data-piece='timeRow' className='fact'><small data-piece='timeLabel'>{t('meeting.result.confirmedPlan.date')}</small><bdi data-piece='time'>{time}</bdi></div>}
            {venue && <div data-piece='venueRow' className='fact'><small data-piece='venueLabel'>{t('meeting.result.confirmedPlan.location')}</small><bdi data-piece='venue'>{venue}</bdi></div>}
            {signup && <div className='ticket'><a data-payment='' data-piece='payment' href={signup}>{t('studio.register')} ↗</a></div>}
            {links.map((link) => {
              const target = destination(link.url)
              if (!target || !link.label.trim()) return null
              return (
                <div key={link.id} className='ticket'>
                  <a data-piece={'link-' + link.id} data-payment='' data-external='' href={target.href} target='_blank' rel='noopener noreferrer'><bdi>{link.label.trim()}</bdi><span aria-hidden='true'>↗</span></a>
                  <bdi dir='ltr'>{target.host}</bdi>
                </div>
              )
            })}
          </div>
        </div>
        <div data-content=''>
          {blocks.map(({ id, title: heading, body, image }) => {
            if (id === 'intro' && lead) return null
            if (id === 'program') return rows.length > 0 && (
              <div key={id} data-piece='schedule' data-schedule='' id='event-program'>
                {scene('program')}
                <div data-panel=''><SessionList rows={rows} /></div>
              </div>
            )
            const text = id === 'intro' ? intro : body
            return (heading || text || image) && (
              <div key={id} data-piece={'block-' + id} data-panel='' data-copy={id === 'intro' ? 'intro' : 'section'}>
                {heading && <h3 data-piece={'heading-' + id} dir='auto'>{heading}</h3>}
                {image && <img data-piece={'image-' + id} data-extra-image='' src={image} alt={heading || body} />}
                {text && <p data-piece={id} dir='auto'>{text}</p>}
              </div>
            )
          })}
        </div>
      </div>
    </article>
  )
}
