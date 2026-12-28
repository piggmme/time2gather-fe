export type Screen = 'wide' | 'compact'
export type Look = {
  x?: number
  y?: number
  size?: number
  weight?: number
  scale?: number
  angle?: number
  opacity?: number
  line?: number
  spacing?: number
  padding?: number
  radius?: number
  width?: number
  z?: number
  color?: string
  fill?: string
  face?: string
  align?: string
  locked?: boolean
}
export type Styles = Record<Screen, Record<string, Look>>
export const emptyStyles: Styles = { wide: {}, compact: {} }

// Only editor controls can supply style values. Text and URLs never enter this stylesheet.
export function elementStyles (styles: Styles, canvas: boolean) {
  return (['wide', 'compact'] as const).map((screen) => {
    const rules = Object.entries(styles[screen]).map(([id, s]) => {
      if (!/^[a-zA-Z0-9_-]+$/.test(id)) return ''
      const declarations = [
        (s.x != null || s.y != null) && `translate:${s.x || 0}px ${s.y || 0}px`,
        s.size && `font-size:${s.size}px`,
        s.weight && `font-weight:${s.weight}`,
        s.line && `line-height:${s.line / 100}`,
        s.spacing != null && `letter-spacing:${s.spacing}px`,
        s.width && `width:${s.width}%`,
        s.scale && `scale:${s.scale / 100}`,
        s.angle != null && `rotate:${s.angle}deg`,
        s.opacity != null && `opacity:${s.opacity / 100}`,
        s.padding != null && `padding:${s.padding}px`,
        s.radius != null && `border-radius:${s.radius}px`,
        s.z != null && 'position:relative',
        s.z != null && `z-index:${s.z}`,
        s.face && ['system-ui', 'serif', 'monospace'].includes(s.face) && 'font-family:' + s.face,
        s.align && ['start', 'center', 'end'].includes(s.align) && 'text-align:' + s.align,
        s.color && /^#[0-9a-f]{6}$/i.test(s.color) && 'color:' + s.color,
        s.fill && /^#[0-9a-f]{6}$/i.test(s.fill) && 'background-color:' + s.fill,
      ].filter(Boolean)
      if (!declarations.length) return ''
      return `[data-site="${canvas ? 'canvas' : 'page'}"] [data-piece="${id}"]{${declarations.join('!important;')}!important}`
    }).join('')
    return rules && `@container invitation (width ${screen === 'wide' ? '>' : '<='} 640px){${rules}}`
  }).join('')
}
