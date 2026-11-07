import { DesignDoc, DesignNode, NodeType } from './types'

export function uid(prefix = 'n'): string {
  const s = Math.random().toString(36).slice(2, 8)
  const t = Date.now().toString(36).slice(-4)
  return `${prefix}-${t}${s}`
}

const DEFAULTS: Record<NodeType, Partial<DesignNode>> = {
  frame: { fill: '#ffffff', radius: 0, frameClip: true },
  text: { fontSize: 16, fontWeight: 400, lineHeight: 1.5, align: 'left', color: '#1f2329', text: '文本' },
  rect: { fill: '#e6e8ef' },
  ellipse: { fill: '#e6e8ef' },
  image: { fill: '#eceef4' },
}

/** 带类型默认值创建节点 */
export function createNode(type: NodeType, x: number, y: number, width: number, height: number, patch: Partial<DesignNode> = {}): DesignNode {
  return {
    id: uid(type),
    name: typeNameMap[type],
    type,
    x: Math.round(x),
    y: Math.round(y),
    width: Math.max(1, Math.round(width)),
    height: Math.max(1, Math.round(height)),
    ...DEFAULTS[type],
    ...patch,
  } as DesignNode
}

export const typeNameMap: Record<NodeType, string> = {
  frame: '画板',
  text: '文本',
  rect: '矩形',
  ellipse: '椭圆',
  image: '图片',
}

/** 深度优先查找节点 */
export function findNode(nodes: DesignNode[], id: string): DesignNode | null {
  for (const n of nodes) {
    if (n.id === id) return n
    if (n.children && n.children.length) {
      const hit = findNode(n.children, id)
      if (hit) return hit
    }
  }
  return null
}

export function findParentOf(nodes: DesignNode[], id: string, parent: DesignNode | null = null): { node: DesignNode; parent: DesignNode | null; index: number } | null {
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    if (n.id === id) return { node: n, parent, index: i }
    if (n.children && n.children.length) {
      const hit = findParentOf(n.children, id, n)
      if (hit) return hit
    }
  }
  return null
}

/** 平铺（含根） */
export function flattenNodes(nodes: DesignNode[], out: DesignNode[] = []): DesignNode[] {
  for (const n of nodes) {
    out.push(n)
    if (n.children && n.children.length) flattenNodes(n.children, out)
  }
  return out
}

/** 深拷贝并替换全部新 id */
export function cloneNode(node: DesignNode): DesignNode {
  const copy: DesignNode = JSON.parse(JSON.stringify(node))
  copy.id = uid(copy.type)
  copy.name = `${copy.name}`
  if (copy.children) copy.children = copy.children.map((c) => cloneNode(c))
  return copy
}

/** 相对父节点原点的可视边界（用于 fit 视图等） */
export function boundsOf(nodes: DesignNode[], out = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }) {
  for (const n of nodes) {
    if (n.visible === false) continue
    out.left = Math.min(out.left, n.x)
    out.top = Math.min(out.top, n.y)
    out.right = Math.max(out.right, n.x + n.width)
    out.bottom = Math.max(out.bottom, n.y + n.height)
    if (n.children && n.children.length) {
      // 子节点相对父节点原点，平移到层级根坐标
      const sub = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
      boundsOf(n.children, sub)
      out.left = Math.min(out.left, n.x + sub.left)
      out.top = Math.min(out.top, n.y + sub.top)
      out.right = Math.max(out.right, n.x + sub.right)
      out.bottom = Math.max(out.bottom, n.y + sub.bottom)
    }
  }
  return out
}

export function boundsOfDoc(doc: DesignDoc) {
  const b = boundsOf(doc.nodes)
  if (doc.nodes.length === 0) return { left: 0, top: 0, right: doc.width, bottom: doc.height, width: doc.width, height: doc.height }
  return { ...b, width: b.right - b.left, height: b.bottom - b.top }
}

/** 重命名（避免同名重复）：返回建议名称，如 "画板"、"画板 2" */
export function suggestName(base: string, nodes: DesignNode[]): string {
  if (!nodes.some((n) => n.name === base)) return base
  for (let i = 2; ; i++) {
    const name = `${base} ${i}`
    if (!nodes.some((n) => n.name === name)) return name
  }
}
