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

function generateVue3(doc: DesignDoc): CodeBundle {
  const name = safeName(doc.name)
  const component = `${name}.vue`
  return {
    target: 'vue3',
    notes: ['MVP 模板：基于 DesignDoc 导出静态 Vue3 SFC，后续可升级为 shadcn-vue + zod 表单绑定。'],
    files: [
      {
        path: `src/pages/${component}`,
        content: `<script setup lang="ts">\nimport { z } from 'zod'\n\nconst PageSchema = z.object({\n  title: z.string().default(${JSON.stringify(doc.name || 'Page')})\n})\n\ntype PageProps = z.infer<typeof PageSchema>\n\nconst props = withDefaults(defineProps<Partial<PageProps>>(), {\n  title: ${JSON.stringify(doc.name || 'Page')}\n})\n\nPageSchema.parse(props)\n</script>\n\n<template>\n  <div class="page" style="position:relative;width:${doc.width}px;min-height:${doc.height}px;background:${doc.background};overflow:hidden">\n    <!-- TODO: map DesignDoc nodes to Vue components -->\n    <pre style="padding:16px;white-space:pre-wrap">{{ ${JSON.stringify(doc.name)} }}</pre>\n  </div>\n</template>\n`,
      },
      {
        path: 'README.md',
        content: `# Vue3 Export\n\n- Stack: Vue 3 + <script setup> + TypeScript + zod\n- Source page: ${doc.name}\n- Nodes: ${doc.nodes.length}\n`,
      },
    ],
  }
}

function generateReact19(doc: DesignDoc): CodeBundle {
  const name = safeName(doc.name)
  const comp = name.replace(/(^|[-_])(\w)/g, (_, __, c) => c.toUpperCase()) || 'Page'
  return {
    target: 'react19',
    notes: ['MVP 模板：React 19 + TS + zod；可接 shadcn/ui 组件映射。'],
    files: [
      {
        path: `src/pages/${comp}.tsx`,
        content: `import { z } from 'zod'\n\nconst PageSchema = z.object({\n  title: z.string().default(${JSON.stringify(doc.name || 'Page')})\n})\n\nexport type PageProps = z.infer<typeof PageSchema>\n\nexport default function ${comp}(props: Partial<PageProps>) {\n  const parsed = PageSchema.parse({ title: ${JSON.stringify(doc.name || 'Page')}, ...props })\n  return (\n    <div style={{ position: 'relative', width: ${doc.width}, minHeight: ${doc.height}, background: ${JSON.stringify(doc.background)}, overflow: 'hidden' }}>\n      {/* TODO: map DesignDoc nodes to shadcn/ui components */}\n      <h1 style={{ padding: 16 }}>{parsed.title}</h1>\n    </div>\n  )\n}\n`,
      },
      {
        path: 'README.md',
        content: `# React19 Export\n\n- Stack: React 19 + TypeScript + zod + shadcn/ui (target)\n- Source page: ${doc.name}\n- Nodes: ${doc.nodes.length}\n`,
      },
    ],
  }
}

function generateNest(doc: DesignDoc): CodeBundle {
  const name = safeName(doc.name)
  return {
    target: 'nestjs',
    notes: ['MVP 模板：NestJS + PostgreSQL(TypeORM) + Redis + Kafka 骨架。'],
    files: [
      {
        path: `src/modules/${name}/${name}.module.ts`,
        content: `import { Module } from '@nestjs/common'\nimport { ${toPascal(name)}Controller } from './${name}.controller'\nimport { ${toPascal(name)}Service } from './${name}.service'\n\n@Module({\n  controllers: [${toPascal(name)}Controller],\n  providers: [${toPascal(name)}Service],\n})\nexport class ${toPascal(name)}Module {}\n`,
      },
      {
        path: `src/modules/${name}/${name}.controller.ts`,
        content: `import { Body, Controller, Get, Post } from '@nestjs/common'\nimport { ${toPascal(name)}Service } from './${name}.service'\nimport { Create${toPascal(name)}Dto } from './${name}.dto'\n\n@Controller('${name}')\nexport class ${toPascal(name)}Controller {\n  constructor(private readonly svc: ${toPascal(name)}Service) {}\n\n  @Get()\n  list() { return this.svc.list() }\n\n  @Post()\n  create(@Body() dto: Create${toPascal(name)}Dto) { return this.svc.create(dto) }\n}\n`,
      },
      {
        path: `src/modules/${name}/${name}.service.ts`,
        content: `import { Injectable } from '@nestjs/common'\n\n@Injectable()\nexport class ${toPascal(name)}Service {\n  private items: any[] = []\n  list() { return this.items }\n  create(dto: any) { const item = { id: Date.now().toString(), ...dto }; this.items.push(item); return item }\n}\n`,
      },
      {
        path: `src/modules/${name}/${name}.dto.ts`,
        content: `import { z } from 'zod'\n\nexport const Create${toPascal(name)}Schema = z.object({\n  name: z.string().min(1),\n})\n\nexport type Create${toPascal(name)}Dto = z.infer<typeof Create${toPascal(name)}Schema>\n`,
      },
      {
        path: 'docker-compose.backend.yml',
        content: `services:\n  postgres:\n    image: postgres:16-alpine\n    environment:\n      POSTGRES_PASSWORD: postgres\n      POSTGRES_DB: app\n    ports: [\"5432:5432\"]\n  redis:\n    image: redis:7-alpine\n    ports: [\"6379:6379\"]\n  kafka:\n    image: bitnami/kafka:3.9\n    ports: [\"9092:9092\"]\n`,
      },
      {
        path: 'README.md',
        content: `# NestJS Backend Template\n\n- Stack: NestJS + PostgreSQL + Redis + Kafka\n- Generated from page: ${doc.name}\n- Next: wire TypeORM entity/repository, Redis cache, Kafka producer/consumer.\n`,
      },
    ],
  }
}

function generateFastApi(doc: DesignDoc): CodeBundle {
  const name = safeName(doc.name)
  return {
    target: 'fastapi',
    notes: ['MVP 模板：FastAPI + Pydantic 分层骨架。'],
    files: [
      {
        path: 'app/main.py',
        content: `from fastapi import FastAPI\nfrom app.routers import ${name}\n\napp = FastAPI(title=${JSON.stringify(doc.name || 'Generated API')})\napp.include_router(${name}.router, prefix='/${name}', tags=['${name}'])\n`,
      },
      {
        path: `app/routers/${name}.py`,
        content: `from fastapi import APIRouter\nfrom pydantic import BaseModel\n\nrouter = APIRouter()\n\nclass Item(BaseModel):\n    name: str\n\nitems: list[Item] = []\n\n@router.get('')\ndef list_items():\n    return items\n\n@router.post('')\ndef create_item(item: Item):\n    items.append(item)\n    return item\n`,
      },
      {
        path: 'requirements.txt',
        content: 'fastapi==0.115.6\nuvicorn[standard]==0.32.1\npydantic==2.10.3\n',
      },
      {
        path: 'README.md',
        content: `# FastAPI Template\n\n- Stack: FastAPI + Pydantic\n- Generated from page: ${doc.name}\n`,
      },
    ],
  }
}

function toPascal(s: string) {
  return s.split(/[^a-zA-Z0-9]+/).filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1)).join('') || 'Page'
}
