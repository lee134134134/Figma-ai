'use strict'
/**
 * ImageGenService 单元测试（node --test，不依赖数据库/模型）。
 * 用 node 伪造 sana_generate.py：只需解析 --out 并写文件/退出/挂起。
 * 运行：pnpm --filter @runui-ai/api test（先 build）
 */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { ImageGenService } = require('../dist/ai/image-gen.service.js')
const { normalizeDesignDoc } = require('@runui-ai/shared')

const ENV_KEYS = ['IMAGE_GEN_ENABLED', 'IMAGE_GEN_SCRIPT', 'IMAGE_GEN_PYTHON', 'IMAGE_GEN_MAX_IMAGES', 'IMAGE_GEN_TIMEOUT_MS', 'IMAGE_GEN_STEPS', 'IMAGE_GEN_SEED', 'IMAGE_GEN_MODEL']

function withEnv(vars, fn) {
  const saved = {}
  for (const k of ENV_KEYS) { saved[k] = process.env[k]; delete process.env[k] }
  Object.assign(process.env, vars)
  return Promise.resolve().then(fn).finally(() => {
    for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] }
  })
}

function makeDoc() {
  return {
    name: '测试页',
    width: 800,
    height: 600,
    background: '#ffffff',
    nodes: [
      { id: 'txt_1', type: 'text', name: '标题', x: 20, y: 20, width: 300, height: 40, text: 'Hello' },
      { id: 'img_big', type: 'image', name: 'Hero 图', x: 20, y: 80, width: 320, height: 200 },
      { id: 'img_small', type: 'image', name: '小图标', x: 400, y: 80, width: 40, height: 40 },
    ],
  }
}

function fakeScript(dir, body) {
  const file = path.join(dir, 'fake_sana.js')
  writeFileSync(file, body)
  return file
}

test('IMAGE_GEN_ENABLED=0 时行为与现在完全一致（不补图、无 warning）', () =>
  withEnv({ IMAGE_GEN_ENABLED: '0' }, async () => {
    const doc = makeDoc()
    const result = await new ImageGenService().generateForDoc(doc, '登录页')
    assert.equal(result.filled, 0)
    assert.deepEqual(result.warnings, [])
    assert.equal(doc.nodes[1].src, undefined)
  }))

test('开启后只给大图补 data URL，且 normalizeDesignDoc 不丢 src', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'fake-sana-'))
  try {
    const script = fakeScript(dir, `
      const fs = require('fs')
      const args = process.argv.slice(2)
      const out = args[args.indexOf('--out') + 1]
      fs.writeFileSync(out, Buffer.from([0xff,0xd8,0xff,0xe0,0xff,0xd9]))
    `)
    await withEnv({ IMAGE_GEN_ENABLED: '1', IMAGE_GEN_SCRIPT: script, IMAGE_GEN_PYTHON: process.execPath, IMAGE_GEN_MAX_IMAGES: '1' }, async () => {
      const doc = makeDoc()
      const result = await new ImageGenService().generateForDoc(doc, '登录页')
      assert.equal(result.filled, 1)
      assert.deepEqual(result.warnings, [])
      assert.match(doc.nodes[1].src, /^data:image\/jpeg;base64,/)
      assert.equal(doc.nodes[2].src, undefined, '小于阈值的节点不补图')
      const normalized = normalizeDesignDoc(doc)
      assert.match(normalized.nodes[1].src, /^data:image\/jpeg;base64,/, 'normalize 后 src 保留')
    })
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('生成失败时设计稿仍可用，只记 warning 并保留占位', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'fake-sana-'))
  try {
    const script = fakeScript(dir, `process.stderr.write('boom'); process.exit(3)`)
    await withEnv({ IMAGE_GEN_ENABLED: '1', IMAGE_GEN_SCRIPT: script, IMAGE_GEN_PYTHON: process.execPath }, async () => {
      const doc = makeDoc()
      const result = await new ImageGenService().generateForDoc(doc, '登录页')
      assert.equal(result.filled, 0)
      assert.equal(result.warnings.length, 1)
      assert.match(result.warnings[0], /退出码 3/)
      assert.equal(doc.nodes[1].src, undefined)
    })
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('超时会 kill 子进程并记 warning', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'fake-sana-'))
  try {
    const script = fakeScript(dir, `setTimeout(() => {}, 60000)`)
    await withEnv({ IMAGE_GEN_ENABLED: '1', IMAGE_GEN_SCRIPT: script, IMAGE_GEN_PYTHON: process.execPath, IMAGE_GEN_TIMEOUT_MS: '300' }, async () => {
      const started = Date.now()
      const result = await new ImageGenService().generateForDoc(makeDoc(), '登录页')
      assert.equal(result.filled, 0)
      assert.match(result.warnings[0], /超时/)
      assert.ok(Date.now() - started < 10000, '超时后应尽快返回')
    })
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
