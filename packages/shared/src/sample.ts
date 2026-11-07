import { DesignDoc, DesignNode } from './types'

const FONT = "'Inter','PingFang SC','Microsoft YaHei',system-ui,sans-serif"
const PRIMARY = '#5b5bf5'
const DARK = '#101223'
const GREY = '#5a6072'
const SOFT = '#eef0f6'

function text(id: string, name: string, x: number, y: number, w: number, h: number, text: string, fontSize: number, fontWeight: number, color: string, extra: Partial<DesignNode> = {}): DesignNode {
  return { id, name, type: 'text', x, y, width: w, height: h, text, fontSize, fontWeight, color, fontFamily: FONT, lineHeight: 1.4, align: 'left', ...extra }
}

function btn(id: string, name: string, x: number, y: number, w: number, h: number, fill: string, label: string, labelColor: string, fontSize = 15, fontWeight = 600): DesignNode {
  return {
    id, name, type: 'frame', x, y, width: w, height: h,
    fill, radius: Math.round(h / 2), frameClip: true,
    children: [
      text(`${id}-t`, label, 0, 0, w, h, label, fontSize, fontWeight, labelColor, { align: 'center', lineHeight: h / fontSize }),
    ],
  }
}

function card(id: string, x: number, iconHue: string, title: string, desc: string): DesignNode {
  return {
    id, name: title, type: 'frame', x, y: 560, width: 400, height: 200,
    fill: '#ffffff', radius: 16, shadow: '0 10px 30px rgba(24,26,49,0.08)', frameClip: true,
    children: [
      { id: `${id}-i`, name: '图标', type: 'ellipse', x: 32, y: 28, width: 48, height: 48, fill: iconHue },
      text(`${id}-h`, '标题', 32, 96, 320, 28, title, 20, 700, DARK),
      text(`${id}-d`, '描述', 32, 132, 336, 48, desc, 14, 400, GREY, { lineHeight: 1.6 }),
    ],
  }
}

export const sampleDocument: DesignDoc = {
  id: 'doc-welcome',
  name: 'AI 落地页示例',
  width: 1600,
  height: 900,
  background: '#f2f4f8',
  nodes: [
    {
      id: 'screen-hero',
      name: '首页 · Hero',
      type: 'frame',
      x: 0, y: 0, width: 1440, height: 900,
      fill: '#ffffff',
      frameClip: true,
      children: [
        {
          id: 'hero-nav', name: '导航', type: 'frame',
          x: 0, y: 0, width: 1440, height: 72, fill: '#ffffff', frameClip: true,
          children: [
            text('nav-logo', 'Logo', 40, 24, 160, 28, '✦ Figma AI', 20, 700, DARK),
            text('nav-l1', '产品', 560, 28, 48, 22, '产品', 14, 500, GREY),
            text('nav-l2', '定价', 640, 28, 48, 22, '定价', 14, 500, GREY),
            text('nav-l3', '文档', 720, 28, 48, 22, '文档', 14, 500, GREY),
            btn('nav-cta', '开始使用', 1260, 16, 128, 40, PRIMARY, '开始使用', '#ffffff', 14),
          ],
        },
        text('hero-title', '主标题', 120, 200, 940, 140, '一句话，生成可编辑的设计稿', 62, 800, DARK, { lineHeight: 1.15 }),
        text('hero-desc', '副标题', 120, 368, 780, 92, '基于大模型的 AI 设计助手：输入需求自动生成界面，像 Figma 一样直接拖拽调整，一键导出 HTML 与 React 代码。', 20, 400, GREY, { lineHeight: 1.7 }),
        btn('hero-b1', '立即体验', 120, 480, 176, 56, PRIMARY, '立即体验', '#ffffff', 16),
        btn('hero-b2', '查看示例文档', 316, 480, 184, 56, SOFT, '查看示例文档', DARK, 16, 500),
        { id: 'hero-line', name: '分隔线', type: 'rect', x: 120, y: 592, width: 1200, height: 1, fill: '#e8eaf1' },
        card('hero-c1', 120, 'rgba(91,91,245,0.16)', 'AI 生成设计稿', '输入一句话需求，多模态模型按设计规范生成多屏界面草稿。'),
        card('hero-c2', 560, 'rgba(0,168,145,0.16)', '自由拖拽编辑', '画布支持缩放、平移、多选与对齐，属性面板精细化调整每一个图层。'),
        card('hero-c3', 1000, 'rgba(255,148,42,0.18)', '一键导出代码', '设计稿直接导出 HTML / React 组件源码，落地开发零成本。'),
        {
          id: 'hero-foot', name: '页脚条', type: 'frame',
          x: 0, y: 848, width: 1440, height: 52, fill: '#101223', frameClip: true,
          children: [
            text('foot-t', '版权', 40, 15, 1360, 24, '© 2026 Figma AI · 示例项目（使用 AI 面板输入需求即可生成新页面）', 13, 400, 'rgba(255,255,255,0.72)', { align: 'center' }),
          ],
        },
      ],
    },
    {
      id: 'screen-dash',
      name: '示例 · 数据看板',
      type: 'frame',
      x: 1560, y: 0, width: 1440, height: 900,
      fill: '#f7f8fb',
      frameClip: true,
      children: [
        {
          id: 'dash-side', name: '侧边栏', type: 'frame',
          x: 0, y: 0, width: 240, height: 900, fill: '#181a26', frameClip: true,
          children: [
            text('side-logo', '侧栏 Logo', 28, 28, 180, 28, '✦ 控制台', 18, 700, '#ffffff'),
            text('side-1', '总览', 28, 96, 160, 22, '数据总览', 14, 600, '#ffffff'),
            text('side-2', '报表', 28, 136, 160, 22, '报表中心', 14, 400, 'rgba(255,255,255,0.55)'),
            text('side-3', '用户', 28, 176, 160, 22, '用户分析', 14, 400, 'rgba(255,255,255,0.55)'),
            text('side-4', '设置', 28, 216, 160, 22, '系统设置', 14, 400, 'rgba(255,255,255,0.55)'),
            {
              id: 'side-active', name: '高亮条', type: 'frame', x: 16, y: 88, width: 208, height: 40,
              fill: 'rgba(91,91,245,0.35)', radius: 8, frameClip: true, children: [],
            },
          ],
        },
        text('dash-title', '页面标题', 288, 40, 400, 40, '数据总览', 28, 700, DARK),
        text('dash-sub', '更新时间', 288, 90, 400, 24, '每 5 分钟自动刷新 · 最近更新 10:26', 13, 400, GREY),
        ...(['今日活跃', '新增用户', '转化率', '收入'].map((label, i): DesignNode => ({
          id: `dash-stat-${i + 1}`,
          name: label, type: 'frame', x: 288 + (i % 2 ? 380 : 0) + 0, y: 140 + Math.floor(i / 2) * 140,
          width: 360, height: 120, fill: '#ffffff', radius: 14, shadow: '0 8px 24px rgba(24,26,49,0.06)', frameClip: true,
          children: [
            text(`dash-stat-${i + 1}-l`, '标签', 28, 20, 200, 22, label, 13, 500, GREY),
            text(`dash-stat-${i + 1}-v`, '数值', 28, 52, 260, 46, ['12,480', '326', '4.6%', '¥28,910'][i], 30, 700, DARK),
            { id: `dash-stat-${i + 1}-dot`, name: '涨幅点', type: 'ellipse', x: 306, y: 68, width: 6, height: 6, fill: '#22b07d' },
          ],
        } as DesignNode))),
        {
          id: 'dash-chart', name: '周活跃图表', type: 'frame',
          x: 288, y: 420, width: 1120, height: 380, fill: '#ffffff', radius: 14,
          shadow: '0 8px 24px rgba(24,26,49,0.06)', frameClip: true,
          children: [
            text('chart-title', '图表标题', 32, 24, 400, 28, '近 7 日活跃趋势', 18, 700, DARK),
            ...([64, 92, 74, 120, 98, 150, 132].map((h, i): DesignNode => ({
              id: `bar-${i + 1}`,
              name: `柱 ${i + 1}`, type: 'rect',
              x: 72 + i * 148, y: 300 - h, width: 56, height: h,
              fill: i === 5 ? PRIMARY : 'rgba(91,91,245,0.25)', radius: 8,
            } as DesignNode))),
            ...(['周一', '周二', '周三', '周四', '周五', '周六', '周日'].map((d, i): DesignNode => ({
              id: `bar-label-${i + 1}`,
              name: '周几', type: 'text',
              x: 72 + i * 148 - 20, y: 320, width: 96, height: 20,
              text: d, fontSize: 12, fontWeight: 400, color: GREY, align: 'center', fontFamily: FONT, lineHeight: 1.2,
            } as DesignNode))),
          ],
        },
      ],
    },
  ],
}
