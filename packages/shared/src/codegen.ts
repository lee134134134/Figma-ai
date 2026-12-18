import type { DesignDoc } from './types'

export type CodeTarget = 'vue3' | 'react19' | 'nestjs' | 'fastapi'

export interface GeneratedFile {
  path: string
  content: string
}

export interface CodeBundle {
  target: CodeTarget
  files: GeneratedFile[]
  notes: string[]
}

function safeName(name: string) {
  return (name || 'page').replace(/[^a-zA-Z0-9-_]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'page'
}

export function generateCodeBundle(target: CodeTarget, doc: DesignDoc): CodeBundle {
  if (target === 'vue3') return generateVue3(doc)
  if (target === 'react19') return generateReact19(doc)
  if (target === 'nestjs') return generateNest(doc)
  return generateFastApi(doc)
}

/* ------------------------------------------------------------------
 * 前端导出统一脚手架：Vite + Oxc + Tailwind CSS v4 + shadcn/ui
 * - vite 依赖指向 rolldown-vite（Rolldown 由 Oxc 驱动），lint 使用 oxlint
 * - shadcn/ui（Vue 侧为其官方移植 shadcn-vue，基于 reka-ui）
 * ------------------------------------------------------------------ */

function jsonFile(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}

const UI_BASE_CLASS =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"

const BUTTON_VARIANTS = {
  variant: {
    default: 'bg-primary text-primary-foreground shadow-xs hover:bg-primary/90',
    destructive: 'bg-destructive text-white shadow-xs hover:bg-destructive/90',
    outline: 'border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground',
    secondary: 'bg-secondary text-secondary-foreground shadow-xs hover:bg-secondary/80',
    ghost: 'hover:bg-accent hover:text-accent-foreground',
    link: 'text-primary underline-offset-4 hover:underline',
  },
  size: {
    default: 'h-9 px-4 py-2 has-[>svg]:px-3',
    sm: 'h-8 rounded-md gap-1.5 px-3 has-[>svg]:px-2.5',
    lg: 'h-10 rounded-md px-6 has-[>svg]:px-4',
    icon: 'size-9',
  },
} as const

function shadcnThemeCss(): string {
  return `@import "tailwindcss";

@custom-variant dark (&:is(.dark *));

:root {
  --radius: 0.625rem;
  --background: oklch(1 0 0);
  --foreground: oklch(0.145 0 0);
  --card: oklch(1 0 0);
  --card-foreground: oklch(0.145 0 0);
  --popover: oklch(1 0 0);
  --popover-foreground: oklch(0.145 0 0);
  --primary: oklch(0.205 0 0);
  --primary-foreground: oklch(0.985 0 0);
  --secondary: oklch(0.97 0 0);
  --secondary-foreground: oklch(0.205 0 0);
  --muted: oklch(0.97 0 0);
  --muted-foreground: oklch(0.556 0 0);
  --accent: oklch(0.97 0 0);
  --accent-foreground: oklch(0.205 0 0);
  --destructive: oklch(0.577 0.245 27.325);
  --border: oklch(0.922 0 0);
  --input: oklch(0.922 0 0);
  --ring: oklch(0.708 0 0);
}

.dark {
  --background: oklch(0.145 0 0);
  --foreground: oklch(0.985 0 0);
  --card: oklch(0.205 0 0);
  --card-foreground: oklch(0.985 0 0);
  --popover: oklch(0.205 0 0);
  --popover-foreground: oklch(0.985 0 0);
  --primary: oklch(0.922 0 0);
  --primary-foreground: oklch(0.205 0 0);
  --secondary: oklch(0.269 0 0);
  --secondary-foreground: oklch(0.985 0 0);
  --muted: oklch(0.269 0 0);
  --muted-foreground: oklch(0.708 0 0);
  --accent: oklch(0.269 0 0);
  --accent-foreground: oklch(0.985 0 0);
  --destructive: oklch(0.704 0.191 22.216);
  --border: oklch(1 0 0 / 10%);
  --input: oklch(1 0 0 / 15%);
  --ring: oklch(0.556 0 0);
}

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
}

@layer base {
  * {
    @apply border-border outline-ring/50;
  }
  body {
    @apply bg-background text-foreground;
  }
}
`
}

function utilsTs(): string {
  return `import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
`
}

function topFrames(doc: DesignDoc): Array<{ name: string; width: number; height: number }> {
  const frames = (doc.nodes || []).filter((n) => n.type === 'frame')
  const list = frames.length ? frames : (doc.nodes || []).slice(0, 8)
  return list.map((n) => ({ name: n.name || n.id, width: Math.round(n.width), height: Math.round(n.height) }))
}

function frontendCommonFiles(doc: DesignDoc, framework: 'react' | 'vue'): GeneratedFile[] {
  const name = safeName(doc.name)
  const isReact = framework === 'react'
  const pkg = {
    name,
    private: true,
    version: '0.1.0',
    type: 'module',
    scripts: {
      dev: 'vite',
      build: 'vite build',
      preview: 'vite preview',
      ...(isReact ? { typecheck: 'tsc --noEmit' } : { typecheck: 'vue-tsc --noEmit' }),
      lint: 'oxlint',
    },
    dependencies: isReact
      ? {
          '@radix-ui/react-slot': '^1.2.0',
          'class-variance-authority': '^0.7.1',
          clsx: '^2.1.1',
          'lucide-react': '^0.454.0',
          react: '^19.1.0',
          'react-dom': '^19.1.0',
          'tailwind-merge': '^3.0.0',
          zod: '^3.25.0',
        }
      : {
          'class-variance-authority': '^0.7.1',
          clsx: '^2.1.1',
          'lucide-vue-next': '^0.454.0',
          'reka-ui': '^2.0.0',
          'tailwind-merge': '^3.0.0',
          vue: '^3.5.0',
          zod: '^3.25.0',
        },
    devDependencies: {
      '@tailwindcss/vite': '^4.0.0',
      '@types/node': '^22.10.0',
      ...(isReact
        ? {
            '@types/react': '^19.1.0',
            '@types/react-dom': '^19.1.0',
            '@vitejs/plugin-react': '^5.0.0',
          }
        : {
            '@vitejs/plugin-vue': '^6.0.0',
            'vue-tsc': '^3.0.0',
          }),
      oxlint: '^1.0.0',
      sass: '^1.86.0',
      tailwindcss: '^4.0.0',
      typescript: '^5.9.0',
      // Vite + Oxc：vite 指向 rolldown-vite（Rolldown 由 Oxc 驱动）
      vite: 'npm:rolldown-vite@^7.0.0',
    },
  }

  const viteConfig = `import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import ${isReact ? 'react' : 'vue'} from '${isReact ? '@vitejs/plugin-react' : '@vitejs/plugin-vue'}'
import tailwindcss from '@tailwindcss/vite'

// Vite + Oxc：package.json 中 vite 指向 rolldown-vite（Rolldown 由 Oxc 驱动），
// 转换与压缩全部走 Oxc，无需 esbuild/babel；代码检查使用 oxlint。
export default defineConfig({
  plugins: [${isReact ? 'react' : 'vue'}(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
})
`

  const indexHtml = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${doc.name}</title>
  </head>
  <body>
    <div id="${isReact ? 'root' : 'app'}"></div>
    <script type="module" src="/src/main.${isReact ? 'tsx' : 'ts'}"></script>
  </body>
</html>
`

  const tsconfig = {
    compilerOptions: {
      target: 'ES2022',
      lib: ['ES2022', 'DOM', 'DOM.Iterable'],
      module: 'ESNext',
      moduleResolution: 'bundler',
      jsx: isReact ? 'react-jsx' : 'preserve',
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      isolatedModules: true,
      verbatimModuleSyntax: true,
      moduleDetection: 'force',
      allowImportingTsExtensions: true,
      useDefineForClassFields: true,
      noUnusedLocals: true,
      noUnusedParameters: true,
      noFallthroughCasesInSwitch: true,
      baseUrl: '.',
      paths: { '@/*': ['./src/*'] },
      types: ['vite/client'],
    },
    include: isReact ? ['src'] : ['src/**/*.ts', 'src/**/*.d.ts', 'src/**/*.tsx', 'src/**/*.vue'],
  }

  const componentsJson = isReact
    ? {
        $schema: 'https://ui.shadcn.com/schema.json',
        style: 'new-york',
        rsc: false,
        tsx: true,
        tailwind: { config: '', css: 'src/index.css', baseColor: 'neutral', cssVariables: true, prefix: '' },
        aliases: { components: '@/components', utils: '@/lib/utils', ui: '@/components/ui', lib: '@/lib', hooks: '@/hooks' },
        iconLibrary: 'lucide',
      }
    : {
        $schema: 'https://shadcn-vue.com/schema.json',
        style: 'new-york',
        typescript: true,
        tailwind: { config: '', css: 'src/index.css', baseColor: 'neutral', cssVariables: true, prefix: '' },
        aliases: { components: '@/components', composables: '@/composables', utils: '@/lib/utils', ui: '@/components/ui', lib: '@/lib' },
        iconLibrary: 'lucide',
      }

  return [
    { path: 'package.json', content: jsonFile(pkg) },
    { path: '.gitignore', content: 'node_modules/\ndist/\n.DS_Store\n' },
    { path: 'vite.config.ts', content: viteConfig },
    { path: 'index.html', content: indexHtml },
    { path: 'tsconfig.json', content: jsonFile(tsconfig) },
    { path: 'components.json', content: jsonFile(componentsJson) },
    { path: 'src/index.css', content: shadcnThemeCss() },
    { path: 'src/lib/utils.ts', content: utilsTs() },
  ]
}

function generateVue3(doc: DesignDoc): CodeBundle {
  const name = safeName(doc.name)
  const comp = toPascal(name)
  const frames = topFrames(doc)
  const frameEntries = frames.map((f) => `  { name: ${JSON.stringify(f.name)}, width: ${f.width}, height: ${f.height} },`).join('\n')

  const page = `<script setup lang="ts">
import { Download } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

// 设计稿「${doc.name}」顶层画板（${doc.width}×${doc.height}）的 MVP 映射，
// 后续可按节点类型映射到更多 shadcn-vue 组件。
const frames = [
${frameEntries}
]
</script>

<template>
  <div class="min-h-screen bg-background p-6">
    <header class="mb-6 flex items-center justify-between">
      <h1 class="text-2xl font-semibold">${doc.name}</h1>
      <Button><Download /> 导出</Button>
    </header>

    <main class="grid gap-4 md:grid-cols-2">
      <Card v-for="f in frames" :key="f.name">
        <CardHeader>
          <CardTitle>{{ f.name }}</CardTitle>
        </CardHeader>
        <CardContent class="text-sm text-muted-foreground">{{ f.width }} × {{ f.height }}</CardContent>
      </Card>
    </main>
  </div>
</template>
`

  const buttonIndex = `import { cva, type VariantProps } from 'class-variance-authority'

export { default as Button } from './Button.vue'

export const buttonVariants = cva(
  "${UI_BASE_CLASS}",
  {
    variants: ${JSON.stringify(BUTTON_VARIANTS, null, 2).replace(/\n/g, '\n    ')},
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

export type ButtonVariants = VariantProps<typeof buttonVariants>
`

  const buttonVue = `<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { Primitive, type PrimitiveProps } from 'reka-ui'
import { cn } from '@/lib/utils'
import { buttonVariants, type ButtonVariants } from '.'

interface Props extends PrimitiveProps {
  variant?: ButtonVariants['variant']
  size?: ButtonVariants['size']
  class?: HTMLAttributes['class']
}

const props = withDefaults(defineProps<Props>(), { as: 'button' })
</script>

<template>
  <Primitive
    data-slot="button"
    :as="as"
    :as-child="asChild"
    :class="cn(buttonVariants({ variant, size }), props.class)"
  >
    <slot />
  </Primitive>
</template>
`

  const cardVue = `<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

const props = defineProps<{ class?: HTMLAttributes['class'] }>()
</script>

<template>
  <div
    data-slot="card"
    :class="cn('bg-card text-card-foreground flex flex-col gap-6 rounded-xl border py-6 shadow-sm', props.class)"
  >
    <slot />
  </div>
</template>
`

  const cardHeaderVue = `<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

const props = defineProps<{ class?: HTMLAttributes['class'] }>()
</script>

<template>
  <div data-slot="card-header" :class="cn('flex flex-col gap-1.5 px-6', props.class)">
    <slot />
  </div>
</template>
`

  const cardTitleVue = `<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

const props = defineProps<{ class?: HTMLAttributes['class'] }>()
</script>

<template>
  <div data-slot="card-title" :class="cn('font-semibold leading-none', props.class)">
    <slot />
  </div>
</template>
`

  const cardContentVue = `<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

const props = defineProps<{ class?: HTMLAttributes['class'] }>()
</script>

<template>
  <div data-slot="card-content" :class="cn('px-6', props.class)">
    <slot />
  </div>
</template>
`

  const cardIndex = `export { default as Card } from './Card.vue'
export { default as CardHeader } from './CardHeader.vue'
export { default as CardTitle } from './CardTitle.vue'
export { default as CardContent } from './CardContent.vue'
`

  const main = `import { createApp } from 'vue'
import './index.css'
import Page from './pages/${comp}.vue'

createApp(Page).mount('#app')
`

  return {
    target: 'vue3',
    notes: [
      '前端导出统一为 Vite + Oxc（vite → rolldown-vite，lint 用 oxlint）+ Tailwind CSS v4。',
      '样式组件统一使用 shadcn/ui 的 Vue 移植 shadcn-vue（基于 reka-ui），可按需继续添加组件。',
    ],
    files: [
      ...frontendCommonFiles(doc, 'vue'),
      { path: 'src/main.ts', content: main },
      { path: `src/pages/${comp}.vue`, content: page },
      { path: 'src/components/ui/button/index.ts', content: buttonIndex },
      { path: 'src/components/ui/button/Button.vue', content: buttonVue },
      { path: 'src/components/ui/card/index.ts', content: cardIndex },
      { path: 'src/components/ui/card/Card.vue', content: cardVue },
      { path: 'src/components/ui/card/CardHeader.vue', content: cardHeaderVue },
      { path: 'src/components/ui/card/CardTitle.vue', content: cardTitleVue },
      { path: 'src/components/ui/card/CardContent.vue', content: cardContentVue },
      {
        path: 'README.md',
        content: `# ${doc.name} · Vue3 导出

- 打包：Vite + Oxc（\`vite\` 依赖指向 \`rolldown-vite\`，Rolldown 由 Oxc 驱动；lint 使用 \`oxlint\`）
- 样式组件：shadcn-vue（shadcn/ui 的 Vue 移植，基于 reka-ui），已内置 Button / Card，可继续 \`npx shadcn-vue@latest add <component>\` 扩展
- 来源设计稿：${doc.name}（${doc.width}×${doc.height}，${doc.nodes.length} 个顶层节点）
- 运行：\`pnpm install && pnpm dev\`
- 说明：页面为 MVP 映射（每个画板一张 Card），节点到组件的完整映射按 TODO 分阶段落地。
`,
      },
    ],
  }
}

function generateReact19(doc: DesignDoc): CodeBundle {
  const name = safeName(doc.name)
  const comp = toPascal(name)
  const frames = topFrames(doc)
  const frameEntries = frames.map((f) => `  { name: ${JSON.stringify(f.name)}, width: ${f.width}, height: ${f.height} },`).join('\n')

  const page = `import { Download } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

// 设计稿「${doc.name}」顶层画板（${doc.width}×${doc.height}）的 MVP 映射，
// 后续可按节点类型映射到更多 shadcn/ui 组件。
const frames = [
${frameEntries}
]

export default function ${comp}() {
  return (
    <div className="min-h-screen bg-background p-6">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">${doc.name}</h1>
        <Button>
          <Download /> 导出
        </Button>
      </header>

      <main className="grid gap-4 md:grid-cols-2">
        {frames.map((f) => (
          <Card key={f.name}>
            <CardHeader>
              <CardTitle>{f.name}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              {f.width} × {f.height}
            </CardContent>
          </Card>
        ))}
      </main>
    </div>
  )
}
`

  const buttonTsx = `import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

const buttonVariants = cva(
  "${UI_BASE_CLASS}",
  {
    variants: ${JSON.stringify(BUTTON_VARIANTS, null, 2).replace(/\n/g, '\n    ')},
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot : 'button'
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
`

  const cardTsx = `import * as React from 'react'

import { cn } from '@/lib/utils'

function Card({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card"
      className={cn('bg-card text-card-foreground flex flex-col gap-6 rounded-xl border py-6 shadow-sm', className)}
      {...props}
    />
  )
}

function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-header" className={cn('flex flex-col gap-1.5 px-6', className)} {...props} />
}

function CardTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-title" className={cn('font-semibold leading-none', className)} {...props} />
}

function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-content" className={cn('px-6', className)} {...props} />
}

export { Card, CardContent, CardHeader, CardTitle }
`

  const main = `import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import Page from './pages/${comp}'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
)
`

  return {
    target: 'react19',
    notes: [
      '前端导出统一为 Vite + Oxc（vite → rolldown-vite，lint 用 oxlint）+ Tailwind CSS v4。',
      '样式组件统一使用 shadcn/ui（new-york 风格，组件源码在 src/components/ui），可按需继续添加组件。',
    ],
    files: [
      ...frontendCommonFiles(doc, 'react'),
      { path: 'src/main.tsx', content: main },
      { path: `src/pages/${comp}.tsx`, content: page },
      { path: 'src/components/ui/button.tsx', content: buttonTsx },
      { path: 'src/components/ui/card.tsx', content: cardTsx },
      {
        path: 'README.md',
        content: `# ${doc.name} · React19 导出

- 打包：Vite + Oxc（\`vite\` 依赖指向 \`rolldown-vite\`，Rolldown 由 Oxc 驱动；lint 使用 \`oxlint\`）
- 样式组件：shadcn/ui（new-york 风格，Tailwind CSS v4），已内置 Button / Card，可继续 \`npx shadcn@latest add <component>\` 扩展
- 来源设计稿：${doc.name}（${doc.width}×${doc.height}，${doc.nodes.length} 个顶层节点）
- 运行：\`pnpm install && pnpm dev\`
- 说明：页面为 MVP 映射（每个画板一张 Card），节点到组件的完整映射按 TODO 分阶段落地。
`,
      },
    ],
  }
}

function generateNest(doc: DesignDoc): CodeBundle {
  const name = safeName(doc.name)
  const model = toPascal(name)
  const accessor = model[0].toLowerCase() + model.slice(1)
  const table = name.replace(/-/g, '_')
  const pkg = {
    name: `${name}-api`,
    private: true,
    version: '0.1.0',
    scripts: {
      dev: 'nest start --watch',
      build: 'nest build',
      start: 'node dist/main.js',
      'prisma:generate': 'prisma generate',
      'prisma:migrate': 'prisma migrate dev',
      'prisma:deploy': 'prisma migrate deploy',
    },
    dependencies: {
      '@nestjs/common': '^10.4.4',
      '@nestjs/core': '^10.4.4',
      '@nestjs/platform-express': '^10.4.4',
      '@prisma/client': '^6.19.3',
      'reflect-metadata': '^0.2.2',
      rxjs: '^7.8.1',
      zod: '^3.25.0',
    },
    devDependencies: {
      '@nestjs/cli': '^10.4.5',
      '@types/node': '^22.10.0',
      prisma: '^6.19.3',
      typescript: '^5.9.0',
    },
  }
  const tsconfig = {
    compilerOptions: {
      module: 'commonjs',
      target: 'ES2022',
      moduleResolution: 'node',
      emitDecoratorMetadata: true,
      experimentalDecorators: true,
      esModuleInterop: true,
      sourceMap: true,
      outDir: './dist',
      baseUrl: './',
      incremental: true,
      skipLibCheck: true,
      strict: true,
      strictPropertyInitialization: false,
    },
    include: ['src'],
  }
  return {
    target: 'nestjs',
    notes: [
      'NestJS 模板已接入 Prisma：prisma/schema.prisma + 全局 PrismaService（启动/销毁时连接/断开）。',
      'PostgreSQL/Redis/Kafka 由 docker-compose.backend.yml 提供，模型变更用 prisma migrate。',
    ],
    files: [
      { path: 'package.json', content: jsonFile(pkg) },
      { path: 'tsconfig.json', content: jsonFile(tsconfig) },
      {
        path: 'pnpm-workspace.yaml',
        content: `# pnpm 11+ 默认拦截依赖构建脚本，这里放行 Prisma/Nest 需要的\nallowBuilds:\n  '@nestjs/core': true\n  '@prisma/client': true\n  '@prisma/engines': true\n  prisma: true\n`,
      },
      { path: '.env.example', content: `DATABASE_URL=postgres://postgres:postgres@localhost:5432/app\nPORT=3001\n` },
      {
        path: 'prisma/schema.prisma',
        content: `generator client {\n  provider = "prisma-client-js"\n}\n\ndatasource db {\n  provider = "postgresql"\n  url      = env("DATABASE_URL")\n}\n\nmodel ${model} {\n  id        String   @id @default(cuid())\n  name      String\n  createdAt DateTime @default(now())\n\n  @@map("${table}")\n}\n`,
      },
      {
        path: 'src/main.ts',
        content: `import { NestFactory } from '@nestjs/core'\nimport { AppModule } from './app.module'\n\nasync function bootstrap() {\n  const app = await NestFactory.create(AppModule)\n  app.setGlobalPrefix('api')\n  await app.listen(process.env.PORT ?? 3001)\n}\nbootstrap()\n`,
      },
      {
        path: 'src/app.module.ts',
        content: `import { Module } from '@nestjs/common'\nimport { PrismaModule } from './prisma/prisma.module'\nimport { ${model}Module } from './modules/${name}/${name}.module'\n\n@Module({\n  imports: [PrismaModule, ${model}Module],\n})\nexport class AppModule {}\n`,
      },
      {
        path: 'src/prisma/prisma.service.ts',
        content: `import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common'\nimport { PrismaClient } from '@prisma/client'\n\n@Injectable()\nexport class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {\n  async onModuleInit() {\n    await this.$connect()\n  }\n\n  async onModuleDestroy() {\n    await this.$disconnect()\n  }\n}\n`,
      },
      {
        path: 'src/prisma/prisma.module.ts',
        content: `import { Global, Module } from '@nestjs/common'\nimport { PrismaService } from './prisma.service'\n\n@Global()\n@Module({\n  providers: [PrismaService],\n  exports: [PrismaService],\n})\nexport class PrismaModule {}\n`,
      },
      {
        path: `src/modules/${name}/${name}.module.ts`,
        content: `import { Module } from '@nestjs/common'\nimport { ${model}Controller } from './${name}.controller'\nimport { ${model}Service } from './${name}.service'\n\n@Module({\n  controllers: [${model}Controller],\n  providers: [${model}Service],\n})\nexport class ${model}Module {}\n`,
      },
      {
        path: `src/modules/${name}/${name}.controller.ts`,
        content: `import { Body, Controller, Get, Post } from '@nestjs/common'\nimport { ${model}Service } from './${name}.service'\nimport { Create${model}Dto } from './${name}.dto'\n\n@Controller('${name}')\nexport class ${model}Controller {\n  constructor(private readonly svc: ${model}Service) {}\n\n  @Get()\n  list() { return this.svc.list() }\n\n  @Post()\n  create(@Body() dto: Create${model}Dto) { return this.svc.create(dto) }\n}\n`,
      },
      {
        path: `src/modules/${name}/${name}.service.ts`,
        content: `import { Injectable } from '@nestjs/common'\nimport { PrismaService } from '../../prisma/prisma.service'\nimport { Create${model}Dto } from './${name}.dto'\n\n@Injectable()\nexport class ${model}Service {\n  constructor(private readonly prisma: PrismaService) {}\n\n  list() {\n    return this.prisma.${accessor}.findMany({ orderBy: { createdAt: 'desc' } })\n  }\n\n  create(dto: Create${model}Dto) {\n    return this.prisma.${accessor}.create({ data: dto })\n  }\n}\n`,
      },
      {
        path: `src/modules/${name}/${name}.dto.ts`,
        content: `import { z } from 'zod'\n\nexport interface Create${model}Dto {\n  name: string\n}\n\nexport const Create${model}Schema: z.ZodType<Create${model}Dto> = z.object({\n  name: z.string().min(1),\n})\n`,
      },
      {
        path: 'docker-compose.backend.yml',
        content: `services:\n  postgres:\n    image: postgres:16-alpine\n    environment:\n      POSTGRES_PASSWORD: postgres\n      POSTGRES_DB: app\n    ports: ["5432:5432"]\n  redis:\n    image: redis:7-alpine\n    ports: ["6379:6379"]\n  kafka:\n    image: bitnami/kafka:3.9\n    ports: ["9092:9092"]\n`,
      },
      {
        path: 'README.md',
        content: `# NestJS + Prisma Backend Template

- Stack: NestJS + Prisma + PostgreSQL + Redis + Kafka
- Generated from page: ${doc.name}
- 启动步骤：
  1. docker compose -f docker-compose.backend.yml up -d
  2. cp .env.example .env
  3. pnpm install
  4. pnpm prisma:generate && pnpm prisma:migrate
  5. pnpm dev
- Prisma：schema 真源在 prisma/schema.prisma；模型变更后重新执行 pnpm prisma:migrate
- Next: Redis cache、Kafka producer/consumer。
`,
      },
    ],
  }
}

function generateFastApi(doc: DesignDoc): CodeBundle {
  const name = safeName(doc.name)
  const snake = name.replace(/-/g, '_')
  const cls = toPascal(name)
  return {
    target: 'fastapi',
    notes: [
      'FastAPI 模板已接入 SQLAlchemy 2.0（声明式 Base + Session 依赖注入），默认 SQLite，可用 DATABASE_URL 切 PostgreSQL。',
      '生产迁移建议后续接入 Alembic。',
    ],
    files: [
      { path: 'app/__init__.py', content: '' },
      { path: 'app/routers/__init__.py', content: '' },
      {
        path: 'app/db.py',
        content: `import os\n\nfrom sqlalchemy import create_engine\nfrom sqlalchemy.orm import DeclarativeBase, sessionmaker\n\nDATABASE_URL = os.getenv('DATABASE_URL', 'sqlite:///./app.db')\n\nengine = create_engine(\n    DATABASE_URL,\n    connect_args={'check_same_thread': False} if DATABASE_URL.startswith('sqlite') else {},\n)\nSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)\n\n\nclass Base(DeclarativeBase):\n    pass\n\n\ndef get_db():\n    db = SessionLocal()\n    try:\n        yield db\n    finally:\n        db.close()\n`,
      },
      {
        path: 'app/models.py',
        content: `from datetime import datetime\n\nfrom sqlalchemy import DateTime, String, func\nfrom sqlalchemy.orm import Mapped, mapped_column\n\nfrom app.db import Base\n\n\nclass ${cls}(Base):\n    __tablename__ = '${snake}'\n\n    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)\n    name: Mapped[str] = mapped_column(String(200))\n    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())\n`,
      },
      {
        path: 'app/schemas.py',
        content: `from datetime import datetime\n\nfrom pydantic import BaseModel, ConfigDict, Field\n\n\nclass ${cls}In(BaseModel):\n    name: str = Field(min_length=1, max_length=200)\n\n\nclass ${cls}Out(${cls}In):\n    model_config = ConfigDict(from_attributes=True)\n\n    id: int\n    created_at: datetime\n`,
      },
      {
        path: 'app/main.py',
        content: `from fastapi import FastAPI\n\nfrom app.db import Base, engine\nfrom app.routers import ${snake}\n\nBase.metadata.create_all(bind=engine)\n\napp = FastAPI(title=${JSON.stringify(doc.name || 'Generated API')})\napp.include_router(${snake}.router, prefix='/${name}', tags=['${name}'])\n`,
      },
      {
        path: `app/routers/${snake}.py`,
        content: `from fastapi import APIRouter, Depends\nfrom sqlalchemy.orm import Session\n\nfrom app import models, schemas\nfrom app.db import get_db\n\nrouter = APIRouter()\n\n\n@router.get('', response_model=list[schemas.${cls}Out])\ndef list_items(db: Session = Depends(get_db)):\n    return db.query(models.${cls}).order_by(models.${cls}.id.desc()).all()\n\n\n@router.post('', response_model=schemas.${cls}Out, status_code=201)\ndef create_item(payload: schemas.${cls}In, db: Session = Depends(get_db)):\n    item = models.${cls}(name=payload.name)\n    db.add(item)\n    db.commit()\n    db.refresh(item)\n    return item\n`,
      },
      {
        path: 'requirements.txt',
        content: 'fastapi>=0.115,<1.0\nuvicorn[standard]>=0.32,<1.0\npydantic>=2.10,<3.0\nsqlalchemy>=2.0,<3.0\n',
      },
      { path: '.env.example', content: `DATABASE_URL=sqlite:///./app.db\n` },
      {
        path: 'README.md',
        content: `# FastAPI + SQLAlchemy Template

- Stack: FastAPI + Pydantic + SQLAlchemy 2.0
- Generated from page: ${doc.name}
- 运行：pip install -r requirements.txt && uvicorn app.main:app --reload
- 数据库：默认 SQLite（改 DATABASE_URL 可切 PostgreSQL）；表结构由 Base.metadata 自动创建，生产建议接入 Alembic。
`,
      },
    ],
  }
}

function toPascal(s: string) {
  return s.split(/[^a-zA-Z0-9]+/).filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1)).join('') || 'Page'
}
