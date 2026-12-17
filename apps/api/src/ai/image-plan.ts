import { extractJsonLoose } from '@runui-ai/shared'
import type { DesignDoc, DesignNode } from '@runui-ai/shared'
import { flattenNodes } from '@runui-ai/shared'

export type ImageEngine = 'svg' | 'sana' | 'skip'

export interface ImagePlanItem {
  nodeId: string
  engine: ImageEngine
  purpose?: string
  prompt: string
  negativePrompt?: string
  aspect?: string
  style?: string
  width?: number
  height?: number
}

export interface ImagePlan {
  version: 1
  items: ImagePlanItem[]
}

export interface SvgAsset {
  nodeId: string
  svg: string
  background?: string
}

const ALLOWED_ENGINES = new Set<ImageEngine>(['svg', 'sana', 'skip'])
const MAX_ITEMS = 6
const MAX_PROMPT_LEN = 500
const MAX_SVG_LEN = 450000

export function buildImagePlanPrompt(doc: DesignDoc, userPrompt: string): { system: string; user: string } {
  const imageNodes = flattenNodes(doc.nodes)
    .filter((n): n is DesignNode => n.type === 'image')
    .map((n) => ({
      id: n.id,
      name: n.name,
      width: n.width,
      height: n.height,
      hasSrc: Boolean(n.src),
      area: n.width * n.height,
      fill: n.fill || '',
    }))

  const system = `你是设计稿图片资产规划器。你只输出 JSON，不要 markdown，不要解释。
任务：根据页面设计稿和用户需求，为 image 节点制定配图计划。
输出结构：
{"version":1,"items":[{"nodeId":"...","engine":"svg|sana|skip","purpose":"hero|avatar|illustration|background|icon","prompt":"英文视觉提示词","negativePrompt":"text, watermark, logo, blurry","aspect":"16:9","style":"flat-vector|photo|3d|gradient-abstract"}]}
规则：
1. 只为输入中存在的 image 节点输出 item；nodeId 必须原样匹配。
2. engine=svg 适合插画/抽象/渐变/装饰/图标氛围（快、稳定）；engine=sana 适合照片感/复杂写实插图（慢）；不需要配图则 skip。
3. 已有 src 的节点通常 skip，除非明显是占位。
4. prompt 必须是英文，描述主体+场景+风格+配色+构图，明确 no text/no watermark。
5. 最多输出 ${MAX_ITEMS} 个 items；优先面积大的主视觉节点。
6. 只输出 JSON。`

  const user = `用户需求：${userPrompt || doc.name}
页面：name=${doc.name}, size=${doc.width}x${doc.height}, background=${doc.background}
image 节点：
${JSON.stringify(imageNodes, null, 2)}
请输出 ImagePlan JSON。`
  return { system, user }
}

export function parseImagePlan(raw: string, doc: DesignDoc): ImagePlan {
  const obj = JSON.parse(extractJsonLoose(raw)) as any
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.items)) {
    throw new Error('ImagePlan JSON 缺少 items 数组')
  }
  const validIds = new Set(flattenNodes(doc.nodes).filter((n) => n.type === 'image').map((n) => n.id))
  const seen = new Set<string>()
  const items: ImagePlanItem[] = []
  for (const it of obj.items as any[]) {
    if (!it || typeof it !== 'object') continue
    const nodeId = typeof it.nodeId === 'string' ? it.nodeId : ''
    if (!nodeId || !validIds.has(nodeId) || seen.has(nodeId)) continue
    const engineRaw = typeof it.engine === 'string' ? it.engine.toLowerCase() : 'skip'
    const engine = (ALLOWED_ENGINES.has(engineRaw as ImageEngine) ? engineRaw : 'skip') as ImageEngine
    const prompt = typeof it.prompt === 'string' ? it.prompt.trim().slice(0, MAX_PROMPT_LEN) : ''
    if (engine !== 'skip' && !prompt) continue
    const negativePrompt = typeof it.negativePrompt === 'string' ? it.negativePrompt.trim().slice(0, 300) : undefined
    const purpose = typeof it.purpose === 'string' ? it.purpose.trim().slice(0, 40) : undefined
    const style = typeof it.style === 'string' ? it.style.trim().slice(0, 40) : undefined
    const aspect = typeof it.aspect === 'string' ? it.aspect.trim().slice(0, 20) : undefined
    items.push({ nodeId, engine, prompt, negativePrompt, purpose, style, aspect })
    seen.add(nodeId)
    if (items.length >= MAX_ITEMS) break
  }
  return { version: 1, items }
}

export function buildSvgPrompt(doc: DesignDoc, node: DesignNode, userPrompt: string, planItem?: ImagePlanItem): { system: string; user: string } {
  const system = `你是 SVG 插画生成器。你只输出 JSON，不要 markdown，不要解释。
输出结构：{"nodeId":"...","svg":"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 W H'>...</svg>","background":"#F6F7FB"}
规则：
1. 只输出合法 JSON，svg 字段是完整 SVG 字符串。
2. SVG 必须包含 xmlns 和 viewBox；viewBox 尺寸与目标区域匹配。
3. 只使用安全元素：svg,g,defs,linearGradient,radialGradient,stop,rect,circle,ellipse,path,polygon,polyline,line,text,tspan,clipPath,mask,filter,feGaussianBlur,feOffset,feMerge,feMergeNode,feColorMatrix。
4. 禁止 script、foreignObject、image 外链、onclick 等事件属性、javascript: 链接。
5. 不要在 SVG 里放大量文字（避免字体依赖）；如需文字最多 6 个字。
6. 风格简洁现代、可作为 UI 配图；颜色与页面背景协调。
7. SVG 总长度尽量 < 120000 字符。`

  const prompt = planItem?.prompt || [doc.name, node.name, userPrompt].filter(Boolean).join(', ')
  const style = planItem?.style || 'flat-vector'
  const user = `nodeId: ${node.id}
节点名称: ${node.name}
节点尺寸: ${node.width}x${node.height}
页面名称: ${doc.name}
页面背景: ${doc.background}
用户需求: ${userPrompt}
视觉提示: ${prompt}
风格: ${style}
请输出 JSON。`
  return { system, user }
}

export function parseSvgAsset(raw: string, expectedNodeId: string): SvgAsset {
  const obj = JSON.parse(extractJsonLoose(raw)) as any
  if (!obj || typeof obj !== 'object') throw new Error('SVG JSON 不是对象')
  const nodeId = typeof obj.nodeId === 'string' && obj.nodeId ? obj.nodeId : expectedNodeId
  if (nodeId !== expectedNodeId) throw new Error(`SVG nodeId 不匹配: ${nodeId}`)
  const svg = typeof obj.svg === 'string' ? obj.svg.trim() : ''
  if (!svg) throw new Error('SVG JSON 缺少 svg 字段')
  if (svg.length > MAX_SVG_LEN) throw new Error('SVG 过大')
  if (!/<svg[\s>]/i.test(svg) || !/<\/svg>/i.test(svg)) throw new Error('SVG 内容不合法')
  const background = typeof obj.background === 'string' ? obj.background : undefined
  return { nodeId, svg, background }
}

const TAG_ALLOW = new Set([
  'svg','g','defs','lineargradient','radialgradient','stop','rect','circle','ellipse',
  'path','polygon','polyline','line','text','tspan','clippath','mask','filter',
  'fegaussianblur','feoffset','femerge','femergenode','fecolormatrix','title','desc',
])
const ATTR_DENY_RE = /^(on|xmlns:xlink$|xlink:href$)/i
const HREF_SAFE_RE = /^#[-_a-zA-Z0-9]+$/

export function sanitizeSvg(svg: string): string {
  // Remove scripts/foreignObject and event handlers; keep simple safe subset.
  let out = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(xlink:href|href)\s*=\s*("([^"]*)"|'([^']*)')/gi, (m, attr, quoted, d1, d2) => {
      const val = (d1 ?? d2 ?? '').trim()
      return HREF_SAFE_RE.test(val) ? ` ${attr}=${quoted}` : ''
    })
    .replace(/javascript:/gi, '')

  // Drop disallowed tags but keep inner content where possible.
  out = out.replace(/<\/?([a-zA-Z0-9:-]+)(\s[^>]*)?>/g, (m, tag: string) => {
    const name = tag.toLowerCase()
    if (!TAG_ALLOW.has(name)) return ''
    // strip denied attrs
    return m.replace(/\s([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/g, (am, an: string) => {
      if (ATTR_DENY_RE.test(an)) return ''
      if (/^href$/i.test(an)) {
        const val = am.replace(/^[^=]*=\s*/, '').replace(/^['"]|['"]$/g, '')
        if (!HREF_SAFE_RE.test(val)) return ''
      }
      return am
    })
  })
  // Ensure xmlns
  if (!/xmlns=/.test(out)) {
    out = out.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"')
  }
  return out.trim()
}

export function svgToDataUrl(svg: string): string {
  const cleaned = sanitizeSvg(svg)
  const encoded = encodeURIComponent(cleaned)
    .replace(/'/g, '%27')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
  return `data:image/svg+xml;charset=UTF-8,${encoded}`
}

export function pickImageNodes(doc: DesignDoc, maxImages: number): DesignNode[] {
  return flattenNodes(doc.nodes)
    .filter((n): n is DesignNode => n.type === 'image' && !n.src && n.width * n.height >= 120 * 120)
    .sort((a, b) => b.width * b.height - a.width * a.height)
    .slice(0, Math.max(1, maxImages))
}

export function buildDefaultImagePrompt(doc: DesignDoc, node: DesignNode, userPrompt: string): string {
  const parts = [doc.name, node.name, userPrompt].map((s) => String(s || '').trim()).filter(Boolean)
  return `${parts.join(', ')}, clean modern UI illustration, no text, no watermark`
}
