import { HttpException, Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { extractJsonLoose, normalizeDesignDoc } from '@figma-ai/shared'
import type { DesignDoc } from '@figma-ai/shared'
import { randomUUID } from 'node:crypto'
import { Repository } from 'typeorm'
import { AiSetting, AiSettingsData, AiOverrideConfig } from '../entities/ai-settings.entity'
import { AiGenerateDto, AiSettingsDto } from './dto'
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

const COMPLETION_TIMEOUT_MS = 170_000
const MODELS_DISCOVERY_TIMEOUT_MS = 4_000
const MODELS_CACHE_MS = 5 * 60 * 1000

/** OpenCode Go 会按 UA 判别客户端；用我们自己的身份而非通用 SDK 名（HTTP 头仅限 ASCII） */
const CLIENT_UA = 'figma-ai-web/2.0 (+https://github.com/figma-ai/monorepo; local)'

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

@Injectable()
export class AiService {
  private modelsCache = new Map<string, { models: string[]; at: number }>()

  constructor(
    @InjectRepository(AiSetting)
    private readonly settingsRepo: Repository<AiSetting>,
  ) {}

  // ---------------- settings ----------------

  /** 读取全局设置行；不存在时用 env 启发式初始化并落库 */
  async loadSettings(): Promise<AiSettingsData> {
    let row = await this.settingsRepo.findOne({ where: { id: 'global' } })
    if (!row) {
      const defaults: AiSettingsData = {
        activeProvider: this.normalizeProviderId(process.env.AI_PROVIDER) || 'opencode',
      }
      defaults.activeModel =
        process.env.AI_MODEL || this.providerDef(defaults.activeProvider).defaultModel
      // 并发/重复启动时的兜底：失败则再读一次
      try {
        row = this.settingsRepo.create({ id: 'global', data: defaults })
        await this.settingsRepo.insert(row)
      } catch {
        row = await this.settingsRepo.findOne({ where: { id: 'global' } })
      }
    }
    return row ? normalizeSettings(row.data) : defaultsSettings()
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
    await this.settingsRepo.save({ id: 'global', data: next })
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
    const defs = this.effectiveDefs(settings)
    const snapshots = await Promise.all(
      defs.map(async (def) => {
        const { key, source } = resolveProviderKey(def, settings.overrides?.[def.id])
        const models = await this.discoverModels(def, key)
        return <ProviderSnapshot>{
          id: def.id,
          label: def.label,
          type: def.type,
          defaultModel: def.defaultModel,
          models,
          hasKey: key !== null,
          keySource: source,
          configured: key !== null || def.local === true,
        }
      }),
    )
    return {
      providers: snapshots,
      active: this.describeActive(settings, defs, snapshots),
    }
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

  // ---------------- generate ----------------

  async generate(dto: AiGenerateDto): Promise<{
    doc: DesignDoc
    provider: string
    model: string
    elapsedMs: number
    usage?: unknown
  }> {
    const settings = await this.loadSettings()
    const requested = this.normalizeProviderId(dto.provider)
    const defs = this.effectiveDefs(settings)

    // 候选 provider 链：显式指定 > 存储的 active > 内置顺序（Go 订阅 → 控制台 → NVIDIA 兜底）
    const chainIds = requested
      ? [requested]
      : [settings.activeProvider, 'opencode-go', 'opencode', 'nvidia', 'openai', 'deepseek'].filter(
          (v, i, arr) => Boolean(v) && arr.indexOf(v) === i,
        )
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
    outer: for (const def of usable) {
      const firstModel =
        dto.model ||
        (def.id === settings.activeProvider && settings.activeModel
          ? settings.activeModel
          : def.defaultModel)
      const ladder: string[] = [firstModel]
      if (def.limitFallbackModel && def.limitFallbackModel !== firstModel) ladder.push(def.limitFallbackModel)
      for (const m of def.fallbackModels) {
        if (!ladder.includes(m) && ladder.length < 4) ladder.push(m)
      }
      for (let mi = 0; mi < ladder.length; mi++) {
        if (tried.size >= 8) break outer
        const model = ladder[mi] as string
        const sig = `${def.id}|${model}`
        if (tried.has(sig)) continue
        tried.add(sig)
        const { key } = resolveProviderKey(def, settings.overrides?.[def.id])
        if (!key && !def.local) continue outer
        // 解析失败时对同一模型重试一次（免费推理模型输出不稳定），仍不行才降级
        let parseRetries = 0
        let advance = false
        while (!advance) {
          try {
            const { text, rawUsage } = await this.callUpstream(def, key, model, system, userMessage)
            try {
              doc = normalizeDesignDoc(parseModelJson(text))
            } catch {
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
                continue
              }
              advance = true
              continue
            }
            usage = rawUsage
            usedProvider = def
            usedModel = model
            break outer
          } catch (err) {
            if (err instanceof HttpException && err.getStatus() === 502) {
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

    return {
      doc,
      provider: usedProvider.id,
      model: usedModel,
      elapsedMs: Date.now() - startedAt,
      usage,
    }
  }

  private async callUpstream(
    def: ProviderDef,
    key: string | null,
    model: string,
    system: string,
    user: string,
  ): Promise<{ text: string; rawUsage: unknown }> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), COMPLETION_TIMEOUT_MS)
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
        max_tokens: 8000,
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
        max_tokens: 8000,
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
            message: '模型调用失败(请求超时 170s)：可换个模型或稍后重试',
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
  const provider = process.env.AI_PROVIDER || 'opencode-go'
  return {
    activeProvider: provider,
    activeModel: process.env.AI_MODEL || 'glm-5.3-flash',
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
