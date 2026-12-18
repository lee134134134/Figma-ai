import type { DesignDoc } from './types'
import type { GeneratedFile } from './codegen'
import { generateCodeBundle } from './codegen'
import { exportReactComponentBundle, exportVueComponentBundle } from './export-component-bundle'

export type FrontendTarget = 'react19' | 'vue3'
export type BackendTarget = 'nestjs' | 'fastapi'

export interface MonorepoOptions {
  name: string
  doc: DesignDoc
  frontend?: FrontendTarget | null
  backend?: BackendTarget | null
}

function safeName(name: string) {
  return (name || 'runui-app').replace(/[^a-zA-Z0-9-_]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'runui-app'
}

function pascal(name: string): string {
  const ascii = (name || 'Page').replace(/[^A-Za-z0-9 ]/g, ' ').trim()
  const words = ascii.split(/\s+/).filter(Boolean)
  if (!words.length) return 'GeneratedPage'
  const p = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('')
  return /^[A-Za-z]/.test(p) ? p : `Page${p}`
}

function prefixFiles(files: GeneratedFile[], prefix: string): GeneratedFile[] {
  return files.map((f) => ({ path: `${prefix}/${f.path}`.replace(/\/+/g, '/'), content: f.content }))
}

function rootPackageJson(name: string, hasWeb: boolean, hasApi: boolean): string {
  const scripts: Record<string, string> = {
    dev: 'turbo run dev',
    build: 'turbo run build',
    lint: 'turbo run lint',
    typecheck: 'turbo run typecheck',
  }
  if (hasWeb && hasApi) {
    scripts['dev:web'] = 'pnpm --filter @' + name + '/web dev'
    scripts['dev:api'] = 'pnpm --filter @' + name + '/api dev'
  }
  return JSON.stringify({
    name,
    private: true,
    packageManager: 'pnpm@10.0.0',
    scripts,
    devDependencies: {
      turbo: '^2.3.0',
      typescript: '^5.9.0',
    },
  }, null, 2) + '\n'
}

function workspaceYaml(hasWeb: boolean, hasApi: boolean): string {
  const pkgs = ['packages/*']
  if (hasWeb) pkgs.unshift('apps/web')
  if (hasApi) pkgs.unshift('apps/api')
  // dedupe keep order
  const uniq = Array.from(new Set(pkgs))
  return `packages:\n${uniq.map((p) => `  - "${p}"`).join('\n')}\n`
}

function turboJson(hasWeb: boolean, hasApi: boolean): string {
  return JSON.stringify({
    $schema: 'https://turbo.build/schema.json',
    tasks: {
      build: { dependsOn: ['^build'], outputs: ['dist/**', '.next/**'] },
      dev: { cache: false, persistent: true },
      lint: {},
      typecheck: { dependsOn: ['^typecheck'] },
    },
  }, null, 2) + '\n'
}

function gitignore(): string {
  return `node_modules/\ndist/\n.turbo/\n.env\n.env.local\n*.log\n.DS_Store\ncoverage/\n`
}

function rootReadme(opts: MonorepoOptions, name: string): string {
  const parts: string[] = []
  if (opts.frontend) parts.push(`- 前端：apps/web (${opts.frontend}, Vite + Oxc + TypeScript + Tailwind)`)
  if (opts.backend) parts.push(`- 后端：apps/api (${opts.backend})`)
  return `# ${opts.doc.name || name}

由 RunUI AI 导出的 Monorepo（Vite + Oxc 技术栈）。

## 结构

${parts.join('\n') || '- (empty)'}
- packages/：共享配置/类型（可按需扩展）

## 快速开始

\`\`\`bash
pnpm install
pnpm dev
\`\`\`

## 说明

- 前端页面组件已按大厂组件规范拆分：TSX/Vue + SCSS Module + Zod Schema + Types + Motion + index barrel。
- 内置交互动效：入场动画、hover 提升、press 反馈、过渡令牌（motion tokens）、\`prefers-reduced-motion\` 降级。
- 生成结果基于设计稿：${opts.doc.name}（${opts.doc.width}×${opts.doc.height}）。
`
}

function tsconfigBase(): string {
  return JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      strict: true,
      skipLibCheck: true,
      moduleResolution: 'bundler',
      resolveJsonModule: true,
      esModuleInterop: true,
      forceConsistentCasingInFileNames: true,
    },
  }, null, 2) + '\n'
}

function patchFrontendFiles(files: GeneratedFile[], doc: DesignDoc, frontend: FrontendTarget): GeneratedFile[] {
  // Replace the generated scaffold page with the professional split component and wire it.
  const comp = pascal(doc.name || 'Page')
  const bundle = frontend === 'react19' ? exportReactComponentBundle(doc, { componentName: comp }) : exportVueComponentBundle(doc, { componentName: comp })
  const pageDir = `src/pages/${comp}`

  // remove scaffold page files
  const filtered = files.filter((f) => !/^src\/pages\/.+\.(tsx|vue)$/.test(f.path))

  // wire main/app entry to import the component
  const rewired = filtered.map((f) => {
    if (frontend === 'react19' && f.path === 'src/main.tsx') {
      return {
        path: f.path,
        content: `import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { ${comp} } from './pages/${comp}'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <${comp} />
  </StrictMode>,
)
`,
      }
    }
    if (frontend === 'vue3' && f.path === 'src/App.vue') {
      return {
        path: f.path,
        content: `<script setup lang="ts">
import { ${comp} } from './pages/${comp}'
</script>

<template>
  <${comp} />
</template>
`,
      }
    }
    if (frontend === 'vue3' && f.path === 'src/main.ts') {
      return {
        path: f.path,
        content: `import { createApp } from 'vue'
import './index.css'
import App from './App.vue'

createApp(App).mount('#app')
`,
      }
    }
    return f
  })

  const compFiles = bundle.map((f) => ({ path: `${pageDir}/${f.path.replace(`${comp}/`, '')}`, content: f.content }))
  // Ensure the component folder name matches
  const normalizedCompFiles = compFiles.map((f) => ({ ...f, path: f.path.replace(`${pageDir}/${comp}/`, `${pageDir}/`) }))

  // add a note in README
  const withNote = rewired.map((f) => {
    if (f.path === 'README.md') {
      return {
        path: f.path,
        content: f.content + `\n## 页面组件（大厂规范拆分）\n\n- 位置：\`src/pages/${comp}/\`\n- 文件：\`${comp}.tsx/.vue\` + \`${comp}.module.scss\` + \`${comp}.schema.ts\`(Zod) + \`${comp}.types.ts\` + \`index.ts\`\n`,
      }
    }
    return f
  })

  return [...withNote, ...normalizedCompFiles]
}

function patchPackageName(files: GeneratedFile[], pkgName: string): GeneratedFile[] {
  return files.map((f) => {
    if (f.path !== 'package.json') return f
    try {
      const pkg = JSON.parse(f.content)
      pkg.name = pkgName
      return { path: f.path, content: JSON.stringify(pkg, null, 2) + '\n' }
    } catch {
      return f
    }
  })
}

export function generateMonorepo(opts: MonorepoOptions): GeneratedFile[] {
  const name = safeName(opts.name || opts.doc.name || 'runui-app')
  const hasWeb = !!opts.frontend
  const hasApi = !!opts.backend
  const files: GeneratedFile[] = []

  files.push({ path: 'package.json', content: rootPackageJson(name, hasWeb, hasApi) })
  files.push({ path: 'pnpm-workspace.yaml', content: workspaceYaml(hasWeb, hasApi) })
  files.push({ path: 'turbo.json', content: turboJson(hasWeb, hasApi) })
  files.push({ path: '.gitignore', content: gitignore() })
  files.push({ path: 'README.md', content: rootReadme(opts, name) })
  files.push({ path: 'packages/tsconfig/base.json', content: tsconfigBase() })

  if (opts.frontend) {
    const bundle = generateCodeBundle(opts.frontend, opts.doc)
    let webFiles = patchFrontendFiles(bundle.files, opts.doc, opts.frontend)
    webFiles = patchPackageName(webFiles, `@${name}/web`)
    // ensure vite+oxc note present in app package
    files.push(...prefixFiles(webFiles, 'apps/web'))
  }

  if (opts.backend) {
    const bundle = generateCodeBundle(opts.backend, opts.doc)
    let apiFiles = patchPackageName(bundle.files, `@${name}/api`)
    files.push(...prefixFiles(apiFiles, 'apps/api'))
  }

  // docker-compose for full stack convenience
  if (hasWeb && hasApi) {
    files.push({
      path: 'docker-compose.dev.yml',
      content: `services:\n  # 前端/后端按各自 apps/* 内说明启动；此文件提供本地依赖服务占位\n  postgres:\n    image: postgres:16-alpine\n    environment:\n      POSTGRES_PASSWORD: postgres\n      POSTGRES_DB: app\n    ports: [\"5432:5432\"]\n  redis:\n    image: redis:7-alpine\n    ports: [\"6379:6379\"]\n`,
    })
  }

  return files
}
