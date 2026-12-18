import { HttpException, Injectable } from '@nestjs/common'
import { extractJsonLoose, normalizeDesignDoc, exportHtml, createNode, flattenNodes, generateCodeBundle } from '@runui-ai/shared'
import type { DesignDoc, DesignNode } from '@runui-ai/shared'
import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import { AiGenerateDto, AiSettingsDto } from './dto'
import type { AiSettingsData, AiOverrideConfig } from './settings.types'
import { ImageGenService } from './image-gen.service'
import type { ImageAssetResult } from './image-gen.service'
import {
  DEFAULT_PROVIDERS,
  ProviderDef,
  KeySource,
  findOpencodeAuthKey,
  resolveProviderKey,
} from './providers'
import {
  EDIT_MODE_APPENDIX,
  SYSTEM_PROMPT,
  buildCreateUserMessage,
  buildEditUserMessage,
} from './prompt'
import {
  buildSectionPrompt,
  collectPalette,
  mergeSectionDocs,
  planSections,
} from './sections'
import type { SectionPart } from './sections'
import {
  buildImagePlanPrompt,
  parseImagePlan,
  buildSvgPrompt,
  parseSvgAsset,
  sanitizeSvg,
  svgToDataUrl,
  buildDefaultImagePrompt,
  pickImageNodes,
} from './image-plan'
import type { ImagePlan } from './image-plan'

const COMPLETION_TIMEOUT_MS = 90_000
/** 免费推理模型出 JSON 设计稿较慢（实测 80-160s），给单次调用更宽的预算 */
const FREE_MODEL_TIMEOUT_MS = 300_000
/** 剩余预算低于该值就不再发起新一轮（质量重试/换模型）调用；一次完整生成约需 200s+ */
const MIN_RETRY_BUDGET_MS = 200_000
const GENERATE_DEADLINE_MS = 420_000
/** 复杂页面 JSON 实测可达 15k tokens（含推理），上限放宽避免截断导致解析失败 */
const COMPLETION_MAX_TOKENS = 24_000
const MODELS_DISCOVERY_TIMEOUT_MS = 4_000
const MODELS_CACHE_MS = 5 * 60 * 1000

/** OpenCode Go 会按 UA 判别客户端；用我们自己的身份而非通用 SDK 名（HTTP 头仅限 ASCII） */
const CLIENT_UA = 'runui-ai-web/2.0 (+https://github.com/runui-ai/monorepo; local)'

export interface ProviderSnapshot {
  id: string
  label: string
  type: string
  defaultModel: string
  models: string[]
  hasKey: boolean
  keySource: KeySource
  configured: boolean
}

export interface ProvidersSnapshot {
  providers: ProviderSnapshot[]
  active: { provider: string; model: string }
}

type DesignFixTask = { id: string; status: string; iteration: number; maxIterations: number; passed: boolean; failures: any[]; history: any[]; doc?: DesignDoc; stopRequested?: boolean; pauseRequested?: boolean; updatedAt: string; message?: string }

type ImageTask = {
  id: string
  status: 'queued' | 'running' | 'done' | 'failed'
  nodeId: string
  engine: string
  createdAt: string
  updatedAt: string
  elapsedMs?: number
  src?: string
  warning?: string
  error?: string
}

type SectionTask = {
  id: string
  status: 'running' | 'done' | 'error'
  startedAt: number
  updatedAt: number
  width: number
  name: string
  background: string
  model: string
  sections: Array<{ name: string; status: 'pending' | 'running' | 'done' | 'failed'; ms?: number; error?: string }>
  /** 每完成一个栏目即更新为当前拼接结果，可渐进渲染 */
  doc?: DesignDoc
  error?: string
}

@Injectable()
export class AiService {
  private modelsCache = new Map<string, { models: string[]; at: number }>()
  private designTasks = new Map<string, DesignFixTask>()
  private imageTasks = new Map<string, ImageTask>()
  private sectionTasks = new Map<string, SectionTask>()

  constructor(private readonly prisma: PrismaService, private readonly imageGen: ImageGenService) {}

  // ---------------- settings ----------------

  /** 读取全局设置行；不存在时用 env 启发式初始化并落库 */
  async loadSettings(): Promise<AiSettingsData> {
    let row = await this.prisma.aiSetting.findUnique({ where: { id: 'global' } })
    if (!row) {
      const defaults: AiSettingsData = {
        activeProvider: 'opencode-go',
      }
      defaults.activeModel = this.providerDef('opencode-go').defaultModel
      // 并发/重复启动时的兜底：upsert(update 为空) 不会覆盖已写入的行
      row = await this.prisma.aiSetting.upsert({
        where: { id: 'global' },
        create: { id: 'global', data: defaults as Prisma.InputJsonValue },
        update: {},
      })
    }
    const settings = row ? normalizeSettings(row.data) : defaultsSettings()
    // 强制限制：仅允许 opencode-go 的免费模型
    settings.activeProvider = 'opencode-go'
    const def = this.providerDef('opencode-go')
    const deprecated = new Set(['muse-ember-1.1-free'])
    const candidate = settings.activeModel && /free/i.test(settings.activeModel) ? settings.activeModel : def.defaultModel
    settings.activeModel = deprecated.has(candidate) ? def.defaultModel : candidate
    return settings
  }

  async saveSettings(dto: AiSettingsDto): Promise<AiSettingsData> {
    const current = await this.loadSettings()
    const next: AiSettingsData = { ...current }

    if (dto.provider !== undefined && dto.provider !== '') {
      next.activeProvider = this.normalizeProviderId(dto.provider) || next.activeProvider
    }
    if (dto.model !== undefined && dto.model !== '') {
      next.activeModel = dto.model
    }
    // 切换 provider 但未指定 model 时，跟随新 provider 的默认模型
    if (dto.provider !== undefined && dto.provider !== '' && dto.model === undefined) {
      next.activeModel = this.providerDef(next.activeProvider).defaultModel
    }
    if (!next.activeModel) {
      next.activeModel = this.providerDef(next.activeProvider).defaultModel
    }
    if (dto.providers) {
      const overrides: Record<string, AiOverrideConfig> = { ...(next.overrides || {}) }
      for (const [id, cfg] of Object.entries(dto.providers)) {
        if (!cfg || typeof cfg !== 'object') continue
        const merged: AiOverrideConfig = { ...(overrides[id] || {}) }
        if (cfg.apiKey !== undefined) merged.apiKey = cfg.apiKey === '' ? undefined : cfg.apiKey
        if (cfg.baseUrl !== undefined) merged.baseUrl = cfg.baseUrl
        if (cfg.modelsUrl !== undefined) merged.modelsUrl = cfg.modelsUrl
        if (cfg.model !== undefined) merged.model = cfg.model
        overrides[id] = merged
      }
      next.overrides = overrides
    }
    await this.prisma.aiSetting.upsert({
      where: { id: 'global' },
      create: { id: 'global', data: next as Prisma.InputJsonValue },
      update: { data: next as Prisma.InputJsonValue },
    })
    return next
  }

  // ---------------- providers snapshot ----------------

  /** 生成 effective provider 定义（合并 overrides 中的 baseUrl/modelsUrl；自定义 provider 按配置出现） */
  private effectiveDefs(settings: AiSettingsData): ProviderDef[] {
    const overrides = settings.overrides || {}
    const defs: ProviderDef[] = DEFAULT_PROVIDERS.map((def) => ({
      ...def,
      baseUrl: overrides[def.id]?.baseUrl || def.baseUrl,
      modelsUrl: overrides[def.id]?.modelsUrl || def.modelsUrl,
    }))
    const custom = overrides['custom']
    if (custom && custom.baseUrl && custom.model) {
      defs.push({
        id: 'custom',
        label: '自定义',
        type: 'openai-compat',
        baseUrl: custom.baseUrl,
        modelsUrl: custom.modelsUrl || `${custom.baseUrl.replace(/\/$/, '')}/models`,
        envKey: null,
        defaultModel: custom.model,
        fallbackModels: [custom.model],
        local: false,
      })
    }
    return defs
  }

  private providerDef(id: string | undefined): ProviderDef {
    const def = DEFAULT_PROVIDERS.find((d) => d.id === id)
    if (def) return def
    // 允许 env 里配置自定义 provider（简单兜底）
    return {
      id: id || 'opencode',
      label: id || 'opencode',
      type: 'openai-compat',
      baseUrl: '',
      modelsUrl: undefined,
      envKey: null,
      defaultModel: process.env.AI_MODEL || 'glm-5.3-flash-free',
      fallbackModels: [],
    }
  }

  private normalizeProviderId(id: string | undefined): string | undefined {
    if (!id) return undefined
    return DEFAULT_PROVIDERS.some((d) => d.id === id) || id === 'custom' ? id : undefined
  }

  async getProviders(): Promise<ProvidersSnapshot> {
    const settings = await this.loadSettings()
    const defs = this.effectiveDefs(settings).filter((d) => d.id === 'opencode-go')
    const snapshots = await Promise.all(
      defs.map(async (def) => {
        const { key, source } = resolveProviderKey(def, settings.overrides?.[def.id])
        const discovered = await this.discoverModels(def, key)
        const freeModels = discovered.filter((m) => /free/i.test(m))
        const models = freeModels.length ? freeModels : def.fallbackModels.filter((m) => /free/i.test(m))
        const defaultModel = models.includes(def.defaultModel) ? def.defaultModel : (models[0] || def.defaultModel)
        return <ProviderSnapshot>{
          id: def.id,
          label: def.label,
          type: def.type,
          defaultModel,
          models,
          hasKey: key !== null,
          keySource: source,
          configured: key !== null || def.local === true,
        }
      }),
    )
    const active = this.describeActive(settings, defs, snapshots)
    // 确保 active.model 属于可选的免费模型列表
    const activeSnap = snapshots.find((s) => s.id === active.provider)
    if (activeSnap && activeSnap.models.length > 0 && !activeSnap.models.includes(active.model)) {
      active.model = activeSnap.defaultModel || activeSnap.models[0]
    }
    return { providers: snapshots, active }
  }

  /** active 展示：存储值可用则尊重之；否则取第一个已配置的非本地 provider（Go 订阅优先） */
  private describeActive(
    settings: AiSettingsData,
    defs: ProviderDef[],
    snapshots: ProviderSnapshot[],
  ): { provider: string; model: string } {
    const stored = snapshots.find((s) => s.id === settings.activeProvider)
    if (stored && stored.configured) {
      const isLocal = defs.find((d) => d.id === stored.id)?.local === true
      if (!isLocal || snapshots.every((s) => !s.configured || defs.find((d) => d.id === s.id)?.local)) {
        return { provider: stored.id, model: settings.activeModel || stored.defaultModel }
      }
    }
    const configured = snapshots.filter((s) => {
      const isLocal = defs.find((d) => d.id === s.id)?.local === true
      return s.configured && !isLocal
    })
    const pick = configured[0] || snapshots.find((s) => s.configured) || snapshots[0]
    return {
      provider: pick ? pick.id : settings.activeProvider || 'opencode-go',
      model: pick ? pick.defaultModel || settings.activeModel || 'glm-5.3-flash' : settings.activeModel || 'glm-5.3-flash',
    }
  }

  // ---------------- model discovery ----------------

  private async discoverModels(def: ProviderDef, key: string | null): Promise<string[]> {
    const fallback = def.fallbackModels.length ? def.fallbackModels : [def.defaultModel]
    if (!def.modelsUrl) return fallback
    const cacheKey = `${def.id}|${def.modelsUrl}|${key ? 'k' : '0'}`
    const cached = this.modelsCache.get(cacheKey)
    if (cached && Date.now() - cached.at < MODELS_CACHE_MS) return cached.models

    let models = fallback
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), MODELS_DISCOVERY_TIMEOUT_MS)
      const headers: Record<string, string> = { Accept: 'application/json' }
      if (def.type === 'anthropic') {
        if (key) {
          headers['x-api-key'] = key
          headers['anthropic-version'] = '2023-06-01'
        }
      } else if (key) {
        headers.Authorization = `Bearer ${key}`
      }
      headers['user-agent'] = CLIENT_UA
      if (def.sessionHeader) headers['x-opencode-session'] = randomUUID()
      try {
        const res = await fetch(def.modelsUrl, { headers, signal: controller.signal })
        if (res.ok) {
          const json = (await res.json()) as { data?: Array<{ id?: unknown }> }
          const ids = Array.isArray(json?.data)
            ? json.data
                .map((m) => (typeof m?.id === 'string' ? m.id : ''))
                .filter((s) => s !== '')
            : []
          if (ids.length) models = ids
        }
      } finally {
        clearTimeout(timer)
      }
    } catch {
      // 静默：失败/超时 → fallbackModels
    }
    this.modelsCache.set(cacheKey, { models, at: Date.now() })
    return models
  }

  private evaluateDesignDoc(doc: DesignDoc, dto: AiGenerateDto): string[] {
    const issues: string[] = []
    if (!doc || typeof doc !== 'object') return ['doc 不是对象']
    if (!doc.name || !String(doc.name).trim()) issues.push('缺少页面名称 name')
    if (!Number.isFinite(doc.width) || doc.width < 320) issues.push('width 不合法（应 >= 320）')
    if (!Number.isFinite(doc.height) || doc.height < 320) issues.push('height 不合法（应 >= 320）')
    if (!Array.isArray(doc.nodes)) issues.push('nodes 必须是数组')
    const nodes = Array.isArray(doc.nodes) ? flattenNodes(doc.nodes as any) : []
    if (nodes.length === 0) issues.push('nodes 为空，至少应包含页面主体结构')
    if (nodes.length > 0 && nodes.length < 3) issues.push('节点过少，页面结构不完整（建议包含标题/主体/操作区）')
    const hasText = nodes.some((n: any) => n.type === 'text' && String(n.text || '').trim())
    if (!hasText) issues.push('缺少文本内容节点（text）')
    const hasContainer = nodes.some((n: any) => n.type === 'frame')
    if (!hasContainer && nodes.length > 1) issues.push('建议使用 frame 组织布局层级')
    const overflow = nodes.filter((n: any) => n.x < -200 || n.y < -200 || n.width <= 0 || n.height <= 0)
    if (overflow.length > 0) issues.push(`存在非法尺寸/位置节点 ${overflow.length} 个`)
    // simple prompt keyword coverage check
    const prompt = String(dto.prompt || '').toLowerCase()
    const keywords = ['登录', 'login', '表单', '按钮', '首页', 'dashboard', '列表', '设置']
    const hit = keywords.find((k) => prompt.includes(k.toLowerCase()))
    if (hit && hit.includes('登录') || prompt.includes('login')) {
      const texts = nodes.map((n: any) => String(n.text || '').toLowerCase()).join(' ')
      if (!/登|login|sign/.test(texts)) issues.push('登录场景缺少明确的登录/Sign in 文案')
      if (!nodes.some((n: any) => n.type === 'frame' || n.type === 'rect')) issues.push('登录场景缺少表单容器/输入区域')
    }
    return issues.slice(0, 8)
  }

  // ---------------- generate ----------------

  async generate(dto: AiGenerateDto): Promise<{
    doc: DesignDoc
    provider: string
    model: string
    elapsedMs: number
    usage?: unknown
  }> {
    if (dto.sections && dto.mode !== 'edit') return this.generateSectioned(dto)
    const settings = await this.loadSettings()
    const requested = this.normalizeProviderId(dto.provider)
    const defs = this.effectiveDefs(settings)

    // 仅允许 opencode-go 免费模型
    const chainIds = ['opencode-go']
    const usable = chainIds
      .map((id) => defs.find((d) => d.id === id))
      .filter((d): d is ProviderDef => Boolean(d))
      .filter((d) => resolveProviderKey(d, settings.overrides?.[d.id]).key !== null || d.local === true)
    if (!usable.length) {
      throw new HttpException(
        {
          statusCode: 400,
          message:
            '未检测到任何可用密钥：请在右上角“AI 模型”面板填写，或设置环境变量（OPENCODE_GO_API_KEY 等）',
          provider: requested || settings.activeProvider || '',
          model: dto.model || '',
        },
        400,
      )
    }

    const system = dto.mode === 'edit' ? `${SYSTEM_PROMPT}\n\n${EDIT_MODE_APPENDIX}` : SYSTEM_PROMPT
    const editDoc = dto.mode === 'edit' && dto.doc && typeof dto.doc === 'object' ? dto.doc : null
    const userMessage = editDoc
      ? buildEditUserMessage(dto.prompt, editDoc)
      : buildCreateUserMessage(dto.prompt, dto.width)

    const startedAt = Date.now()
    const tried = new Set<string>()
    let doc: DesignDoc | null = null
    let usage: unknown
    let usedProvider: ProviderDef | null = null
    let usedModel = ''
    let lastErr: unknown = null
    let lastRaw = ''

    // 自动降级：同一 provider 内先按模型梯子尝试（限额时切免费），再换下一个 provider；
    // 模型输出无法解析为设计稿也视为该次失败（免费推理模型输出不稳定）
    const deprecatedModels = new Set(['muse-ember-1.1-free'])
    outer: for (const def of usable) {
      const requestedModelRaw = dto.model || (def.id === settings.activeProvider && settings.activeModel ? settings.activeModel : def.defaultModel)
      const requestedModel = deprecatedModels.has(requestedModelRaw) ? def.defaultModel : requestedModelRaw
      const firstModel = /free/i.test(requestedModel) ? requestedModel : def.defaultModel
      const ladder: string[] = [firstModel]
      if (def.limitFallbackModel && def.limitFallbackModel !== firstModel) ladder.push(def.limitFallbackModel)
      for (const m of def.fallbackModels) {
        if (/free/i.test(m) && !ladder.includes(m) && ladder.length < 4) ladder.push(m)
      }
      for (let mi = 0; mi < ladder.length; mi++) {
        if (tried.size >= 8) break outer
        const model = ladder[mi] as string
        const sig = `${def.id}|${model}`
        if (tried.has(sig)) continue
        tried.add(sig)
        const { key } = resolveProviderKey(def, settings.overrides?.[def.id])
        if (!key && !def.local) continue outer
        // opencode-go/free 模型：loop 生成->校验->反馈修复，收敛后退出
        let parseRetries = 0
        let qualityRetries = 0
        let feedback = ''
        let advance = false
        const maxQualityLoops = (def.id === 'opencode-go' || /free/i.test(model)) ? 2 : 1
        while (!advance) {
          try {
            const remaining = GENERATE_DEADLINE_MS - (Date.now() - startedAt)
            if (remaining < 15_000) {
              throw new HttpException(
                { statusCode: 504, message: `模型生成超时(${Math.round((Date.now() - startedAt) / 1000)}s)：请缩短描述后重试，或稍后再试`, provider: def.id, model },
                504,
              )
            }
            const msg = feedback
              ? `${userMessage}\n\n[上一轮问题反馈，请修复并仅输出完整JSON]\n${feedback}`
              : userMessage
            const callStartedAt = Date.now()
            const { text, rawUsage } = await this.callUpstream(
              def,
              key,
              model,
              system,
              msg,
              /free/i.test(model) || def.id === 'opencode-go'
                ? Math.min(FREE_MODEL_TIMEOUT_MS, remaining)
                : Math.min(COMPLETION_TIMEOUT_MS, remaining),
            )
            const callMs = Date.now() - callStartedAt
            let candidate: DesignDoc
            try {
              candidate = normalizeDesignDoc(parseModelJson(text))
              console.log(
                `[ai] generate ${def.id}/${model} ${Math.round(callMs / 1000)}s out=${text.length}ch parse=ok nodes=${flattenNodes(candidate.nodes).length}`,
              )
            } catch {
              console.log(`[ai] generate ${def.id}/${model} ${Math.round(callMs / 1000)}s out=${text.length}ch parse=fail head=${JSON.stringify(text.slice(0, 80))}`)
              lastRaw = text
              lastErr = new HttpException(
                {
                  statusCode: 422,
                  message: `模型(${def.id}/${model})返回内容无法解析为设计稿，正在尝试下一个模型/提供方`,
                  provider: def.id,
                  model,
                },
                422,
              )
              if (parseRetries < 1) {
                parseRetries++
                feedback = '上一次输出不是合法 DesignDoc JSON。请只输出一个完整 JSON 对象，包含 name/width/height/background/nodes。'
                continue
              }
              advance = true
              continue
            }
            const issues = this.evaluateDesignDoc(candidate, dto)
            const retryBudget = GENERATE_DEADLINE_MS - (Date.now() - startedAt)
            if (issues.length > 0 && qualityRetries < maxQualityLoops - 1 && retryBudget > MIN_RETRY_BUDGET_MS) {
              qualityRetries++
              feedback = issues.map((x, i) => `${i + 1}. ${x}`).join('\n')
              lastRaw = text
              continue
            }
            doc = candidate
            usage = rawUsage
            usedProvider = def
            usedModel = model
            ;(doc as any).__loop = { iterations: qualityRetries + 1, converged: issues.length === 0, issues }
            break outer
          } catch (err) {
            if (err instanceof HttpException && err.getStatus() === 502) {
              const payload = err.getResponse() as Record<string, unknown>
              // 超时不再静默换模型（否则报错里的 model 会和用户所选不一致），直接反馈
              if (payload.code === 'timeout') throw err
              lastErr = err
              advance = true
              continue // 限额/过期/上游不可用 → 下一模型或下一 provider
            }
            throw err
          }
        }
      }
    }

    if (!doc || !usedProvider) {
      if (lastErr instanceof HttpException) {
        const payload = lastErr.getResponse() as Record<string, unknown>
        if (lastRaw && payload.statusCode === 422) payload.raw = lastRaw.slice(0, 400)
        throw new HttpException(payload, lastErr.getStatus())
      }
      throw new HttpException(
        {
          statusCode: 502,
          message: '模型调用失败：所有候选均不可用，稍后重试或检查密钥',
          provider: requested || settings.activeProvider || '',
          model: dto.model || '',
        },
        502,
      )
    }

    // 图片生成（P0/P1）：plan + svg/sana；失败仅记 warning，不阻塞返回
    const shouldGenerateImages = dto.generateImages === true || this.imageGen.enabled()
    let imagePlan: ImagePlan | undefined
    let imageAssets: ImageAssetResult[] = []
    let imageWarnings: string[] = []
    if (shouldGenerateImages) {
      const planEnabled = process.env.IMAGE_PLAN_ENABLED !== '0'
      if (planEnabled) {
        try {
          imagePlan = await this.planImagesForDoc(doc, dto.prompt || '', dto.provider, dto.model)
        } catch (e: any) {
          imageWarnings.push(`image plan 失败，回退默认策略：${e?.message || 'unknown error'}`)
        }
      }
      try {
        const image = await this.generateImagesForDoc(doc, dto.prompt || '', imagePlan, dto.provider, dto.model)
        imageWarnings = imageWarnings.concat(image.warnings)
        imageAssets = image.assets
      } catch (e: any) {
        imageWarnings.push(`image generation 失败：${e?.message || 'unknown error'}`)
      }
    }

    const loopMeta = (doc as any).__loop
    if (loopMeta) delete (doc as any).__loop
    return {
      doc,
      provider: usedProvider.id,
      model: usedModel,
      elapsedMs: Date.now() - startedAt,
      usage,
      loop: loopMeta || { iterations: 1, converged: true, issues: [] },
      ...(imagePlan ? { imagePlan } : {}),
      ...(imageAssets.length ? { imageAssets } : {}),
      ...(imageWarnings.length ? { imageWarnings } : {}),
    } as any
  }

  // ---------------- 分栏目生成（sectioned generation） ----------------

  /** 异步分栏目任务：立即返回 taskId，前端轮询可拿到逐栏目进度与部分设计稿 */
  startSectionTask(dto: AiGenerateDto) {
    this.cleanupSectionTasks()
    const plan = planSections(dto.prompt)
    const task: SectionTask = {
      id: `sec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      status: 'running',
      startedAt: Date.now(),
      updatedAt: Date.now(),
      width: dto.width || 1440,
      name: (dto.prompt || '页面设计').slice(0, 40),
      background: '#F5F6F8',
      model: dto.model || '',
      sections: plan.map((s) => ({ name: s.name, status: 'pending' as const })),
    }
    this.sectionTasks.set(task.id, task)
    void this.runSectionTask(task, dto).catch((e) => {
      task.status = 'error'
      task.error = (e as any)?.message || 'unknown error'
      task.updatedAt = Date.now()
    })
    return { taskId: task.id, sections: task.sections.map((s) => s.name) }
  }

  getSectionTask(id: string) {
    const t = this.sectionTasks.get(id)
    if (!t) throw new HttpException({ statusCode: 404, message: 'section task not found' }, 404)
    return t
  }

  private cleanupSectionTasks(maxAgeMs = 30 * 60 * 1000) {
    const now = Date.now()
    for (const [id, t] of this.sectionTasks.entries()) {
      if (t.status !== 'running' && now - t.updatedAt > maxAgeMs) this.sectionTasks.delete(id)
    }
  }

  /** 同步分栏目生成：逐栏目生成后拼接为一张完整设计稿 */
  private async generateSectioned(dto: AiGenerateDto): Promise<any> {
    const plan = planSections(dto.prompt)
    const task: SectionTask = {
      id: `sec_${Date.now().toString(36)}`,
      status: 'running',
      startedAt: Date.now(),
      updatedAt: Date.now(),
      width: dto.width || 1440,
      name: (dto.prompt || '页面设计').slice(0, 40),
      background: '#F5F6F8',
      model: dto.model || '',
      sections: plan.map((s) => ({ name: s.name, status: 'pending' as const })),
    }
    await this.runSectionTask(task, dto)
    if (!task.doc) {
      const failed = task.sections
        .filter((s) => s.status === 'failed')
        .map((s) => `${s.name}: ${s.error || ''}`)
        .join('; ')
      throw new HttpException(
        { statusCode: 502, message: `分栏目生成失败：${failed || task.error || '所有栏目均失败'}`, provider: 'opencode-go', model: dto.model || '' },
        502,
      )
    }
    return {
      doc: task.doc,
      provider: 'opencode-go',
      model: task.model,
      elapsedMs: Date.now() - task.startedAt,
      usage: { sections: task.sections },
    }
  }

  private async runSectionTask(task: SectionTask, dto: AiGenerateDto): Promise<void> {
    const plan = planSections(dto.prompt)
    const palette = new Set<string>()
    const parts: SectionPart[] = []
    for (let i = 0; i < plan.length; i++) {
      const entry = task.sections[i]
      entry.status = 'running'
      task.updatedAt = Date.now()
      const t0 = Date.now()
      try {
        const res = await this.generate({
          ...dto,
          sections: false,
          prompt: buildSectionPrompt(dto.prompt, plan, i, [...palette]),
        })
        parts.push({ name: plan[i].name, doc: res.doc, ms: Date.now() - t0 })
        collectPalette(res.doc, palette)
        entry.status = 'done'
        entry.ms = Date.now() - t0
        if (res.model) task.model = res.model
        if (parts.length === 1 && res.doc.background) task.background = res.doc.background
        task.doc = mergeSectionDocs(parts, task.width, task.name, task.background)
        console.log(`[ai] section ${i + 1}/${plan.length} "${plan[i].name}" ok ${Math.round((entry.ms || 0) / 1000)}s`)
      } catch (e) {
        entry.status = 'failed'
        entry.error = (e as any)?.message || 'unknown error'
        console.warn(`[ai] section ${i + 1}/${plan.length} "${plan[i].name}" failed: ${entry.error}`)
      }
      task.updatedAt = Date.now()
    }
    task.status = task.doc ? 'done' : 'error'
    if (!task.doc) task.error = '所有栏目均生成失败'
    task.updatedAt = Date.now()
  }

  async planImages(dto: { doc: DesignDoc; prompt: string; provider?: string; model?: string }): Promise<{ plan: ImagePlan; provider: string; model: string }> {
    const doc = normalizeDesignDoc(dto.doc)
    const plan = await this.planImagesForDoc(doc, dto.prompt || '', dto.provider, dto.model)
    // planImagesForDoc returns plan with no provider metadata; we resolve again for response
    const meta = await this.resolveActiveProvider(dto.provider, dto.model)
    return { plan, provider: meta.def.id, model: meta.model }
  }

  private async planImagesForDoc(doc: DesignDoc, userPrompt: string, providerId?: string, modelId?: string): Promise<ImagePlan> {
    const { def, key, model } = await this.resolveActiveProvider(providerId, modelId)
    const { system, user } = buildImagePlanPrompt(doc, userPrompt)
    let feedback = ''
    let lastErr: unknown = null
    for (let i = 0; i < 2; i++) {
      const msg = feedback ? `${user}\n\n[上一轮问题]\n${feedback}\n请只输出修正后的JSON。` : user
      const { text } = await this.callUpstream(def, key, model, system, msg, Math.min(60_000, COMPLETION_TIMEOUT_MS))
      try {
        return parseImagePlan(text, doc)
      } catch (e) {
        lastErr = e
        feedback = (e as Error)?.message || 'JSON 不合法'
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('ImagePlan 生成失败')
  }

  startImageTask(dto: { doc: DesignDoc; nodeId: string; prompt?: string; engine?: 'svg' | 'sana' | 'auto'; provider?: string; model?: string }) {
    this.cleanupImageTasks()
    const id = `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
    const now = new Date().toISOString()
    const task: ImageTask = {
      id,
      status: 'queued',
      nodeId: dto.nodeId,
      engine: dto.engine || 'auto',
      createdAt: now,
      updatedAt: now,
    }
    this.imageTasks.set(id, task)
    void this.runImageTask(id, dto)
    return { task_id: id, status: task.status, nodeId: dto.nodeId }
  }

  private cleanupImageTasks(maxAgeMs = 30 * 60 * 1000) {
    const now = Date.now()
    for (const [id, t] of this.imageTasks.entries()) {
      const ts = Date.parse(t.updatedAt || t.createdAt || '') || 0
      if (now - ts > maxAgeMs && (t.status === 'done' || t.status === 'failed')) {
        this.imageTasks.delete(id)
      }
    }
  }

  getImageTask(id: string) {
    const t = this.imageTasks.get(id)
    if (!t) throw new HttpException({ statusCode: 404, message: 'image task not found' }, 404)
    return t
  }

  private async runImageTask(id: string, dto: { doc: DesignDoc; nodeId: string; prompt?: string; engine?: 'svg' | 'sana' | 'auto'; provider?: string; model?: string }) {
    const task = this.imageTasks.get(id)
    if (!task) return
    task.status = 'running'
    task.updatedAt = new Date().toISOString()
    try {
      const r = await this.generateImageForNode(dto)
      const t = this.imageTasks.get(id)
      if (!t) return
      t.status = r.src ? 'done' : 'failed'
      t.src = r.src
      t.warning = r.warning
      t.engine = r.engine
      t.elapsedMs = r.elapsedMs
      t.error = r.src ? undefined : (r.warning || 'no image generated')
      t.updatedAt = new Date().toISOString()
    } catch (e: any) {
      const t = this.imageTasks.get(id)
      if (!t) return
      t.status = 'failed'
      t.error = e?.message || 'image generation failed'
      t.updatedAt = new Date().toISOString()
    }
  }

  async generateImageForNode(dto: { doc: DesignDoc; nodeId: string; prompt?: string; engine?: 'svg' | 'sana' | 'auto'; provider?: string; model?: string }): Promise<{ nodeId: string; src?: string; engine: string; elapsedMs: number; warning?: string; planItem?: any }> {
    const doc = normalizeDesignDoc(dto.doc)
    const node = flattenNodes(doc.nodes).find((n) => n.id === dto.nodeId && n.type === 'image') as DesignNode | undefined
    if (!node) throw new HttpException({ statusCode: 400, message: `image node not found: ${dto.nodeId}` }, 400)

    const engineReq = dto.engine || (this.imageGen.providerMode() === 'sana' ? 'sana' : 'auto')
    const userPrompt = dto.prompt || doc.name || ''

    // Build a single-item plan via LLM when possible (for prompt quality), fallback to default prompt.
    let planItem: any = undefined
    const planEnabled = process.env.IMAGE_PLAN_ENABLED !== '0'
    if (planEnabled) {
      try {
        const plan = await this.planImagesForDoc(doc, userPrompt, dto.provider, dto.model)
        planItem = plan.items.find((it) => it.nodeId === dto.nodeId)
      } catch {
        /* fallback below */
      }
    }

    const chosenEngine = this.pickEngineForNode(engineReq, planItem?.engine)
    const started = Date.now()

    if (chosenEngine === 'svg') {
      const { def, key, model } = await this.resolveActiveProvider(dto.provider, dto.model)
      const item = planItem || { nodeId: node.id, engine: 'svg', prompt: buildDefaultImagePrompt(doc, node, userPrompt) }
      const { system, user } = buildSvgPrompt(doc, node, userPrompt, item)
      let lastErr: unknown = null
      for (let i = 0; i < 2; i++) {
        const msg = i === 0 ? user : `${user}\n\n[上一轮问题] ${((lastErr as Error)?.message || 'SVG 不合法')}。请只输出修正后的JSON。`
        try {
          const { text } = await this.callUpstream(def, key, model, system, msg, Math.min(90_000, COMPLETION_TIMEOUT_MS))
          const asset = parseSvgAsset(text, node.id)
          const cleaned = sanitizeSvg(asset.svg)
          const dataUrl = svgToDataUrl(cleaned)
          if (dataUrl.length >= 500000) throw new Error('SVG 超过 src 长度上限')
          node.src = dataUrl
          return { nodeId: node.id, src: dataUrl, engine: 'svg', elapsedMs: Date.now() - started, planItem: item }
        } catch (e) {
          lastErr = e
        }
      }
      // fallback to sana if allowed
      if (engineReq === 'auto' && this.imageGen.enabled()) {
        const r = await this.imageGen.generateSanaForNode(doc, node, userPrompt, { ...(planItem || {}), nodeId: node.id, engine: 'sana', prompt: planItem?.prompt || buildDefaultImagePrompt(doc, node, userPrompt) })
        return { nodeId: node.id, src: r.src, engine: 'sana', elapsedMs: Date.now() - started, warning: r.message, planItem }
      }
      return { nodeId: node.id, engine: 'svg', elapsedMs: Date.now() - started, warning: (lastErr as Error)?.message || 'SVG 生成失败' }
    }

    // sana
    if (!this.imageGen.enabled()) {
      // if sana not enabled but svg is possible, try svg as fallback
      if (this.imageGen.svgEnabled()) {
        return this.generateImageForNode({ ...dto, doc, engine: 'svg' })
      }
      return { nodeId: node.id, engine: 'sana', elapsedMs: Date.now() - started, warning: 'IMAGE_GEN_ENABLED=0，Sana 未启用' }
    }
    const r = await this.imageGen.generateSanaForNode(doc, node, userPrompt, { ...(planItem || {}), nodeId: node.id, engine: 'sana', prompt: planItem?.prompt || buildDefaultImagePrompt(doc, node, userPrompt) })
    return { nodeId: node.id, src: r.src, engine: 'sana', elapsedMs: Date.now() - started, warning: r.status !== 'ok' ? r.message : undefined, planItem }
  }

  private pickEngineForNode(requested: 'svg' | 'sana' | 'auto', planEngine?: string): 'svg' | 'sana' {
    if (requested === 'svg') return 'svg'
    if (requested === 'sana') return 'sana'
    // auto: prefer plan suggestion, else prefer svg when sana disabled
    if (planEngine === 'sana' && this.imageGen.enabled()) return 'sana'
    if (planEngine === 'svg') return 'svg'
    if (!this.imageGen.enabled()) return 'svg'
    // when both possible, prefer svg for speed unless plan said sana
    const mode = this.imageGen.providerMode()
    if (mode === 'sana') return 'sana'
    return 'svg'
  }

  private async generateImagesForDoc(doc: DesignDoc, userPrompt: string, plan: ImagePlan | undefined, providerId?: string, modelId?: string): Promise<{ warnings: string[]; assets: ImageAssetResult[] }> {
    const warnings: string[] = []
    const assets: ImageAssetResult[] = []
    const mode = this.imageGen.providerMode()
    const maxImages = Math.max(1, Number(process.env.IMAGE_GEN_MAX_IMAGES) || 1)

    // Build items to process
    const items = plan?.items?.length ? plan.items : pickImageNodes(doc, maxImages).map((n) => ({
      nodeId: n.id,
      engine: (mode === 'svg' ? 'svg' : mode === 'sana' ? 'sana' : (this.imageGen.enabled() ? 'sana' : 'svg')) as 'svg' | 'sana' | 'skip',
      prompt: buildDefaultImagePrompt(doc, n, userPrompt),
      negativePrompt: 'text, letters, watermark, logo, UI screenshot, blurry, low quality, deformed',
    }))

    let filled = 0
    for (const item of items) {
      if (filled >= maxImages) break
      if (item.engine === 'skip') { assets.push({ nodeId: item.nodeId, engine: 'skip', status: 'skipped', elapsedMs: 0 }); continue }
      const node = flattenNodes(doc.nodes).find((n) => n.id === item.nodeId && n.type === 'image') as DesignNode | undefined
      if (!node || node.src) { assets.push({ nodeId: item.nodeId, engine: item.engine as any, status: 'skipped', elapsedMs: 0, message: node ? 'has src' : 'not found' }); continue }

      const engine = this.imageGen.resolveEngine(item.engine as any, mode)
      if (engine === 'svg') {
        const r = await this.generateSvgForNodeInternal(doc, node, userPrompt, item as any, providerId, modelId)
        assets.push(r)
        if (r.status === 'ok') filled++
        else if (r.message) warnings.push(`image "${node.name}"：${r.message}（保留渐变占位）`)
      } else if (engine === 'sana') {
        const r = await this.imageGen.generateSanaForNode(doc, node, userPrompt, item as any)
        assets.push(r)
        if (r.status === 'ok') filled++
        else if (r.message) warnings.push(`image "${node.name}"：${r.message}（保留渐变占位）`)
      } else {
        assets.push({ nodeId: item.nodeId, engine: 'skip', status: 'skipped', elapsedMs: 0 })
      }
    }
    return { warnings, assets }
  }

  private async generateSvgForNodeInternal(doc: DesignDoc, node: DesignNode, userPrompt: string, planItem: any, providerId?: string, modelId?: string): Promise<ImageAssetResult> {
    const started = Date.now()
    try {
      const { def, key, model } = await this.resolveActiveProvider(providerId, modelId)
      const { system, user } = buildSvgPrompt(doc, node, userPrompt, planItem)
      let lastErr: unknown = null
      for (let i = 0; i < 2; i++) {
        const msg = i === 0 ? user : `${user}\n\n[上一轮问题] ${(lastErr as Error)?.message || 'SVG 不合法'}。请只输出修正后的JSON。`
        try {
          const { text } = await this.callUpstream(def, key, model, system, msg, Math.min(90_000, COMPLETION_TIMEOUT_MS))
          const asset = parseSvgAsset(text, node.id)
          const cleaned = sanitizeSvg(asset.svg)
          const dataUrl = svgToDataUrl(cleaned)
          if (dataUrl.length >= 500000) throw new Error('SVG 超过 src 长度上限')
          node.src = dataUrl
          return { nodeId: node.id, engine: 'svg', status: 'ok', elapsedMs: Date.now() - started, src: dataUrl }
        } catch (e) { lastErr = e }
      }
      return { nodeId: node.id, engine: 'svg', status: 'error', elapsedMs: Date.now() - started, message: (lastErr as Error)?.message || 'SVG 生成失败' }
    } catch (e: any) {
      return { nodeId: node.id, engine: 'svg', status: 'error', elapsedMs: Date.now() - started, message: e?.message || 'SVG 生成失败' }
    }
  }

  private async resolveActiveProvider(providerId?: string, modelId?: string): Promise<{ def: ProviderDef; key: string | null; model: string }> {
    const settings = await this.loadSettings()
    const defs = this.effectiveDefs(settings)
    const def = defs.find((d) => d.id === (providerId || settings.activeProvider || 'opencode-go')) || defs[0]
    const { key } = resolveProviderKey(def, settings.overrides?.[def.id])
    const model = modelId || settings.activeModel || def.defaultModel
    if (!key && !def.local) {
      throw new HttpException({ statusCode: 400, message: `provider ${def.id} 未配置可用密钥` }, 400)
    }
    return { def, key, model }
  }

  private async callUpstream(
    def: ProviderDef,
    key: string | null,
    model: string,
    system: string,
    user: string,
    timeoutMs: number = COMPLETION_TIMEOUT_MS,
  ): Promise<{ text: string; rawUsage: unknown }> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    let url: string
    let headers: Record<string, string>
    let body: unknown
    if (def.type === 'anthropic') {
      url = `${def.baseUrl.replace(/\/$/, '')}/v1/messages`
      headers = {
        'content-type': 'application/json',
        'x-api-key': key || '',
        'anthropic-version': '2023-06-01',
      }
      body = {
        model,
        max_tokens: COMPLETION_MAX_TOKENS,
        system,
        messages: [{ role: 'user', content: user }],
      }
    } else {
      url = `${def.baseUrl.replace(/\/$/, '')}/chat/completions`
      headers = { 'content-type': 'application/json' }
      if (key) headers.Authorization = `Bearer ${key}`
      body = {
        model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        temperature: 0.7,
        max_tokens: COMPLETION_MAX_TOKENS,
      }
    }
    headers['user-agent'] = CLIENT_UA
    if (def.sessionHeader) headers['x-opencode-session'] = randomUUID()
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      })
      if (!res.ok) {
        const errText = await res.text().catch(() => '')
        const expired = /api_key_expired|api.?key.{0,20}(expired|过期)/i.test(errText)
        throw new HttpException(
          {
            statusCode: 502,
            message: expired
              ? `模型密钥已过期(${def.label})：请在右上角“AI 模型”面板填入新密钥，或重新运行 opencode 登录后自动生效`
              : `模型调用失败(${res.status} ${summarize(errText)})：可换个模型或稍后重试`,
            provider: def.id,
            model,
          },
          502,
        )
      }
      const json = (await res.json()) as {
        usage?: unknown
        choices?: Array<{ message?: { content?: unknown } }>
        content?: Array<{ text?: unknown }>
      }
      let content: unknown
      if (def.type === 'anthropic') {
        content = Array.isArray(json?.content) ? json.content[0]?.text : null
      } else {
        content = json?.choices?.[0]?.message?.content
      }
      if (typeof content !== 'string' || !content) {
        throw new HttpException(
          {
            statusCode: 502,
            message: '模型调用失败(响应中缺少文本内容)：可换个模型或稍后重试',
            provider: def.id,
            model,
          },
          502,
        )
      }
      return { text: content, rawUsage: json?.usage }
    } catch (err) {
      if (err instanceof HttpException) throw err
      if (err instanceof Error && err.name === 'AbortError') {
        throw new HttpException(
          {
            statusCode: 502,
            code: 'timeout',
            message: `模型调用失败(请求超时 ${Math.round(timeoutMs / 1000)}s)：可换个模型或稍后重试`,
            provider: def.id,
            model,
          },
          502,
        )
      }
      throw err
    } finally {
      clearTimeout(timer)
    }
  }

  async verify(body: any): Promise<any> {
    const base = (process.env.AI_SERVICE_URL || 'http://localhost:8000').replace(/\/$/, '')
    const res = await fetch(`${base}/verify/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new HttpException(
        { statusCode: res.status, message: (data as any)?.detail || (data as any)?.message || 'AI verify failed', data },
        res.status as any,
      )
    }
    return data
  }

  /** DesignDoc -> HTML(exportHtml) -> ai-service Chromium 截图 -> PNG/JPEG base64 */
  async render(body: any): Promise<any> {
    const doc = body?.doc as DesignDoc
    if (!doc || typeof doc !== 'object') {
      throw new HttpException({ statusCode: 400, message: 'doc is required' }, 400)
    }
    if (!doc.name || !Number.isFinite(doc.width) || !Number.isFinite(doc.height) || !Array.isArray(doc.nodes)) {
      throw new HttpException({ statusCode: 400, message: 'doc 必须包含 name/width/height/nodes' }, 400)
    }
    const scale = Math.min(Math.max(Number(body?.scale) || 1, 0.5), 3)
    const format = body?.format === 'jpeg' ? 'jpeg' : 'png'
    return this.proxyAiService('/render/design', {
      method: 'POST',
      body: {
        html: exportHtml(doc),
        width: Math.round(doc.width),
        height: Math.round(doc.height),
        scale,
        format,
      },
    })
  }

  async autofix(body: any): Promise<any> {
    return this.proxyAiService('/verify/autofix', { method: 'POST', body })
  }

  async getTask(id: string): Promise<any> {
    return this.proxyAiService(`/verify/tasks/${encodeURIComponent(id)}`, { method: 'GET' })
  }

  async stopTask(id: string): Promise<any> {
    return this.proxyAiService(`/verify/tasks/${encodeURIComponent(id)}/stop`, { method: 'POST', body: {} })
  }

  async pauseTask(id: string): Promise<any> {
    return this.proxyAiService(`/verify/tasks/${encodeURIComponent(id)}/pause`, { method: 'POST', body: {} })
  }

  async resumeTask(id: string): Promise<any> {
    return this.proxyAiService(`/verify/tasks/${encodeURIComponent(id)}/resume`, { method: 'POST', body: {} })
  }

  async codegen(body: any): Promise<any> {
    const target = body?.target || 'react19'
    const doc = body?.doc as DesignDoc
    if (!doc) throw new HttpException({ statusCode: 400, message: 'doc is required' }, 400)
    return generateCodeBundle(target, doc)
  }

  async startDesignAutofix(body: any): Promise<any> {
    const id = `dt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
    const doc = body?.doc as DesignDoc
    const acceptance = Array.isArray(body?.acceptance) ? body.acceptance : []
    const maxIterations = Number(body?.maxIterations ?? 10)
    const task: DesignFixTask = { id, status: 'running', iteration: 0, maxIterations, passed: false, failures: [], history: [], doc, updatedAt: new Date().toISOString() }
    this.designTasks.set(id, task)
    this.runDesignAutofix(id, doc, acceptance, maxIterations).catch((e) => {
      const t = this.designTasks.get(id); if (t) { t.status = 'failed'; t.failures = [{ reason: e?.message || 'autofix failed' }]; t.updatedAt = new Date().toISOString() }
    })
    return { task_id: id, status: 'running', maxIterations }
  }

  getDesignTask(id: string) {
    const t = this.designTasks.get(id)
    if (!t) throw new HttpException({ statusCode: 404, message: 'task not found' }, 404)
    return t
  }

  stopDesignTask(id: string) {
    const t = this.designTasks.get(id)
    if (!t) throw new HttpException({ statusCode: 404, message: 'task not found' }, 404)
    t.stopRequested = true; t.status = 'stopped'; t.updatedAt = new Date().toISOString()
    return t
  }

  pauseDesignTask(id: string) {
    const t = this.designTasks.get(id)
    if (!t) throw new HttpException({ statusCode: 404, message: 'task not found' }, 404)
    t.pauseRequested = true; t.status = 'paused'; t.updatedAt = new Date().toISOString()
    return t
  }

  resumeDesignTask(id: string) {
    const t = this.designTasks.get(id)
    if (!t) throw new HttpException({ statusCode: 404, message: 'task not found' }, 404)
    t.pauseRequested = false; t.status = 'running'; t.updatedAt = new Date().toISOString()
    return t
  }

  private async runDesignAutofix(id: string, doc: DesignDoc, acceptance: any[], maxIterations: number) {
    let current: DesignDoc = JSON.parse(JSON.stringify(doc))
    let iteration = 0
    while (true) {
      const task = this.designTasks.get(id)
      if (!task) return
      if (task.stopRequested) { task.status = 'stopped'; task.updatedAt = new Date().toISOString(); return }
      if (task.pauseRequested) { task.status = 'paused'; task.updatedAt = new Date().toISOString(); await new Promise((r) => setTimeout(r, 500)); continue }
      if (maxIterations > 0 && iteration >= maxIterations) {
        task.status = 'failed'; (task as any).message = 'max_iterations reached'; task.updatedAt = new Date().toISOString(); return
      }
      iteration += 1
      const html = exportHtml(current)
      const failures = this.checkAcceptance(html, current, acceptance)
      // optional VLM/rule review from ai-service (strict standards)
      try {
        const review = await this.proxyAiService('/verify/vlm-review', { method: 'POST', body: { goal: current.name || 'UI', html, checklist: acceptance.map((a:any)=>String(a.expected||a.description||'')).filter(Boolean) } })
        if (review && Array.isArray(review.issues)) {
          for (const it of review.issues) failures.push({ id: `vlm-${iteration}-${failures.length}`, type: 'vlm', description: 'VLM/规则评审', reason: String(it) })
        }
      } catch { /* optional */ }
      const passed = failures.length === 0 && acceptance.length > 0
      task.iteration = iteration
      task.failures = failures
      task.passed = passed
      task.doc = current
      task.history.push({ iteration, stage: 'verify', passed, failuresCount: failures.length })
      task.updatedAt = new Date().toISOString()
      if (passed) { task.status = 'passed'; return }
      // patch phase: DesignDoc node-level fixes
      current = this.patchDesignDoc(current, failures)
      task.history.push({ iteration, stage: 'fix', action: 'node_patch+vlm_feedback' })
      task.doc = current
      task.updatedAt = new Date().toISOString()
      await new Promise((r) => setTimeout(r, 50))
    }
  }

  private checkAcceptance(html: string, doc: DesignDoc, acceptance: any[]) {
    const failures: any[] = []
    const allText = flattenNodes(doc.nodes).map((n) => (n.text || '') + ' ' + (n.name || '')).join('\n')
    for (const item of acceptance) {
      const expected = String(item?.expected ?? '').trim()
      const type = item?.type || 'text_exists'
      if (type === 'text_exists' && expected) {
        if (!html.includes(expected) && !allText.includes(expected)) {
          failures.push({ id: item.id, type, description: item.description, reason: `text not found: ${expected}`, suggestion: '添加缺失文本节点' })
        }
      } else if (type === 'element_exists') {
        const selector = String(item?.selector || '')
        const token = selector.replace('#', '').replace('.', '')
        if (token && !html.includes(token)) {
          failures.push({ id: item.id, type, description: item.description, reason: `selector token not found: ${selector}`, suggestion: '补充缺失节点/命名' })
        }
      }
    }
    return failures
  }

  private patchDesignDoc(doc: DesignDoc, failures: any[]): DesignDoc {
    const next: DesignDoc = JSON.parse(JSON.stringify(doc))
    let yOffset = 40
    for (const f of failures) {
      if (f.type === 'text_exists') {
        const expected = String(f.reason || '').replace('text not found: ', '').trim()
        if (!expected) continue
        const exists = flattenNodes(next.nodes).some((n) => (n.text || '').includes(expected))
        if (exists) continue
        const node = createNode('text', 40, yOffset, Math.min(600, next.width - 80), 40, {
          name: `AutoFix ${expected.slice(0, 12)}`,
          text: expected,
          fontSize: 24,
          fontWeight: 700,
          color: '#1f2329',
          fill: 'transparent',
        })
        next.nodes.push(node)
        yOffset += 56
      }
    }
    return next
  }

  private async proxyAiService(path: string, opts: { method: 'GET' | 'POST'; body?: any }): Promise<any> {
    const base = (process.env.AI_SERVICE_URL || 'http://localhost:8000').replace(/\/$/, '')
    const res = await fetch(`${base}${path}`, {
      method: opts.method,
      headers: { 'Content-Type': 'application/json' },
      body: opts.method === 'POST' ? JSON.stringify(opts.body ?? {}) : undefined,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new HttpException(
        { statusCode: res.status, message: (data as any)?.detail || (data as any)?.message || 'AI service request failed', data },
        res.status as any,
      )
    }
    return data
  }
}

/** 把模型自由文本解析成 JSON 对象：extractJsonLoose -> parse；若是 result/text 包一层字符串再走一次 */
function parseModelJson(raw: string): unknown {
  const first = JSON.parse(extractJsonLoose(raw)) as unknown
  if (isRecord(first)) {
    for (const wrappedKey of ['result', 'text']) {
      const wrapped = first[wrappedKey]
      if (typeof wrapped === 'string' && wrapped.includes('{')) {
        try {
          return JSON.parse(extractJsonLoose(wrapped))
        } catch {
          /* fallthrough to return first */
        }
      }
    }
  }
  return first
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}function summarize(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim()
  return cleaned.length > 160 ? cleaned.slice(0, 160) : cleaned || '无响应体'
}

function defaultsSettings(): AiSettingsData {
  return {
    activeProvider: 'opencode-go',
    activeModel: 'iceman-contributor-free',
    overrides: {},
  }
}

function normalizeSettings(raw: unknown): AiSettingsData {
  const settings = defaultsSettings()
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const r = raw as Record<string, unknown>
    if (typeof r.activeProvider === 'string') settings.activeProvider = r.activeProvider
    if (typeof r.activeModel === 'string') settings.activeModel = r.activeModel
    if (r.overrides && typeof r.overrides === 'object' && !Array.isArray(r.overrides)) {
      settings.overrides = r.overrides as Record<string, AiOverrideConfig>
    }
  }
  return settings
}

// 供启动日志使用（只透出布尔与来源，不打印密钥内容）；与 /api/ai/providers 的解析链完全一致
export function describeEnvKeyStatus(): { id: string; hasKey: boolean; keySource: string }[] {
  return DEFAULT_PROVIDERS.map((def) => {
    const resolved = resolveProviderKey(def)
    return {
      id: def.id,
      hasKey: resolved.key !== null || def.local === true,
      keySource: resolved.source ?? (def.local === true ? 'local' : 'none'),
    }
  })
}
