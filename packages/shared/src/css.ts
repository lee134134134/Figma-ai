import { DesignNode, FONT_STACK } from './types'

export type StyleMap = Record<string, string | number>

/**
 * 视觉样式（camelCase，可直接用于 React inline style）
 * 不包含定位属性；定位由渲染层叠加（见 computePosition）。
 */
export function computeStyle(n: DesignNode): StyleMap {
  const s: StyleMap = {}
  const set = (k: string, v: string | number | undefined) => {
    if (v === undefined || v === null || v === '' ) return
    s[k] = v
  }
  set('background', n.fill)
  if (n.type === 'ellipse') set('borderRadius', '50%')
  else if (n.radius) set('borderRadius', `${n.radius}px`)
  if (n.borderWidth && n.borderColor) set('border', `${n.borderWidth}px solid ${n.borderColor}`)
  else if (n.borderWidth) set('border', `${n.borderWidth}px solid rgba(0,0,0,.2)`)
  if (n.shadow) set('boxShadow', n.shadow)
  if (typeof n.opacity === 'number' && n.opacity < 1) set('opacity', n.opacity)
  if (n.rotation) set('transform', `rotate(${n.rotation}deg)`)

  if (n.type === 'text') {
    set('color', n.color || '#1f2329')
    set('fontFamily', n.fontFamily || FONT_STACK)
    set('fontSize', pxFix(n.fontSize, 16))
    if (n.fontWeight) set('fontWeight', n.fontWeight)
    set('lineHeight', n.lineHeight ?? 1.5)
    if (n.letterSpacing) set('letterSpacing', `${n.letterSpacing}px`)
    if (n.align) set('textAlign', n.align)
    set('whiteSpace', 'pre-wrap')
    set('wordBreak', 'break-word')
  }
  if (n.type === 'frame' && n.frameClip !== false) set('overflow', 'hidden')
  return s
}

function pxFix(v: number | undefined, dflt: number): number {
  return Math.round(v ?? dflt)
}

/** image 节点无 src 时的占位渐变（按节点 id 稳定生成，同一节点颜色不变） */
export function imageBackground(n: DesignNode): string {
  let h = 0
  for (const c of n.id || 'x') h = (h * 31 + c.charCodeAt(0)) >>> 0
  const hue = h % 360
  return `linear-gradient(135deg, hsl(${hue} 70% 70%), hsl(${(hue + 42) % 360} 60% 52%))`
}

/** 定位样式：ox/oy 为【相对文档根】的累计偏移（顶层节点其值 = 0），绝对定位。 */
export function computePosition(n: DesignNode, withOffset = true): StyleMap {
  return {
    position: 'absolute',
    left: withOffset ? n.x : 0,
    top: withOffset ? n.y : 0,
    width: n.width,
    height: n.height,
    boxSizing: 'border-box',
  }
}

/** 无单位数值属性（其余数字属性在纯 CSS 输出中补 px） */
const UNITLESS = new Set(['opacity', 'fontWeight', 'lineHeight', 'zIndex', 'order', 'flex', 'flexGrow', 'flexShrink'])

/** camelCase key → kebab-case（输出纯 CSS 用） */
export function toCssText(style: StyleMap): string {
  const kebab = (k: string) => k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)
  return Object.entries(style)
    .map(([k, v]) => {
      const value =
        typeof v === 'number' && !UNITLESS.has(k)
          ? `${v}px`
          : String(v).replace(/"/g, "'")
      return `${kebab(k)}:${value}`
    })
    .join(';')
}
