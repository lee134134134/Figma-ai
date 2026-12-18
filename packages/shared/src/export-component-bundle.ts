import type { DesignDoc, DesignNode } from './types'
import { computePosition, computeStyle, imageBackground, toCssText } from './css'
import { boundsOfDoc } from './tree'
import type { GeneratedFile } from './codegen'

function pascal(name: string): string {
  const ascii = (name || 'Page').replace(/[^A-Za-z0-9 ]/g, ' ').trim()
  const words = ascii.split(/\s+/).filter(Boolean)
  if (!words.length) return 'GeneratedPage'
  const p = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('')
  return /^[A-Za-z]/.test(p) ? p : `Page${p}`
}

function camel(name: string): string {
  const p = pascal(name)
  return p.charAt(0).toLowerCase() + p.slice(1)
}

function safeId(name: string, fallback: string): string {
  const s = (name || fallback).replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase()
  return s || fallback
}

function escVueText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\{\{/g, '&#123;&#123;').replace(/\}\}/g, '&#125;&#125;')
}

type FlatNode = { node: DesignNode; className: string; style: Record<string, string | number>; interactive: boolean }

function isInteractive(n: DesignNode): boolean {
  const name = (n.name || '').toLowerCase()
  if (/(btn|button|cta|link|nav|tab|menu|card|item|input)/.test(name)) return true
  if (n.type === 'image') return true
  if (n.type === 'rect' && n.radius && n.radius >= 8) return true
  return false
}

function flatten(doc: DesignDoc): FlatNode[] {
  const out: FlatNode[] = []
  const walk = (nodes: DesignNode[], prefix: string) => {
    nodes.forEach((n, i) => {
      if (n.visible === false) return
      const base = safeId(n.name, n.type)
      const className = `${prefix}${base}-${i + 1}`
      const style = { ...computePosition(n), ...computeStyle(n) } as Record<string, string | number>
      if (n.type === 'image' && !n.src) style.background = imageBackground(n)
      out.push({ node: n, className, style, interactive: isInteractive(n) })
      if (n.children?.length) walk(n.children, `${className}-`)
    })
  }
  walk(doc.nodes, 'node-')
  return out
}

function styleToScss(style: Record<string, string | number>): string {
  return toCssText(style)
    .split(';')
    .filter(Boolean)
    .map((decl) => `  ${decl.replace(':', ': ')};`)
    .join('\n')
}

function rootScss(doc: DesignDoc): string {
  const b = boundsOfDoc(doc)
  const width = Math.max(doc.width, Math.ceil(b.right))
  const minHeight = Math.max(doc.height, Math.ceil(b.bottom))
  return `.root {
  position: relative;
  width: ${width}px;
  min-height: ${minHeight}px;
  background: ${doc.background};
  font-family: 'Inter', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif;
  text-align: left;
  overflow: hidden;
  box-sizing: border-box;
  animation: page-enter 420ms cubic-bezier(0.22, 1, 0.36, 1) both;
}`
}

function motionTs(name: string): string {
  return `import { z } from 'zod'

/** 动效时长/缓动令牌（统一管理，避免 magic number） */
export const motionTokens = {
  duration: {
    fast: 120,
    normal: 220,
    slow: 420,
  },
  easing: {
    standard: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    enter: 'cubic-bezier(0.22, 1, 0.36, 1)',
    exit: 'cubic-bezier(0.4, 0, 1, 1)',
  },
} as const

export const interactionKindSchema = z.enum(['none', 'hover-lift', 'press-scale', 'fade-in'])
export type InteractionKind = z.infer<typeof interactionKindSchema>

/** 组件默认交互动效配置 */
export const ${camel(name)}MotionConfigSchema = z.object({
  entrance: z.boolean().default(true),
  hoverLift: z.boolean().default(true),
  pressScale: z.boolean().default(true),
  reducedMotion: z.boolean().default(true),
})

export type ${name}MotionConfig = z.infer<typeof ${camel(name)}MotionConfigSchema>

export const default${name}MotionConfig: ${name}MotionConfig = ${camel(name)}MotionConfigSchema.parse({})
`
}

function schemaTs(name: string): string {
  return `import { z } from 'zod'
import { ${camel(name)}MotionConfigSchema } from './${name}.motion'

/**
 * ${name} 组件 props schema（Zod 单一真源，类型由 schema 推导）
 */
export const ${camel(name)}PropsSchema = z.object({
  className: z.string().optional(),
  /** 允许业务侧覆盖根容器 data-testid / 埋点标识 */
  testId: z.string().optional().default('${camel(name)}'),
  /** 交互动效配置 */
  motion: ${camel(name)}MotionConfigSchema.optional(),
})

export type ${name}Props = z.infer<typeof ${camel(name)}PropsSchema>
`
}

function typesTs(name: string): string {
  return `export type { ${name}Props } from './${name}.schema'
export type { ${name}MotionConfig, InteractionKind } from './${name}.motion'
`
}

function indexTs(name: string): string {
  return `export { ${name} } from './${name}'
export type { ${name}Props, ${name}MotionConfig, InteractionKind } from './${name}.types'
export { ${camel(name)}PropsSchema } from './${name}.schema'
export { ${camel(name)}MotionConfigSchema, default${name}MotionConfig, motionTokens } from './${name}.motion'
`
}

function reactTsx(doc: DesignDoc, name: string, flat: FlatNode[]): string {
  const render = (nodes: DesignNode[], ind: string): string => {
    return nodes
      .filter((n) => n.visible !== false)
      .map((n) => {
        const entry = flat.find((f) => f.node === n)
        const cls = entry ? `styles['${entry.className}']` : undefined
        const interactive = entry?.interactive ? ` data-interactive="true"` : ''
        const cn = cls ? `className={${cls}}` : ''
        const children = n.children?.filter((c) => c.visible !== false) || []
        if (n.type === 'image') {
          if (n.src) {
            return `${ind}<img ${cn}${interactive} src=${JSON.stringify(n.src)} alt=${JSON.stringify(n.name)} loading="lazy" />`
          }
          return `${ind}<div ${cn}${interactive} role="img" aria-label=${JSON.stringify(n.name)} />`
        }
        if (n.type === 'text') {
          return `${ind}<div ${cn}${interactive}>${JSON.stringify(n.text ?? '')}</div>`
        }
        if (!children.length) return `${ind}<div ${cn}${interactive} />`
        return `${ind}<div ${cn}${interactive}>\n${render(children, ind + '  ')}\n${ind}</div>`
      })
      .join('\n')
  }

  const body = render(doc.nodes, '      ')

  return `import type { FC } from 'react'

import styles from './${name}.module.scss'
import type { ${name}Props } from './${name}.types'
import { default${name}MotionConfig } from './${name}.motion'

/**
 * ${name}
 * 来源设计稿：${doc.name}（${doc.width}×${doc.height}）
 * 由 RunUI AI 导出；结构/样式/动效已拆分，便于按业务继续重构。
 */
export const ${name}: FC<${name}Props> = ({ className, testId = '${camel(name)}', motion }) => {
  const motionConfig = { ...default${name}MotionConfig, ...motion }

  return (
    <div
      className={[styles.root, className].filter(Boolean).join(' ')}
      data-testid={testId}
      data-motion-enter={String(motionConfig.entrance)}
      data-motion-hover={String(motionConfig.hoverLift)}
      data-motion-press={String(motionConfig.pressScale)}
      data-reduced-motion={String(motionConfig.reducedMotion)}
    >
${body}
    </div>
  )
}

${name}.displayName = '${name}'
`
}

function vueSfc(doc: DesignDoc, name: string, flat: FlatNode[]): string {
  const render = (nodes: DesignNode[], ind: string): string => {
    return nodes
      .filter((n) => n.visible !== false)
      .map((n) => {
        const entry = flat.find((f) => f.node === n)
        const cls = entry ? ` :class="styles['${entry.className}']"` : ''
        const interactive = entry?.interactive ? ` data-interactive="true"` : ''
        const children = n.children?.filter((c) => c.visible !== false) || []
        if (n.type === 'image') {
          if (n.src) {
            return `${ind}<img${cls}${interactive} src=${JSON.stringify(n.src)} alt=${JSON.stringify(n.name)} loading="lazy" />`
          }
          return `${ind}<div${cls}${interactive} role="img" aria-label=${JSON.stringify(n.name)} />`
        }
        if (n.type === 'text') {
          return `${ind}<div${cls}${interactive}>${escVueText(n.text ?? '')}</div>`
        }
        if (!children.length) return `${ind}<div${cls}${interactive} />`
        return `${ind}<div${cls}${interactive}>\n${render(children, ind + '  ')}\n${ind}</div>`
      })
      .join('\n')
  }

  const body = render(doc.nodes, '      ')

  return `<!--
  ${name}
  来源设计稿：${doc.name}（${doc.width}×${doc.height}）
  由 RunUI AI 导出；结构/样式/动效已拆分，便于按业务继续重构。
-->
<script setup lang="ts">
import styles from './${name}.module.scss'
import type { ${name}Props } from './${name}.types'
import { default${name}MotionConfig } from './${name}.motion'

const props = withDefaults(defineProps<${name}Props>(), {
  testId: '${camel(name)}',
})

const motionConfig = { ...default${name}MotionConfig, ...(props.motion ?? {}) }
</script>

<template>
  <div
    :class="[styles.root, props.className]"
    :data-testid="props.testId"
    :data-motion-enter="String(motionConfig.entrance)"
    :data-motion-hover="String(motionConfig.hoverLift)"
    :data-motion-press="String(motionConfig.pressScale)"
    :data-reduced-motion="String(motionConfig.reducedMotion)"
  >
${body}
  </div>
</template>
`
}

function scssFile(doc: DesignDoc, name: string, flat: FlatNode[]): string {
  const blocks = [rootScss(doc)]

  for (const f of flat) {
    const base = `.${f.className} {\n${styleToScss(f.style)}\n  transition: transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 220ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 220ms ease, filter 220ms ease;\n  will-change: transform;\n}`
    const interactive = f.interactive
      ? `\n\n.root[data-motion-hover='true'] .${f.className}[data-interactive='true']:hover {\n  transform: translateY(-2px);\n  filter: brightness(1.02);\n}\n\n.root[data-motion-press='true'] .${f.className}[data-interactive='true']:active {\n  transform: translateY(0) scale(0.98);\n}`
      : ''
    blocks.push(base + interactive)
  }

  blocks.push(`@keyframes page-enter {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .root {
    animation: none !important;
  }

  .root * {
    transition: none !important;
    animation: none !important;
    scroll-behavior: auto !important;
  }
}`)

  return `/* ${name} styles - generated from RunUI AI design (with motion/interaction) */\n\n${blocks.join('\n\n')}\n`
}

export function exportReactComponentBundle(doc: DesignDoc, options?: { componentName?: string }): GeneratedFile[] {
  const name = pascal(options?.componentName || doc.name || 'Page')
  const flat = flatten(doc)
  return [
    { path: `${name}/index.ts`, content: indexTs(name) },
    { path: `${name}/${name}.tsx`, content: reactTsx(doc, name, flat) },
    { path: `${name}/${name}.module.scss`, content: scssFile(doc, name, flat) },
    { path: `${name}/${name}.motion.ts`, content: motionTs(name) },
    { path: `${name}/${name}.schema.ts`, content: schemaTs(name) },
    { path: `${name}/${name}.types.ts`, content: typesTs(name) },
  ]
}

export function exportVueComponentBundle(doc: DesignDoc, options?: { componentName?: string }): GeneratedFile[] {
  const name = pascal(options?.componentName || doc.name || 'Page')
  const flat = flatten(doc)
  return [
    { path: `${name}/index.ts`, content: indexTs(name) },
    { path: `${name}/${name}.vue`, content: vueSfc(doc, name, flat) },
    { path: `${name}/${name}.module.scss`, content: scssFile(doc, name, flat) },
    { path: `${name}/${name}.motion.ts`, content: motionTs(name) },
    { path: `${name}/${name}.schema.ts`, content: schemaTs(name) },
    { path: `${name}/${name}.types.ts`, content: typesTs(name) },
  ]
}
