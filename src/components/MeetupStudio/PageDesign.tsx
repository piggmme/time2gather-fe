import { useState } from 'react'
import { useTranslation } from '../../hooks/useTranslation'
import Input from '../Input/Input'
import Button from '../Button/Button'
import styles from './Studio.module.scss'

export const initialDesign = {
  layout: 'editorial', backdrop: 'gradient', scope: 'full', surface: 'clear',
  tone: '#faf6ed', shade: '#e3ecfc', opacity: '60', blur: '0',
  focusX: '76', focusY: '26', motion: 'still', portraits: 'small', order: 'intro',
}
export type Design = typeof initialDesign
export type Block = { id: string, title: string, body: string, image?: string }
export const initialBlocks: Block[] = ['intro', 'program'].map(id => ({ id, title: '', body: '' }))

export function fromDraft (draft: Partial<Design>): Design {
  const result = { ...initialDesign }
  for (const key of Object.keys(result) as (keyof Design)[]) {
    if (draft[key]) result[key] = draft[key]
  }
  return result
}

export function hasDarkTone (color: string) {
  const [r,
    g,
    b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255)
  return 0.2126 * r ** 2.2 + 0.7152 * g ** 2.2 + 0.0722 * b ** 2.2 < 0.18
}

// Sample locally. Prefer repeated, saturated colors to transparent or blank margins.
async function palette (source: string) {
  const image = new Image()
  image.src = source
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 48
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0, 48, 48)
  const pixels = ctx.getImageData(0, 0, 48, 48).data
  const buckets = new Map<number, { rgb: number[], score: number }>()
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue
    const rgb = Array.from(pixels.slice(i, i + 3))
    const key = rgb.reduce((n, v) => n * 8 + (v >> 5), 0)
    const bucket = buckets.get(key) || { rgb, score: 0 }
    bucket.score += 5 + Math.max(...rgb) - Math.min(...rgb)
    buckets.set(key, bucket)
  }
  const best = [...buckets.values()].sort((a, b) => b.score - a.score)[0]
  if (!best) throw new Error()
  const tint = (factor: number) => '#' + best.rgb.map(n => Math.round(10 + n * factor).toString(16).padStart(2, '0')).join('')
  return { tone: tint(0.12), shade: tint(0.44) }
}

type Props = {
  design: Design
  change: (patch: Partial<Design>) => void
  blocks: Block[]
  arrange: (blocks: Block[]) => void
  background: string
  upload: (input: HTMLInputElement) => void
  removeBackground: () => void
  cover: string
  disabled: boolean
}
export default function PageDesign ({
  design, change, blocks, arrange, cover, disabled, background, upload, removeBackground,
}: Props) {
  const { t } = useTranslation()
  const [error, setError] = useState(false)
  const labels = {
    stage: t('studio.stage'), layout: t('studio.layout'), editorial: t('studio.editorial'), center: t('studio.center'), split: t('studio.split'),
    backdrop: t('studio.backdrop'), solid: t('studio.solid'), gradient: t('studio.gradient'), poster: t('studio.posterBg'),
    scope: t('studio.scope'), full: t('studio.full'), hero: t('studio.hero'), program: t('studio.program'),
    surface: t('studio.surface'), clear: t('studio.clear'), glass: t('studio.glass'),
    motion: t('studio.motion'), still: t('studio.still'), fixed: t('studio.fixed'), parallax: t('studio.parallax'),
    intro: t('studio.intro'), opacity: t('studio.opacity'), blur: t('studio.blur'),
  }
  const menu = (key: keyof Design & keyof typeof labels, values: (keyof typeof labels)[]) => (
    <label>{labels[key]}
      <select name={key} value={design[key]} onChange={e => change({ [key]: e.target.value })}>
        {values.map(v => <option key={v} value={v}>{labels[v]}</option>)}
      </select>
    </label>
  )
  function move (index: number, step: number) {
    const next = [...blocks]
    next.splice(index + step, 0, ...next.splice(index, 1))
    arrange(next)
  }
  return (
    <details className={styles.builder} data-builder=''>
      <summary>{t('studio.design')}</summary>
      <fieldset disabled={disabled}>
        <div className={styles.presets}>
          {[
            {
              name: t('studio.stage'), tone: cover || background ? '#080822' : '#f6f5ee', shade: '#301668', layout: 'stage', surface: 'clear', backdrop: cover || background ? 'poster' : 'solid', motion: 'still',
            },
            {
              name: t('studio.tech'), tone: '#090d24', shade: '#493291', layout: 'split', surface: 'glass', backdrop: 'poster', motion: 'fixed',
            },
            {
              name: t('studio.warm'), tone: '#fff1d9', shade: '#ffcdb3', layout: 'center', surface: 'clear', backdrop: 'gradient', motion: 'still',
            },
            {
              name: t('studio.minimal'), tone: '#ebf3ed', shade: '#edf7ff', layout: 'editorial', surface: 'clear', backdrop: 'solid', motion: 'still',
            },
          ].map(({ name, ...preset }) => (
            <button key={name} aria-pressed={design.layout === preset.layout} type='button' onClick={() => change({ ...preset, scope: preset.layout === 'stage' ? 'hero' : 'full', blur: '0', opacity: preset.layout === 'stage' ? '100' : '60' })}>
              <span style={{ background: preset.tone, color: hasDarkTone(preset.tone) ? '#c6baff' : '#202339' }} aria-hidden='true'>
                <svg width='100%' height='50' viewBox='0 0 90 50' fill='currentColor'>
                  {preset.layout === 'stage' && <><circle cx='65' cy='24' r='17' fill='#395aff' /><circle cx='78' cy='9' r='5' fill='#ff7235' /><path d='M7 12h33v7H7zm0 10h26v7H7zm0 14h15v4H7z' /></>}
                  {preset.layout === 'split' && <><rect x='8' y='9' width='34' height='29' rx='4' /><rect x='47' y='9' width='34' height='14' rx='4' opacity='.6' /><rect x='47' y='26' width='34' height='15' rx='4' opacity='.6' /></>}
                  {preset.layout === 'center' && <><circle cx='45' cy='16' r='12' fill='#e68b54' /><path d='M19 31h52v5H19zm12 8h28v3H31z' /></>}
                  {preset.layout === 'editorial' && <><rect x='9' y='7' width='72' height='22' rx='2' fill='#72a18a' /><path d='M9 33h39v4H9zm0 7h55v2H9z' /></>}
                </svg>
              </span>{design.layout === preset.layout && '✓ '}{name}
            </button>
          ))}
        </div>
        <div className={styles.grid}>
          {menu('layout', ['stage', 'editorial', 'center', 'split'])}
          {menu('surface', ['clear', 'glass', 'solid'])}
          {menu('backdrop', ['solid', 'gradient', 'poster'])}
          {menu('scope', ['full', 'hero', 'program'])}
          {(['tone', 'shade'] as const).map((key, i) => (
            <label key={key}>{labels.backdrop} {i + 1}
              <input name={key} type='color' value={design[key]} onChange={e => change({ [key]: e.target.value })} />
            </label>
          ))}
        </div>
        <label>{labels.backdrop} · JPG / PNG / WebP (8 MB)
          <input name='backgroundImage' type='file' accept='image/jpeg,image/png,image/webp' onChange={event => upload(event.target)} />
        </label>
        {background && <Button data-remove-background='' onClick={removeBackground}>{labels.backdrop} · {t('studio.remove')}</Button>}
        {cover && (
          <Button
            data-palette=''
            buttonType='secondary'
            onClick={async () => {
              try {
                setError(false)
                change({ ...await palette(cover), backdrop: 'gradient', scope: 'full' })
              } catch { setError(true) }
            }}
          >{t('studio.palette')}
          </Button>
        )}
        {error && <p role='alert'>{t('common.error')}</p>}
        {design.backdrop === 'poster' && (
          <div className={styles.grid}>
            {(['focusX', 'focusY'] as const).map((key, i) => (
              <label key={key}>{labels.backdrop} {i ? '↕' : '↔'} · {design[key]}%
                <input name={key} type='range' min='0' max='100' value={design[key]} onChange={e => change({ [key]: e.target.value })} />
              </label>
            ))}
            {(['opacity', 'blur'] as const).map(key => (
              <label key={key}>{labels[key]} · {design[key]}{key === 'blur' ? 'px' : '%'}
                <input name={key} type='range' min='0' max={key === 'blur' ? 32 : 100} value={design[key]} onChange={e => change({ [key]: e.target.value })} />
              </label>
            ))}
          </div>
        )}
        {design.scope === 'full' && design.backdrop === 'poster' && menu('motion', ['still', 'fixed', 'parallax'])}
        <label><input type='checkbox' checked={design.portraits === 'large'} onChange={e => change({ portraits: e.target.checked ? 'large' : 'small' })} /> {t('studio.large')}</label>
        {blocks.map(({ id, title, body, image }, i) => {
          const custom = id !== 'intro' && id !== 'program'
          const patch = (data: Partial<Block>) => arrange(blocks.map(block => block.id === id ? { ...block, ...data } : block))
          const name = custom ? title || (image ? t('studio.photo') : t('studio.blockTitle')) : labels[id]
          return (
            <div className={styles.block} key={id}>
              <div>
                <strong>{name}</strong>
                <button type='button' aria-label={name + ' ↑'} data-move-up='' disabled={!i} onClick={() => move(i, -1)}>↑</button>
                <button type='button' aria-label={name + ' ↓'} disabled={i === blocks.length - 1} onClick={() => move(i, 1)}>↓</button>
                {custom && <button type='button' aria-label={t('studio.remove')} onClick={() => arrange(blocks.filter(b => b.id !== id))}>×</button>}
              </div>
              {custom && (
                <>
                  <label>{t('studio.blockTitle')}<Input name='blockTitle' value={title} onChange={e => patch({ title: e.target.value })} /></label>
                  <label>{t('studio.blockBody')}<textarea name='blockBody' rows={3} value={body} onChange={e => patch({ body: e.target.value })} /></label>
                </>
              )}
            </div>
          )
        })}
        <Button buttonType='secondary' data-add-section='' onClick={() => arrange([...blocks, { id: crypto.randomUUID(), title: '', body: '' }])}>＋ {t('studio.section')}</Button>
      </fieldset>
    </details>
  )
}
