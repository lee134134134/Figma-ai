import { DesignDoc, DesignNode } from './types'
import { computePosition, computeStyle, imageBackground } from './css'
import { boundsOfDoc } from './tree'

function componentName(name: string): string {
  const ascii = name.replace(/[^A-Za-z0-9 ]/g, ' ').trim()
  const words = ascii.split(/\s+/).filter(Boolean)
  if (!words.length) return 'GeneratedDesign'
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('') + 'Design'
}

function styleLiteral(style: Record<string, string | number>): string {
  // JSON 输出是合法的 TS 对象字面量（React CSSProperties 兼容 camelCase key）
  return JSON.stringify(style)
}

function jsx(node: DesignNode, ind: string): string {
  if (node.visible === false) return ''
  const pad = `${ind}  `
  const style = { ...computePosition(node), ...computeStyle(node) }
  const open = `${ind}<div style={${styleLiteral(style)}}>`

  if (node.type === 'image') {
    if (node.src) {
      const imgStyle = { width: '100%', height: '100%', objectFit: 'cover', display: 'block' }
      return `${ind}<img src={${JSON.stringify(node.src)}} alt=${JSON.stringify(node.name)} style={${styleLiteral(imgStyle)}} />`
    }
    return `${ind}<div style={${styleLiteral({ ...style, background: imageBackground(node) })}} />`
  }

  if (node.type === 'text') {
    return `${open}{${JSON.stringify(node.text ?? '')}}</div>`
  }

  const children = (node.children || []).map((c) => jsx(c, pad)).filter(Boolean)
  if (!children.length) return `${ind}<div style={${styleLiteral(style)}} />`
  return `${open}\n${children.join('\n')}\n${ind}</div>`
}

/** 导出为单个 React 组件文件（.tsx），默认导出组件，直接可用 */
export function exportReact(doc: DesignDoc, options?: { componentName?: string }): string {
  const name = options?.componentName || componentName(doc.name || '页面')
  const b = boundsOfDoc(doc)
  const width = Math.max(doc.width, Math.ceil(b.right))
  const minHeight = Math.max(doc.height, Math.ceil(b.bottom))
  const container = {
    position: 'relative' as const,
    width,
    minHeight,
    background: doc.background,
    fontFamily: "'Inter','PingFang SC','Microsoft YaHei',system-ui,sans-serif",
    textAlign: 'left' as const,
  }
  const body = doc.nodes.map((n) => jsx(n, '      ')).filter(Boolean).join('\n')
  return `/**
 * 由 ${'Figma AI'} 导出的 React 组件
 * 来源页面：${doc.name}
 * 布局为与画布一致的绝对定位实现，可继续自行重构为响应式。
 */
import React from 'react'

export default function ${name}() {
  return (
    <div style={${styleLiteral(container)}}>
${body}
    </div>
  )
}
`
}
