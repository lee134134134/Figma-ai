/**
 * 设计文档数据结构（前后端共同契约）
 *
 * 坐标系约定：
 * - 文档（DesignDoc）内含若干顶层画板（frame 节点），摆放于无限画布上；
 * - 节点的 x/y 是【相对父节点】的坐标；顶层节点的 x/y 相对文档左上角。
 */

export type NodeType = 'frame' | 'text' | 'rect' | 'ellipse' | 'image'

export type TextAlign = 'left' | 'center' | 'right'

export interface DesignNode {
  id: string
  name: string
  type: NodeType
  /** 相对父节点的坐标（px）。顶层节点相对文档左上角。 */
  x: number
  y: number
  width: number
  height: number
  /** 默认 true；false 时隐藏（渲染跳过） */
  visible?: boolean
  /** 默认 false；锁定后画布上不可拖动/缩放 */
  locked?: boolean
  /** 0-1，默认 1 */
  opacity?: number
  /** 旋转角度（deg），默认 0，绕中心旋转 */
  rotation?: number
  /** 填充：任意 CSS background 值（纯色 / 渐变） */
  fill?: string
  /** 文本颜色（text 节点） */
  color?: string
  /** 圆角 px（ellipse 忽略此值，固定为 50%） */
  radius?: number
  borderWidth?: number
  borderColor?: string
  /** 任意 CSS box-shadow 值 */
  shadow?: string

  // ==== text ====
  text?: string
  fontSize?: number
  fontWeight?: number | string
  fontFamily?: string
  /** 行高（无单位倍数或 px） */
  lineHeight?: number
  /** 字间距 px */
  letterSpacing?: number
  align?: TextAlign

  // ==== image ====
  src?: string

  // ==== frame ====
  /** 子节点；仅 frame 有 */
  children?: DesignNode[]
  /** frame 是否裁剪溢出内容，默认 true（同 Figma） */
  frameClip?: boolean
}

export interface DesignDoc {
  id: string
  name: string
  /** 文档画布名义尺寸（顶层画板推荐排布范围） */
  width: number
  height: number
  background: string
  nodes: DesignNode[]
}

export const FONT_STACK = "'Inter','PingFang SC','Hiragino Sans GB','Microsoft YaHei',system-ui,sans-serif"

export const DEFAULT_FONT_SIZE = 16

export const ALLOWED_NODE_TYPES: NodeType[] = ['frame', 'text', 'rect', 'ellipse', 'image']

export function createEmptyDoc(name = '未命名页面'): DesignDoc {
  return { id: `doc-${Date.now().toString(36)}`, name, width: 1600, height: 900, background: '#f2f4f8', nodes: [] }
}
