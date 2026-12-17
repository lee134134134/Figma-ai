'use strict'
/**
 * API 端到端冒烟测试（Node 内置 test runner，无额外依赖）。
 *
 * 需要一个可丢弃的 Postgres 测试库：
 *   TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/runui_ai_test \
 *     pnpm --filter @runui-ai/api test
 *
 * 未设置 TEST_DATABASE_URL 时自动跳过，不触碰任何真实库。
 * 库名必须包含 "test"，否则拒绝运行（防止误清库）。
 */
const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync, spawn } = require('node:child_process')
const path = require('node:path')
const { PrismaClient } = require('@prisma/client')

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL
const PORT = Number(process.env.TEST_PORT || 3210)
const BASE = `http://127.0.0.1:${PORT}/api`
const CWD = path.resolve(__dirname, '..')

let child = null
let prisma = null
let serverLogs = ''

function assertDisposable(url) {
  const dbName = new URL(url).pathname.replace(/^\//, '')
  if (!/test/i.test(dbName)) {
    throw new Error(`拒绝在非测试库上运行：${dbName}（库名必须包含 "test"）`)
  }
}

function startServer() {
  const env = {
    ...process.env,
    DATABASE_URL: TEST_DATABASE_URL,
    PORT: String(PORT),
    AI_PROVIDER: 'opencode',
    AI_MODEL: 'glm-5.3-flash',
  }
  child = spawn(process.execPath, ['dist/main.js'], { cwd: CWD, env, stdio: ['ignore', 'pipe', 'pipe'] })
  const collect = (chunk) => { serverLogs += chunk.toString() }
  child.stdout.on('data', collect)
  child.stderr.on('data', collect)
}

async function waitForHealth(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/health`)
      if (res.ok) return
    } catch {
      /* not ready */
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`API 未在 ${timeoutMs}ms 内就绪:\n${serverLogs.slice(-2000)}`)
}

async function json(res) {
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`响应不是 JSON (${res.status}): ${text.slice(0, 300)}`)
  }
}

const skip = TEST_DATABASE_URL ? false : '未设置 TEST_DATABASE_URL'

before(async () => {
  if (skip) return
  assertDisposable(TEST_DATABASE_URL)
  execFileSync(path.join(CWD, 'node_modules/.bin/prisma'), ['migrate', 'deploy'], {
    cwd: CWD,
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: 'inherit',
  })
  prisma = new PrismaClient({ datasources: { db: { url: TEST_DATABASE_URL } } })
  // 从空库开始，触发启动种子逻辑
  await prisma.page.deleteMany()
  await prisma.project.deleteMany()
  await prisma.aiSetting.deleteMany()
  startServer()
  await waitForHealth()
})

after(async () => {
  if (prisma) await prisma.$disconnect()
  if (child) {
    child.kill('SIGTERM')
    await new Promise((resolve) => child.once('exit', resolve))
  }
})

test('健康检查 + 空库启动种子', { skip, timeout: 15000 }, async () => {
  const health = await json(await fetch(`${BASE}/health`))
  assert.deepEqual(health, { ok: true })

  const projects = await json(await fetch(`${BASE}/projects`))
  assert.equal(projects.length, 1)
  assert.equal(projects[0].name, '欢迎使用 RunUI AI')
  assert.equal(projects[0].pageCount, 1)
})

test('项目 CRUD + UUID 校验', { skip, timeout: 15000 }, async () => {
  const created = await json(
    await fetch(`${BASE}/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '冒烟项目' }),
    }),
  )
  assert.match(created.id, /^[0-9a-f-]{36}$/)
  assert.equal(created.name, '冒烟项目')

  const detail = await json(await fetch(`${BASE}/projects/${created.id}`))
  assert.equal(detail.pages.length, 1)
  assert.equal(detail.pages[0].name, '页面 1')
  assert.equal(detail.pages[0].doc.name, '页面 1')

  const patched = await json(
    await fetch(`${BASE}/projects/${created.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '冒烟项目改名' }),
    }),
  )
  assert.equal(patched.name, '冒烟项目改名')

  assert.equal((await fetch(`${BASE}/projects/not-a-uuid`)).status, 404)
  assert.equal(
    (await fetch(`${BASE}/projects/00000000-0000-4000-8000-000000000000`)).status,
    404,
  )

  const del = await json(await fetch(`${BASE}/projects/${created.id}`, { method: 'DELETE' }))
  assert.deepEqual(del, { ok: true })
  assert.equal((await fetch(`${BASE}/projects/${created.id}`)).status, 404)
})

test('页面 CRUD：doc 保存/回读、非法 doc 422、删除', { skip, timeout: 15000 }, async () => {
  const project = await json(
    await fetch(`${BASE}/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '页面测试' }),
    }),
  )

  const validDoc = {
    name: '第二页',
    width: 800,
    height: 600,
    background: '#ffffff',
    nodes: [{ id: 'n1', type: 'rect', name: '方块', x: 0, y: 0, width: 100, height: 50, fill: '#ff0000' }],
  }
  const page = await json(
    await fetch(`${BASE}/projects/${project.id}/pages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '第二页', doc: validDoc }),
    }),
  )
  assert.equal(page.projectId, project.id)
  assert.equal(page.doc.nodes.length, 1)

  const patched = await json(
    await fetch(`${BASE}/pages/${page.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '第二页改名', doc: { ...validDoc, name: '第二页改名' } }),
    }),
  )
  assert.equal(patched.name, '第二页改名')

  const detail = await json(await fetch(`${BASE}/projects/${project.id}`))
  assert.equal(detail.pages.length, 2)

  const bad = await fetch(`${BASE}/pages/${page.id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ doc: { nodes: 'nope' } }),
  })
  assert.equal(bad.status, 422)

  assert.equal((await fetch(`${BASE}/pages/not-a-uuid`, { method: 'DELETE' })).status, 404)
  assert.deepEqual(await json(await fetch(`${BASE}/pages/${page.id}`, { method: 'DELETE' })), { ok: true })

  await fetch(`${BASE}/projects/${project.id}`, { method: 'DELETE' })
})

test('删除项目级联删除页面', { skip, timeout: 15000 }, async () => {
  const project = await json(
    await fetch(`${BASE}/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '级联测试' }),
    }),
  )
  const detail = await json(await fetch(`${BASE}/projects/${project.id}`))
  const pageId = detail.pages[0].id
  assert.equal(await prisma.page.count({ where: { id: pageId } }), 1)

  await fetch(`${BASE}/projects/${project.id}`, { method: 'DELETE' })
  assert.equal(await prisma.page.count({ where: { id: pageId } }), 0)
})

test('AI 设置持久化：并发写入仍只有一行 global', { skip, timeout: 20000 }, async () => {
  const put = (body) =>
    fetch(`${BASE}/ai/settings`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

  await put({ provider: 'opencode', model: 'test-model', providers: { openai: { apiKey: 'sk-test' } } })
  await Promise.all(Array.from({ length: 8 }, (_, i) => put({ model: `m${i}` })))

  const rows = await prisma.aiSetting.findMany()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].id, 'global')
  assert.equal(rows[0].data.activeProvider, 'opencode')
  assert.equal(rows[0].data.overrides.openai.apiKey, 'sk-test')
})
