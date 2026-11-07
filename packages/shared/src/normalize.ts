import { ALLOWED_NODE_TYPES, DesignDoc, DesignNode, NodeType } from './types'
import { uid } from './tree'

export interface NormalizeOptions {
  maxNodes?: number
  maxDepth?: number
}

type AnyRecord = Record<string, unknown>

function isObj(v: unknown): v is AnyRecord {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function num(v: unknown, def: number, min: number, max: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  if (!Number.isFinite(n)) return def
  return Math.min(max, Math.max(min, Math.round(n)))
}

function str(v: unknown, def: string): string {
  return typeof v === 'string' && v.trim() !== '' ? v : def
}

/**
 * 将模型输出（或任意输入）规范化为合法 DesignDoc。
 * 宽松修复 + 数值夹取 + 类型白名单，最大限度兜底，不合法时 throw Error。
 */
export function normalizeDesignDoc(input: unknown, opts: NormalizeOptions = {}): DesignDoc {
  const maxNodes = opts.maxNodes ?? 400
  const maxDepth = opts.maxDepth ?? 6

  if (typeof input === 'string') {
    try { input = JSON.parse(input) } catch { /* fallthrough */ }
  }
  if (!isObj(input) || !Array.isArray((input as AnyRecord).nodes)) {
    throw new Error('模型输出不是合法的设计稿 JSON（缺少 nodes 数组）')
  }

  const seen = new Set<string>()
  let count = 0

  const normNode = (raw: unknown, depth: number): DesignNode | null => {
    if (!isObj(raw) || depth > maxDepth || count >= maxNodes) return null
    count++
    let type = str(raw.type, 'rect') as NodeType
    if (!ALLOWED_NODE_TYPES.includes(type)) type = typeof raw.text === 'string' ? 'text' : 'rect'
    const node: DesignNode = {
      id: '',
      name: str(raw.name, '图层'),
      type,
      x: num(raw.x, 0, -4000, 20000),
      y: num(raw.y, 0, -4000, 20000),
      width: num(raw.width, type === 'text' ? 200 : 120, 1, 8000),
      height: num(raw.height, type === 'text' ? 24 : 80, 1, 8000),
    }
    if (typeof raw.fill === 'string') node.fill = raw.fill
    if (typeof raw.color === 'string') node.color = raw.color
    if (typeof raw.radius === 'number') node.radius = Math.max(0, Math.round(raw.radius))
    if (typeof raw.borderWidth === 'number') node.borderWidth = Math.max(0, Math.min(64, Math.round(raw.borderWidth)))
    if (typeof raw.borderColor === 'string') node.borderColor = raw.borderColor
    if (typeof raw.shadow === 'string') node.shadow = raw.shadow
    if (typeof raw.rotation === 'number') node.rotation = raw.rotation
    if (typeof raw.opacity === 'number') node.opacity = Math.min(1, Math.max(0, raw.opacity))
    if (typeof raw.visible === 'boolean') node.visible = raw.visible
    if (typeof raw.locked === 'boolean') node.locked = raw.locked
    if (type === 'text') {
      node.text = str(raw.text, ' ')
      node.fontSize = num(raw.fontSize, 16, 6, 200)
      if (raw.fontWeight !== undefined) node.fontWeight = typeof raw.fontWeight === 'number' ? raw.fontWeight : str(raw.fontWeight, '400')
      if (typeof raw.fontFamily === 'string') node.fontFamily = raw.fontFamily
      if (raw.lineHeight !== undefined) node.lineHeight = num(raw.lineHeight, 1.5, 0.8, 4) || 1.5
      if (typeof raw.letterSpacing === 'number') node.letterSpacing = raw.letterSpacing
      if (raw.align === 'left' || raw.align === 'center' || raw.align === 'right') node.align = raw.align
    }
    if (type === 'image' && typeof raw.src === 'string' && raw.src.length < 500000) node.src = raw.src
    if (type === 'frame' && Array.isArray(raw.children)) {
      const children: DesignNode[] = []
      if (depth < maxDepth) {
        for (const c of raw.children) {
          const n2 = normNode(c, depth + 1)
          if (n2) children.push(n2)
        }
      }
      if (children.length) node.children = children
      if (raw.frameClip === false) node.frameClip = false
    }
    return node
  }

  const nodes: DesignNode[] = []
  for (const raw of (input as AnyRecord).nodes as unknown[]) {
    const n = normNode(raw, 1)
    if (n) nodes.push(n)
  }
  if (!nodes.length) throw new Error('模型输出里没有任何画板节点')

  // 唯一 id：缺失或重复则重新生成
  const reid = (list: DesignNode[]) => {
    for (const n of list) {
      n.id = typeof n.id === 'string' && n.id && !seen.has(n.id) ? n.id : uid(n.type)
      seen.add(n.id)
      if (n.children) reid(n.children)
    }
  }
  reid(nodes)

  const src = input as AnyRecord
  return {
    id: uid('doc'),
    name: str(src.name, '生成页面'),
    width: num(src.width, 1600, 200, 20000),
    height: num(src.height, 900, 200, 20000),
    background: str(src.background, '#f2f4f8'),
    nodes,
  }
}

/** 从模型自由文本中尽力提取出 JSON（处理 ```json 围栏、前后闲话） */
export function extractJsonLoose(rawText: string): string {
  const cleaned = rawText.replace(/```(?:json)?/gi, '```')
  const fenced = cleaned.match(/```([\s\S]*?)```/)
  const candidates = [fenced ? fenced[1] : null, cleaned]
  for (const cand of candidates) {
    if (!cand) continue
    const start = cand.indexOf('{')
    const end = cand.lastIndexOf('}')
    if (start >= 0 && end > start) {
      const slice = cand.slice(start, end + 1)
      try { JSON.parse(slice); return slice } catch { /* try next */ }
    }
  }
  return cleaned
}
