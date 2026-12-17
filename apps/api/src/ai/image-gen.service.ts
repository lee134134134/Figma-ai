import { Injectable } from '@nestjs/common'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { flattenNodes } from '@runui-ai/shared'
import type { DesignDoc, DesignNode } from '@runui-ai/shared'
import type { ImagePlan, ImagePlanItem } from './image-plan'
import { buildDefaultImagePrompt, pickImageNodes, sanitizeSvg, svgToDataUrl } from './image-plan'

export interface ImageGenResult {
  filled: number
  warnings: string[]
  assets: ImageAssetResult[]
}

export interface ImageAssetResult {
  nodeId: string
  engine: 'svg' | 'sana' | 'skip'
  status: 'ok' | 'skipped' | 'error'
  elapsedMs: number
  message?: string
  src?: string
}

/** 只给"大图"补素材：小于 120×120 的节点用渐变占位即可 */
const MIN_AREA = 120 * 120
/** normalize.ts 对 image src 的长度上限 */
const SRC_LIMIT = 500000
const NEGATIVE_PROMPT = 'text, letters, watermark, logo, UI screenshot, blurry, low quality, deformed'
const DEFAULT_MODEL = 'Efficient-Large-Model/Sana_600M_512px_diffusers'

/**
 * 图片素材补全（P0/P1）。
 * - 默认关闭（IMAGE_GEN_ENABLED=0），行为与旧版完全一致；
 * - 支持 plan 驱动：svg（LLM生成）/sana（本地脚本）/skip；
 * - 任何失败都只记 warning，保留渐变占位，绝不阻塞设计稿生成。
 */
@Injectable()
export class ImageGenService {
  private cache = new Map<string, string>()
  private sanaLock: Promise<void> = Promise.resolve()

  enabled(): boolean {
    return process.env.IMAGE_GEN_ENABLED === '1'
  }

  svgEnabled(): boolean {
    const v = process.env.IMAGE_GEN_SVG_ENABLED
    if (v === '0') return false
    return true
  }

  providerMode(): 'svg' | 'sana' | 'auto' {
    const v = (process.env.IMAGE_GEN_PROVIDER || 'sana').toLowerCase()
    if (v === 'svg' || v === 'sana' || v === 'auto') return v
    return 'sana'
  }

  /** 找到仓库内 apps/ai-service/scripts/sana_generate.py（支持从仓库根或 apps/api 启动） */
  private scriptPath(): string {
    if (process.env.IMAGE_GEN_SCRIPT) return resolve(process.env.IMAGE_GEN_SCRIPT)
    let dir = process.cwd()
    for (let i = 0; i < 6; i++) {
      const candidate = join(dir, 'apps/ai-service/scripts/sana_generate.py')
      if (existsSync(candidate)) return candidate
      const parent = resolve(dir, '..')
      if (parent === dir) break
      dir = parent
    }
    return resolve(process.cwd(), 'apps/ai-service/scripts/sana_generate.py')
  }

  private pythonPath(): string {
    if (process.env.IMAGE_GEN_PYTHON) return process.env.IMAGE_GEN_PYTHON
    const venv = resolve(this.scriptPath(), '../../.venv-sana/bin/python')
    return existsSync(venv) ? venv : 'python3'
  }

  private cacheKey(parts: Record<string, unknown>): string {
    return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
  }

  private getCache(key: string): string | undefined {
    return this.cache.get(key)
  }

  private setCache(key: string, value: string) {
    // simple bounded cache
    if (this.cache.size > 50) {
      const first = this.cache.keys().next().value
      if (first) this.cache.delete(first)
    }
    this.cache.set(key, value)
  }

  async generateForDoc(doc: DesignDoc, userPrompt: string, plan?: ImagePlan): Promise<ImageGenResult> {
    const warnings: string[] = []
    const assets: ImageAssetResult[] = []
    if (!this.enabled()) return { filled: 0, warnings, assets }

    const maxImages = Math.max(1, Number(process.env.IMAGE_GEN_MAX_IMAGES) || 1)
    const mode = this.providerMode()

    // Plan-driven path
    if (plan && Array.isArray(plan.items) && plan.items.length) {
      let filled = 0
      for (const item of plan.items) {
        if (filled >= maxImages) break
        if (item.engine === 'skip') {
          assets.push({ nodeId: item.nodeId, engine: 'skip', status: 'skipped', elapsedMs: 0, message: 'skipped by plan' })
          continue
        }
        const node = flattenNodes(doc.nodes).find((n) => n.id === item.nodeId && n.type === 'image') as DesignNode | undefined
        if (!node) {
          warnings.push(`image plan: node ${item.nodeId} 不存在，跳过`)
          assets.push({ nodeId: item.nodeId, engine: item.engine, status: 'skipped', elapsedMs: 0, message: 'node not found' })
          continue
        }
        if (node.src) {
          assets.push({ nodeId: item.nodeId, engine: item.engine, status: 'skipped', elapsedMs: 0, message: 'node already has src' })
          continue
        }
        const engine = this.resolveEngine(item.engine, mode)
        if (engine === 'skip') {
          assets.push({ nodeId: item.nodeId, engine: 'skip', status: 'skipped', elapsedMs: 0, message: 'engine disabled' })
          continue
        }
        const r = await this.generateForNode(doc, node, userPrompt, { ...item, engine })
        assets.push(r)
        if (r.status === 'ok' && r.src) { filled++ }
        if (r.status === 'error' && r.message) warnings.push(`image "${node.name}"：${r.message}（保留渐变占位）`)
      }
      return { filled, warnings, assets }
    }

    // Legacy/default path (backward compatible)
    const candidates = pickImageNodes(doc, maxImages)
    if (candidates.length === 0) return { filled: 0, warnings, assets }

    let filled = 0
    for (const node of candidates) {
      const engine = this.resolveEngine('sana', mode)
      // Legacy default was sana; in auto mode with svg enabled prefer svg? Keep legacy as sana to avoid breaking tests.
      // But if provider is explicitly svg/auto and svg enabled, use svg only when plan provides svg; legacy has no svg generator here.
      const actual: 'svg' | 'sana' = engine === 'svg' ? 'svg' : 'sana'
      if (actual === 'svg') {
        // No LLM svg in this legacy path; skip to sana fallback when available.
        if (mode === 'svg') {
          warnings.push(`image "${node.name}"：SVG 引擎需要 image plan/LLM，已跳过`)
          assets.push({ nodeId: node.id, engine: 'svg', status: 'skipped', elapsedMs: 0, message: 'svg requires plan' })
          continue
        }
      }
      const r = await this.generateSanaForNode(doc, node, userPrompt)
      assets.push(r)
      if (r.status === 'ok') filled++
      if (r.status === 'error' && r.message) warnings.push(`image "${node.name}"：${r.message}（保留渐变占位）`)
    }
    return { filled, warnings, assets }
  }

  resolveEngine(requested: 'svg' | 'sana' | 'skip', mode: 'svg' | 'sana' | 'auto'): 'svg' | 'sana' | 'skip' {
    if (requested === 'skip') return 'skip'
    if (mode === 'svg') return this.svgEnabled() ? 'svg' : 'skip'
    if (mode === 'sana') return requested === 'sana' || requested === 'svg' ? 'sana' : 'sana'
    // auto
    if (requested === 'svg') return this.svgEnabled() ? 'svg' : (this.enabled() ? 'sana' : 'skip')
    if (requested === 'sana') return this.enabled() ? 'sana' : (this.svgEnabled() ? 'svg' : 'skip')
    return 'skip'
  }

  async generateForNode(doc: DesignDoc, node: DesignNode, userPrompt: string, planItem?: ImagePlanItem): Promise<ImageAssetResult> {
    const engine = (planItem?.engine || 'sana') as 'svg' | 'sana' | 'skip'
    if (engine === 'skip') return { nodeId: node.id, engine: 'skip', status: 'skipped', elapsedMs: 0 }
    if (engine === 'svg') return this.generateSvgForNode(doc, node, userPrompt, planItem)
    return this.generateSanaForNode(doc, node, userPrompt, planItem)
  }

  /** Direct SVG application (SVG content already generated, e.g. by LLM). */
  applySvgToNode(node: DesignNode, svg: string): ImageAssetResult {
    const started = Date.now()
    try {
      const cleaned = sanitizeSvg(svg)
      const dataUrl = svgToDataUrl(cleaned)
      if (dataUrl.length >= SRC_LIMIT) {
        return { nodeId: node.id, engine: 'svg', status: 'error', elapsedMs: Date.now() - started, message: 'SVG 超过 src 长度上限' }
      }
      node.src = dataUrl
      return { nodeId: node.id, engine: 'svg', status: 'ok', elapsedMs: Date.now() - started, src: dataUrl }
    } catch (e: any) {
      return { nodeId: node.id, engine: 'svg', status: 'error', elapsedMs: Date.now() - started, message: e?.message || 'SVG 应用失败' }
    }
  }

  private async generateSvgForNode(_doc: DesignDoc, _node: DesignNode, _userPrompt: string, _planItem?: ImagePlanItem): Promise<ImageAssetResult> {
    // SVG generation requires LLM; this method is a placeholder when called without pre-generated SVG.
    // AiService handles LLM->SVG and then calls applySvgToNode.
    return { nodeId: _node.id, engine: 'svg', status: 'skipped', elapsedMs: 0, message: 'SVG 需要 LLM 生成（使用 /api/ai/images/generate）' }
  }

  async generateSanaForNode(doc: DesignDoc, node: DesignNode, userPrompt: string, planItem?: ImagePlanItem): Promise<ImageAssetResult> {
    const started = Date.now()
    const prompt = planItem?.prompt || buildDefaultImagePrompt(doc, node, userPrompt)
    const negative = planItem?.negativePrompt || NEGATIVE_PROMPT
    const width = clampRound32(node.width)
    const height = clampRound32(node.height)
    const steps = Number(process.env.IMAGE_GEN_STEPS) || 12
    const seed = Number(process.env.IMAGE_GEN_SEED) || 42
    const model = process.env.IMAGE_GEN_MODEL || DEFAULT_MODEL
    const key = this.cacheKey({ engine: 'sana', model, prompt, negative, width, height, steps, seed })
    const cached = this.getCache(key)
    if (cached) {
      if (cached.length < SRC_LIMIT) {
        node.src = cached
        return { nodeId: node.id, engine: 'sana', status: 'ok', elapsedMs: Date.now() - started, src: cached }
      }
    }

    const timeoutMs = Number(process.env.IMAGE_GEN_TIMEOUT_MS) || 180_000
    const workDir = mkdtempSync(join(tmpdir(), 'sana-'))
    const outFile = join(workDir, 'out.jpg')
    try {
      // Concurrency lock: only one Sana task at a time
      await this.withSanaLock(async () => {
        await this.runSana(prompt, negative, width, height, outFile, timeoutMs, steps, seed, model)
      })
      const buf = readFileSync(outFile)
      if (buf.length < 3 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
        return { nodeId: node.id, engine: 'sana', status: 'error', elapsedMs: Date.now() - started, message: 'Sana 输出不是有效 JPEG' }
      }
      const dataUrl = `data:image/jpeg;base64,${buf.toString('base64')}`
      if (dataUrl.length >= SRC_LIMIT) {
        return { nodeId: node.id, engine: 'sana', status: 'error', elapsedMs: Date.now() - started, message: '生成图超过 src 长度上限' }
      }
      node.src = dataUrl
      this.setCache(key, dataUrl)
      // also persist to disk cache for reuse across restarts (best effort)
      this.persistCache(key, dataUrl)
      return { nodeId: node.id, engine: 'sana', status: 'ok', elapsedMs: Date.now() - started, src: dataUrl }
    } catch (e: any) {
      const msg = e?.message || '生成失败'
      return { nodeId: node.id, engine: 'sana', status: 'error', elapsedMs: Date.now() - started, message: msg }
    } finally {
      rmSync(workDir, { recursive: true, force: true })
    }
  }

  private async withSanaLock<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void
    const next = new Promise<void>((r) => { release = r })
    const prev = this.sanaLock
    this.sanaLock = prev.then(() => next)
    await prev
    try {
      return await fn()
    } finally {
      release()
    }
  }

  private persistCache(key: string, dataUrl: string) {
    try {
      const dir = resolve(this.scriptPath(), '../../.cache/image-gen')
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, `${key}.txt`), dataUrl, 'utf-8')
    } catch { /* best effort */ }
  }

  loadPersistedCache(key: string): string | undefined {
    try {
      const dir = resolve(this.scriptPath(), '../../.cache/image-gen')
      const p = join(dir, `${key}.txt`)
      if (existsSync(p)) {
        const v = readFileSync(p, 'utf-8')
        if (v.startsWith('data:image/')) return v
      }
    } catch { /* ignore */ }
    return undefined
  }

  private runSana(prompt: string, negative: string, width: number, height: number, outFile: string, timeoutMs: number, steps: number, seed: number, model: string): Promise<void> {
    return new Promise((resolvePromise, reject) => {
      const args = [
        this.scriptPath(),
        '--prompt', prompt,
        '--negative', negative,
        '--width', String(width),
        '--height', String(height),
        '--steps', String(steps),
        '--seed', String(seed),
        '--out', outFile,
      ]
      if (model) args.push('--model', model)
      const child = spawn(this.pythonPath(), args, { stdio: ['ignore', 'ignore', 'pipe'] })
      let stderr = ''
      let timedOut = false
      child.stderr.on('data', (chunk) => {
        stderr = (stderr + chunk.toString()).slice(-2000)
      })
      const timer = setTimeout(() => {
        timedOut = true
        child.kill('SIGTERM')
        setTimeout(() => child.kill('SIGKILL'), 5_000)
      }, timeoutMs)
      child.on('error', (e) => {
        clearTimeout(timer)
        reject(e)
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        if (timedOut) return reject(new Error(`超时 ${timeoutMs}ms`))
        if (code !== 0) return reject(new Error(`sana 退出码 ${code}: ${stderr.slice(-300)}`))
        resolvePromise()
      })
    })
  }
}

/** 尺寸对齐到 32 的倍数并限制在 Sana 的 CPU 友好区间 */
function clampRound32(v: number): number {
  return Math.min(512, Math.max(256, Math.round(v / 32) * 32))
}
