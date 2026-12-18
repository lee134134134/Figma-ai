import { DesignDoc, DesignNode } from './types'
import { computePosition, computeStyle, imageBackground } from './css'
import { boundsOfDoc } from './tree'

function componentName(name: string): string {
  const ascii = name.replace(/[^A-Za-z0-9 ]/g, ' ').trim()
  const words = ascii.split(/\s+/).filter(Boolean)
  if (!words.length) return 'GeneratedDesign'
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('')
}

function styleLiteral(style: Record<string, string | number>): string {
  return JSON.stringify(style)
}

function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\{\{/g, '&#123;&#123;').replace(/\}\}/g, '&#125;&#125;')
}

function vueNode(node: DesignNode, ind: string): string {
  if (node.visible === false) return ''
  const pad = `${ind}  `
  const style = { ...computePosition(node), ...computeStyle(node) }

  if (node.type === 'image') {
    if (node.src) {
      const imgStyle = { width: '100%', height: '100%', objectFit: 'cover' as const, display: 'block' as const }
      return `${ind}<img :src=${JSON.stringify(node.src)} alt=${JSON.stringify(node.name)} :style='${styleLiteral({ ...style, ...imgStyle })}' />`
    }
    return `${ind}<div :style='${styleLiteral({ ...style, background: imageBackground(node) })}' />`
  }

  if (node.type === 'text') {
    return `${ind}<div :style='${styleLiteral(style)}'>${escapeText(node.text ?? '')}</div>`
  }

  const children = (node.children || []).map((c) => vueNode(c, pad)).filter(Boolean)
  if (!children.length) return `${ind}<div :style='${styleLiteral(style)}' />`
  return `${ind}<div :style='${styleLiteral(style)}'>\n${children.join('\n')}\n${ind}</div>`
}

/** 导出为单个 Vue 3 SFC（.vue），与画布一致的绝对定位实现，可继续重构为响应式 */
export function exportVue(doc: DesignDoc, options?: { componentName?: string }): string {
  const name = options?.componentName || componentName(doc.name || '页面')
  const b = boundsOfDoc(doc)
  const width = Math.max(doc.width, Math.ceil(b.right))
  const minHeight = Math.max(doc.height, Math.ceil(b.bottom))
  const rootStyle = {
    position: 'relative' as const,
    width,
    minHeight,
    background: doc.background,
    fontFamily: "'Inter','PingFang SC','Microsoft YaHei',system-ui,sans-serif",
    textAlign: 'left' as const,
  }
  const body = doc.nodes.map((n) => vueNode(n, '    ')).filter(Boolean).join('\n')
  return `<!--
  由 RunUI AI 导出的 Vue 3 SFC
  来源页面：${doc.name}
  布局为与画布一致的绝对定位实现，可继续自行重构为响应式。
-->
<script setup lang="ts">
const rootStyle = ${styleLiteral(rootStyle)} as const
</script>

<template>
  <div :style="rootStyle">
${body}
  </div>
</template>
`
}
