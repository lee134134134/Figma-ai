import type { DesignDoc, DesignNode } from '@runui-ai/shared'

export interface SectionPlan {
  name: string
  goal: string
}

export interface SectionPart {
  name: string
  doc: DesignDoc
  ms: number
}

/** 依据需求关键词给出栏目规划（确定性、零延迟；失败无从谈起） */
export function planSections(prompt: string): SectionPlan[] {
  const p = String(prompt || '').toLowerCase()
  const has = (re: RegExp) => re.test(p)
  if (has(/京东|淘宝|天猫|电商|商城|购物|商品|首页|portal/) && !has(/登录|login|注册/)) {
    return [
      { name: '顶部导航栏', goal: '品牌 logo、搜索框、购物车/登录入口，高约 80-120' },
      { name: '首屏主区', goal: '左侧分类菜单、中部轮播/banner、右侧用户或活动卡片，高约 380-460' },
      { name: '秒杀与频道区', goal: '秒杀标题+倒计时、频道图标一行，高约 180-240' },
      { name: '商品推荐区', goal: '一行 4 个商品卡片（图片占位、名称、价格），高约 360-420' },
      { name: '页脚', goal: '链接行与版权信息，高约 120-160' },
    ]
  }
  if (has(/登录|login|注册|sign ?up/)) {
    return [
      { name: '登录页主体', goal: '品牌标识、登录卡片（邮箱/密码输入、记住我、提交按钮、注册入口），居中布局，高约 900' },
    ]
  }
  if (has(/定价|pricing|价格|套餐/)) {
    return [
      { name: '页面头部', goal: '标题、副标题、月付/年付切换，高约 160-220' },
      { name: '定价卡片区', goal: '三档套餐卡片并排，中间档高亮，含权益列表与按钮，高约 420-520' },
      { name: '页脚', goal: '常见问题提示与版权信息，高约 120-160' },
    ]
  }
  return [
    { name: '页面头部', goal: '品牌/标题/导航或工具栏，高约 80-160' },
    { name: '主体内容', goal: '核心信息、表单/列表/卡片与操作区，高约 500-700' },
    { name: '页脚/收尾', goal: '次要信息、链接与版权，高约 100-160' },
  ]
}

/** 单个栏目的生成提示词：整体需求 + 本栏目职责 + 与已生成栏目的风格对齐 */
export function buildSectionPrompt(
  original: string,
  plan: SectionPlan[],
  index: number,
  palette: string[],
): string {
  const s = plan[index]
  const prev = plan.slice(0, index).map((x) => x.name)
  const lines = [
    `【分栏目生成 ${index + 1}/${plan.length}】整体需求：${original}`,
    `本次只生成栏目「${s.name}」：${s.goal}。`,
    '- 只输出这一栏的内容（可含 1-3 个 frame），不要生成其它栏目，不要重复导航/页脚等其它栏目内容。',
    '- 画板从 x=0, y=0 开始，宽度与整体画布一致，高度按内容自适应。',
  ]
  if (prev.length) lines.push(`- 已生成栏目（在其之后继续）：${prev.join('、')}；请保持同一主色、字号与间距体系。`)
  if (palette.length) lines.push(`- 已使用配色：${palette.slice(0, 6).join(' ')}（优先复用主色）。`)
  return lines.join('\n')
}

/** 收集文档中的颜色（fill/color），用于后续栏目的风格对齐 */
export function collectPalette(doc: DesignDoc, into: Set<string>): void {
  const walk = (n: DesignNode): void => {
    for (const k of ['fill', 'color'] as const) {
      const v = (n as any)[k]
      if (typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v.trim())) into.add(v.trim().toUpperCase())
    }
    for (const c of n.children || []) walk(c)
  }
  for (const n of doc.nodes || []) walk(n)
}

function prefixIds(n: DesignNode, prefix: string): DesignNode {
  const copy: DesignNode = { ...n, id: `${prefix}-${n.id}` }
  if (n.children && n.children.length) copy.children = n.children.map((c) => prefixIds(c, prefix))
  return copy
}

/**
 * 纵向拼接各栏目为一张完整设计稿：
 * 每个栏目按顶层节点包围盒整体下移，水平居中到目标宽度，id 加栏目前缀避免冲突。
 */
export function mergeSectionDocs(
  parts: SectionPart[],
  width: number,
  name: string,
  background: string,
): DesignDoc {
  const nodes: DesignNode[] = []
  let y = 0
  parts.forEach((part, i) => {
    const top = (part.doc.nodes || []).filter((n) => n && typeof n === 'object')
    if (!top.length) return
    const left = Math.min(...top.map((n) => n.x))
    const topY = Math.min(...top.map((n) => n.y))
    const right = Math.max(...top.map((n) => n.x + (n.width || 0)))
    const bottom = Math.max(...top.map((n) => n.y + (n.height || 0)))
    const partWidth = Math.max(0, right - left)
    const dx = Math.max(0, Math.round((width - partWidth) / 2)) - left
    const dy = y - topY
    for (const n of top) {
      const moved = prefixIds(n, `s${i + 1}`)
      moved.x = Math.round(moved.x + dx)
      moved.y = Math.round(moved.y + dy)
      nodes.push(moved)
    }
    y += Math.ceil(bottom - topY) + 8
  })
  return {
    id: `doc-${Date.now().toString(36)}`,
    name: name || '页面设计',
    width,
    height: Math.max(y, 600),
    background,
    nodes,
  }
}
