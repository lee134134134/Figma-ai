'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { parseImagePlan, sanitizeSvg, svgToDataUrl } = require('../dist/ai/image-plan.js')

const doc = {
  id: 'd1', name: '登录页', width: 1440, height: 900, background: '#fff',
  nodes: [
    { id: 'f1', type: 'frame', name: 'Hero', x: 0, y: 0, width: 1440, height: 900, children: [
      { id: 'img_hero', type: 'image', name: '主视觉', x: 100, y: 100, width: 600, height: 400 },
      { id: 'txt_1', type: 'text', name: '标题', x: 100, y: 40, width: 300, height: 40, text: '欢迎' },
    ] }
  ]
}

test('parseImagePlan: 只保留合法 image nodeId 和 engine', () => {
  const raw = '```json\n{"version":1,"items":[{"nodeId":"img_hero","engine":"svg","prompt":"clean flat hero illustration","negativePrompt":"text, watermark"},{"nodeId":"txt_1","engine":"sana","prompt":"bad"},{"nodeId":"missing","engine":"svg","prompt":"x"}]}\n```'
  const plan = parseImagePlan(raw, doc)
  assert.equal(plan.version, 1)
  assert.equal(plan.items.length, 1)
  assert.equal(plan.items[0].nodeId, 'img_hero')
  assert.equal(plan.items[0].engine, 'svg')
  assert.match(plan.items[0].prompt, /hero/)
})

test('sanitizeSvg: 移除 script/on* 并保留安全 SVG', () => {
  const dirty = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><script>alert(1)</script><rect x="0" y="0" width="100" height="100" fill="#fff" onclick="evil()"/><circle cx="50" cy="50" r="20" fill="url(#g)"/><defs><linearGradient id="g"><stop offset="0%" stop-color="#00f"/></linearGradient></defs></svg>`
  const clean = sanitizeSvg(dirty)
  assert.ok(!/script/i.test(clean))
  assert.ok(!/onclick/i.test(clean))
  assert.ok(/<rect/.test(clean))
  assert.ok(/linearGradient/i.test(clean))
  const url = svgToDataUrl(clean)
  assert.match(url, /^data:image\/svg\+xml;charset=UTF-8,/)
})
