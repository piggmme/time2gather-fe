import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { useTranslation } from '../../hooks/useTranslation'
import EventSite, { type SiteProps } from './EventSite'
import { type Look, type Screen } from './elementStyles'
import { readImage } from './readImage'
import ui from './VisualEditor.module.scss'

type Page = Omit<SiteProps, 'preview' | 'canvas'>
type Props = { initial: Page, apply: (page: Page) => void, cancel: () => void }
type Entry = { page: Page, key?: string, at: number }

function fields (page: Page) {
  const result: Record<string, { value: string, write: (s: string) => Page, limit?: number }> = {}
  for (const key of ['title', 'intro', 'organizer', 'time', 'venue'] as const) {
    result[key] = {
      value: page[key], write: value => ({ ...page, [key]: value }),
      limit: key === 'title' ? 120 : key === 'organizer' ? 100 : undefined,
    }
  }
  for (const link of page.links || []) {
    result['link-' + link.id] = {
      value: link.label, limit: 80,
      write: value => ({ ...page, links: page.links?.map(item => item === link ? { ...item, label: value } : item) }),
    }
  }
  for (const row of page.rows) {
    for (const [item, key] of [['session', 'title'], ['desc', 'description']] as const) {
      result[item + '-' + row.id] = {
        value: row[key] || '',
        write: value => ({ ...page, rows: page.rows.map(r => r === row ? { ...r, [key]: value } : r) }),
      }
    }
    for (const person of row.speakers || []) {
      for (const key of ['name', 'role'] as const) {
        result[key + '-' + person.id] = {
          value: person[key], limit: key === 'name' ? 80 : 120,
          write: value => ({
            ...page,
            rows: page.rows.map(r => r === row
              ? { ...r, speakers: row.speakers?.map(p => p === person ? { ...p, [key]: value } : p) }
              : r),
          }),
        }
      }
    }
  }
  for (const block of page.blocks) {
    if (['intro', 'program'].includes(block.id)) continue
    for (const key of ['title', 'body'] as const) {
      result[(key === 'body' ? '' : 'heading-') + block.id] = {
        value: block[key],
        write: value => ({ ...page, blocks: page.blocks.map(b => b === block ? { ...b, [key]: value } : b) }),
      }
    }
  }
  return result
}

function hex (value: string) {
  return '#' + (value.match(/\d+/g) || []).slice(0, 3).map(n => Number(n).toString(16).padStart(2, '0')).join('')
}

export default function VisualEditor ({ initial, apply, cancel }: Props) {
  const { t } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const root = useRef<HTMLElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const text = useRef<HTMLTextAreaElement>(null)
  const [history, setHistory] = useState<{ entries: Entry[], index: number }>({ entries: [{ page: initial, at: 0 }], index: 0 })
  const [active, select] = useState('title')
  const [screen, setScreen] = useState<Screen>(() => window.innerWidth < 760 ? 'compact' : 'wide')
  const [zoom, setZoom] = useState(0)
  const [available, setAvailable] = useState(800)
  const width = screen === 'wide' ? 1280 : 390
  const ratio = zoom || Math.min(1, (available - 32) / width)
  const page = history.entries[history.index].page
  const look: Look = page.styles[screen][active] || {}
  const binding = fields(page)[active]
  const custom = page.blocks.find(b => b.id !== 'intro' && b.id !== 'program' && [b.id, 'heading-' + b.id, 'image-' + b.id, 'block-' + b.id].includes(active))
  const imageInput = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [typed, setTyped] = useState<{ key: string, value: string } | null>(null)
  const [layers, setLayers] = useState<{ id: string, label: string }[]>([])
  const [computed, setComputed] = useState<Look>({})
  const drag = useRef<{
    id: string
    startX: number
    startY: number
    base: Look
    resize: boolean
    token: string
    w: number
  } | null>(null)
  const labels: Record<string, string> = {
    title: t('studio.eventName'), scene: t('studio.backdrop'), art: t('studio.poster'), organizer: t('studio.organizer'),
    mark: t('studio.organizer') + ' ✳', masthead: t('studio.hero'), hero: t('studio.full') + ' · ' + t('studio.hero'),
    info: t('studio.eventName') + ' + ' + t('meeting.result.confirmedPlan.location'), program: t('studio.program'),
    schedule: t('studio.program') + ' ▤', intro: t('studio.intro'), portrait: t('studio.portrait'),
    time: t('meeting.result.confirmedPlan.time'), venue: t('meeting.result.confirmedPlan.location'),
    timeRow: t('meeting.result.confirmedPlan.date') + ' ▤', venueRow: t('meeting.result.confirmedPlan.location') + ' ▤',
    payment: t('studio.register'), block: t('studio.blockTitle'), speaker: t('studio.speaker'), row: t('studio.session'),
  }
  function record (next: Page, key?: string) {
    setHistory(({ entries, index }) => {
      const last = entries[index]
      const at = Date.now()
      const merge = key && last.key === key && index === entries.length - 1 && (key.startsWith('drag:') || at - last.at < 650)
      const batch = entries.slice(0, index + (merge ? 0 : 1)).slice(-80)
      return { entries: [...batch, { page: next, key, at }], index: batch.length }
    })
  }
  function step (offset: number) {
    setHistory(h => ({ ...h, index: Math.max(0, Math.min(h.index + offset, h.entries.length - 1)) }))
  }
  function patch (data: Look, key?: string, id = active, reset = false) {
    const prev = page.styles[screen]
    if (prev[id]?.locked && data.locked !== false) return
    record({ ...page, styles: { ...page.styles, [screen]: { ...prev, [id]: reset ? {} : { ...prev[id], ...data } } } }, key && key + ':' + id + ':' + screen)
  }
  const find = (id: string) => root.current?.querySelector<HTMLElement>('[data-piece="' + id + '"]')
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    const container = scroll.current!
    const observer = new ResizeObserver(() => setAvailable(Math.max(200, container.clientWidth)))
    observer.observe(container)
    return () => {
      observer.disconnect()
      el.close()
    }
  }, [])
  useLayoutEffect(() => {
    const site = root.current!
    const selection = overlay.current!
    const node = find(active)
    const nodes = Array.from(site.querySelectorAll<HTMLElement>('[data-piece]'))
    setLayers(nodes.map((el) => {
      const id = el.dataset.piece!
      const kind = id.split('-')[0]
      const content = el.textContent?.trim().slice(0, 30)
      const label = kind === 'image' ? t('studio.photo') : kind === 'portrait' ? t('studio.portrait') + ' · ' + el.parentElement?.querySelector('strong')?.textContent : labels[id] || (labels[kind] ? labels[kind] + ' · ' + (el.querySelector('h4,strong')?.textContent || '') : content || kind)
      return { id, label }
    }))
    selection.hidden = !node
    if (!node) return
    const update = () => {
      const r = node.getBoundingClientRect()
      const rect = site.getBoundingClientRect()
      const scale = rect.width / width
      if (!scale) return
      selection.hidden = !r.width || !r.height
      Object.assign(selection.style, {
        top: (r.top - rect.top) / scale + 'px', left: (r.left - rect.left) / scale + 'px',
        width: r.width / scale + 'px', height: r.height / scale + 'px',
      })
    }
    update()
    const css = getComputedStyle(node)
    setComputed({
      size: Math.round(parseFloat(css.fontSize)), weight: parseInt(css.fontWeight),
      color: hex(css.color), fill: hex(css.backgroundColor), padding: parseInt(css.paddingTop) || 0,
      radius: parseInt(css.borderRadius) || 0, spacing: Math.round((parseFloat(css.letterSpacing) || 0) * 10) / 10,
      line: Math.round(parseFloat(css.lineHeight) / parseFloat(css.fontSize) * 100) || 140,
    })
    const observer = new ResizeObserver(update)
    observer.observe(site)
    observer.observe(node)
    const container = scroll.current!
    container.addEventListener('scroll', update)
    site.addEventListener('toggle', update, true)
    site.addEventListener('load', update, true)
    return () => {
      observer.disconnect()
      container.removeEventListener('scroll', update)
      site.removeEventListener('toggle', update, true)
      site.removeEventListener('load', update, true)
    }
  }, [page, active, ratio, width])

  function choose (id: string) {
    select(id)
    const el = find(id)
    const details = el?.closest('details')
    if (details) details.open = true
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  function add (image?: string, copy = false) {
    const id = crypto.randomUUID()
    const source = copy ? custom : undefined
    const block = source ? { ...source, id } : { id, title: '', body: image ? '' : t('studio.blockBody'), image }
    const styles = { wide: { ...page.styles.wide }, compact: { ...page.styles.compact } }
    const blocks = [...page.blocks]
    if (source) {
      blocks.splice(blocks.indexOf(source) + 1, 0, block)
      for (const breakpoint of ['wide', 'compact'] as const) {
        for (const prefix of ['', 'image-', 'heading-', 'block-']) {
          const original = styles[breakpoint][prefix + source.id]
          if (original) styles[breakpoint][prefix + id] = { ...original, locked: false }
        }
      }
    } else blocks.push(block)
    record({ ...page, blocks, styles })
    const key = block.image ? 'image-' + id : block.body ? id : 'heading-' + id
    select(key)
    requestAnimationFrame(() => {
      choose(key)
      if (!block.image) text.current?.select()
    })
  }
  function start (e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    const el = e.target as Element
    const resize = !!el.closest('[data-resize]')
    const id = resize ? active : el.closest<HTMLElement>('[data-piece]')?.dataset.piece
    if (!id) return
    select(id)
    e.currentTarget.focus({ preventScroll: true })
    const base = page.styles[screen][id] || {}
    if (base.locked || el.closest('summary')) return
    drag.current = {
      id, base, resize, startX: e.clientX, startY: e.clientY,
      w: find(id)!.getBoundingClientRect().width, token: 'drag:' + e.timeStamp,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function move (e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.startX
    const dy = e.clientY - d.startY
    if (!dx && !dy) return
    const snap = e.shiftKey ? 8 : 1
    const delta = (n: number) => Math.round(n / ratio / snap) * snap
    patch(d.resize
      ? { scale: Math.max(10, Math.min(300, Math.round((d.base.scale || 100) * (1 + dx / Math.max(1, d.w))))) }
      : { x: (d.base.x || 0) + delta(dx), y: (d.base.y || 0) + delta(dy) }, d.token, d.id)
  }
  const numeric = (key: keyof Look, label: string, min: number, max: number, fallback = 0) => (
    <label>{label}
      <input
        type='number'
        name={'piece' + key[0].toUpperCase() + key.slice(1)}
        min={min}
        max={max}
        value={typed?.key === key ? typed.value : Number(look[key] ?? computed[key] ?? fallback)}
        step={key === 'spacing' ? 0.1 : 1}
        onBlur={() => setTyped(null)}
        onChange={(e) => {
          const value = e.target.value
          setTyped({ key, value })
          if (value) patch({ [key]: Math.max(min, Math.min(max, Number(value))) }, key)
        }}
      />
    </label>
  )
  const layer = layers.find(el => el.id === active)
  const bar = (
    <div className={ui.layerBar}>
      <select aria-label={t('studio.layers')} value={active} onChange={e => choose(e.target.value)}>
        {layers.map(({ id, label }) => <option value={id} key={id}>{label}</option>)}
      </select>
      <button type='button' aria-pressed={!!look.locked} onClick={() => patch({ locked: !look.locked })}>{look.locked && '✓ '}{t('studio.lock')}</button>
    </div>
  )
  return (
    <dialog
      ref={dialog}
      data-editor=''
      aria-label={t('studio.element')}
      className={ui.editor}
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
      onKeyDown={(e) => {
        if (reading) return
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as Element).tagName)) return
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault()
          step(e.shiftKey ? 1 : -1)
        }
        if (e.key.startsWith('Arrow') && layer) {
          e.preventDefault()
          const by = e.shiftKey ? 10 : 1
          patch({
            x: (look.x || 0) + (e.key === 'ArrowLeft' ? -by : e.key === 'ArrowRight' ? by : 0),
            y: (look.y || 0) + (e.key === 'ArrowUp' ? -by : e.key === 'ArrowDown' ? by : 0),
          }, 'nudge')
        }
      }}
    >
      <div className={ui.tools}>
        <b>{t('studio.element')}</b>
        <button data-undo='' disabled={reading || !history.index} aria-label={t('studio.undo')} title={t('studio.undo')} onClick={() => step(-1)}>↶</button>
        <button data-redo='' disabled={reading || history.index === history.entries.length - 1} aria-label={t('studio.redo')} title={t('studio.redo')} onClick={() => step(1)}>↷</button>
        <button disabled={reading} data-new-text='' onClick={() => add()}>＋ {t('studio.blockBody')}</button>
        <button disabled={reading} onClick={() => imageInput.current?.click()}>＋ {t('studio.photo')}</button>
        <input
          type='file'
          ref={imageInput}
          hidden
          name='newImage'
          accept='image/jpeg,image/png,image/webp'
          onChange={async (e) => {
            const file = e.target.files?.[0]
            if (!file) return
            e.target.value = ''
            setReading(true)
            setFailed(false)
            try {
              add(await readImage(file))
            } catch {
              setFailed(true)
            } finally {
              setReading(false)
            }
          }}
        />
        {failed && <span role='alert'>{t('common.error')} · JPG / PNG / WebP ≤ 8 MB</span>}
        {reading && <span role='status'>{t('common.loading')}</span>}
        <div className={ui.devices}>
          {(['wide', 'compact'] as const).map(key => <button key={key} data-screen={key} aria-pressed={screen === key} onClick={() => setScreen(key)}>{key === 'wide' ? '1280' : '390'} px</button>)}
          <select value={zoom} aria-label={t('studio.size')} onChange={e => setZoom(Number(e.target.value))}>
            <option value={0}>◎ {Math.round(ratio * 100)}%</option>
            {[0.5, 0.75, 1, 1.5].map(v => <option key={v} value={v}>{v * 100}%</option>)}
          </select>
        </div>
        <button data-cancel='' onClick={cancel}>{t('common.cancel')}</button>
        <button data-apply='' disabled={reading} onClick={() => apply(page)}>{t('studio.apply')}</button>
      </div>
      <div className={ui.workspace} inert={reading}>
        <div className={ui.layers}>
          <strong>{t('studio.layers')}</strong>
          {layers.map(({ id, label }) => (
            <button key={id} data-layer={id} aria-pressed={id === active} onClick={() => choose(id)}>
              <span>{page.styles[screen][id]?.locked ? '◇' : '·'}</span>{label}
            </button>
          ))}
        </div>
        <div className={ui.scroll} ref={scroll}>
          <div
            className={ui.board}
            style={{ width, zoom: ratio }}
            tabIndex={0}
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={() => { drag.current = null }}
            onLostPointerCapture={() => { drag.current = null }}
            onClickCapture={(e) => { if ((e.target as Element).closest('a')) e.preventDefault() }}
            onDragStart={e => e.preventDefault()}
            onDoubleClick={() => text.current?.focus()}
          >
            <EventSite {...page} canvas preview={root} />
            <div className={ui.selection} ref={overlay} aria-hidden='true'>
              {!look.locked && <i data-resize='' />}
            </div>
          </div>
        </div>
        <div className={ui.properties}>
          {bar}
          <fieldset disabled={look.locked || (!layer && !binding)}>
            {custom && (
              <div className={ui.align}>
                <button data-duplicate='' onClick={() => add(undefined, true)}>{t('studio.duplicate')}</button>
                <button
                  data-delete=''
                  onClick={() => {
                    record({ ...page, blocks: page.blocks.filter(b => b !== custom) })
                    select('title')
                  }}
                >{t('studio.remove')}
                </button>
              </div>
            )}
            {binding && <textarea ref={text} name='pieceText' aria-label={t('studio.blockBody')} rows={2} maxLength={binding.limit} value={binding.value} onChange={e => record(binding.write(e.target.value), 'text:' + active)} />}
            <div className={ui.grid}>
              {numeric('x', 'X', -1280, 1280)}
              {numeric('y', 'Y', -3000, 3000)}
              {numeric('scale', t('studio.size') + ' %', 10, 300, 100)}
              {numeric('angle', t('studio.rotate') + ' °', -180, 180)}
              {numeric('width', 'W %', 1, 100, 100)}
              {numeric('z', 'Z', -1, 100)}
            </div>
            <div className={ui.grid}>
              {(['color', 'fill'] as const).map(key => (
                <label key={key}>{key === 'color' ? t('studio.color') : t('studio.backdrop')}
                  <input type='color' name={key} value={look[key] || computed[key] || '#000000'} onChange={e => patch({ [key]: e.target.value }, key)} />
                </label>
              ))}
              {numeric('padding', t('studio.space'), 0, 200)}
              {numeric('radius', t('studio.radius'), 0, 300)}
              {numeric('opacity', t('studio.opacity') + ' %', 1, 100, 100)}
            </div>
            <label>{t('studio.font')}
              <select value={look.face || ''} onChange={e => patch({ face: e.target.value })}>
                <option value=''>—</option><option>system-ui</option><option>serif</option><option>monospace</option>
              </select>
            </label>
            <div className={ui.grid}>
              {numeric('size', 'Aa · px', 8, 240, 16)}
              {numeric('weight', 'B', 100, 900, 500)}
              {numeric('spacing', 'A↔A', -12, 50)}
              {numeric('line', 'A↕A %', 60, 300, 140)}
            </div>
            <div className={ui.align}>
              {(['start', 'center', 'end'] as const).map((align, i) => <button key={align} aria-pressed={look.align === align} onClick={() => patch({ align })}>{['⇤', '↔', '⇥'][i]}</button>)}
              <button onClick={() => patch({}, undefined, active, true)}>{t('studio.reset')}</button>
            </div>
          </fieldset>
        </div>
      </div>
    </dialog>
  )
}
