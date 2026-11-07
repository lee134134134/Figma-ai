import { DesignDoc, DesignNode, FONT_STACK } from './types'
import { computePosition, computeStyle, imageBackground, StyleMap, toCssText } from './css'
import { boundsOfDoc } from './tree'

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function styleText(style: StyleMap): string {
  return toCssText(style)
}

function renderNode(n: DesignNode): string {
  if (n.visible === false) return ''
  const pos = computePosition(n)
  const vis = computeStyle(n)
  const style = styleText({ ...pos, ...vis })

  if (n.type === 'image') {
    const bg = n.fill || imageBackground(n)
    if (n.src) {
      return `<img src="${escapeHtml(n.src)}" alt="${escapeHtml(n.name)}" style="${styleText({ ...pos, ...vis, objectFit: 'cover', display: 'block' })}" />`
    }
    return `<div style="${style};background:${bg}"></div>`
  }

  const children = (n.children || []).map(renderNode).filter(Boolean).join('\n')
  const text = n.type === 'text' ? escapeHtml(n.text ?? '') : ''

  if (n.type === 'text') {
    return `<div style="${style}">${text}</div>`
  }
  if (children) {
    return `<div style="${style}">\n${children}\n</div>`
  }
  return `<div style="${style}"></div>`
}

/** 导出为独立可打开的 HTML 文件（还原画布排布，非响应式，绝对定位） */
export function exportHtml(doc: DesignDoc): string {
  const b = boundsOfDoc(doc)
  const width = Math.max(doc.width, Math.ceil(b.right))
  const height = Math.max(doc.height, Math.ceil(b.bottom))
  const body = doc.nodes.map(renderNode).filter(Boolean).join('\n')
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(doc.name)}</title>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  html,body { background:${doc.background}; }
  body { font-family:${FONT_STACK}; -webkit-font-smoothing:antialiased; }
  .fig-root { position:relative; width:${width}px; min-height:${height}px; background:${doc.background}; overflow:hidden; }
</style>
</head>
<body>
<div class="fig-root">
${body}
</div>
</body>
</html>
`
}
