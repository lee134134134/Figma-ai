import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AiOverrideConfig } from '../entities/ai-settings.entity'

export type ProviderType = 'openai-compat' | 'anthropic'

export interface ProviderDef {
  id: string
  label: string
  type: ProviderType
  baseUrl: string
  /** 模型列表发现地址；无则永远使用 fallbackModels */
  modelsUrl?: string
  /** 环境变量密钥名；null 表示无需密钥（本地服务） */
  envKey: string | null
  defaultModel: string
  fallbackModels: string[]
  /** 本地服务（如 Ollama），无需密钥即视为已配置 */
  local?: boolean
}

/** NOTE: baseUrl 仅是出厂默认值，数据库 settings.overrides 可覆盖 */
export const DEFAULT_PROVIDERS: ProviderDef[] = [
  {
    id: 'opencode',
    label: 'OpenCode 网关',
    type: 'openai-compat',
    baseUrl: process.env.OPENCODE_BASE_URL || 'https://opencode.ai/inference/openai/v1',
    modelsUrl: 'https://opencode.ai/inference/v1/models',
    envKey: 'OPENCODE_API_KEY',
    defaultModel: 'glm-5.3-flash-free',
    fallbackModels: [
      'glm-5.3-flash-free',
      'glm-5.3-flash',
      'deepseek-v4.1-flash-free',
      'qwen3.8-flash',
      'gpt-6-sol',
      'claude-sonnet-5',
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    type: 'openai-compat',
    baseUrl: 'https://api.openai.com/v1',
    modelsUrl: 'https://api.openai.com/v1/models',
    envKey: 'OPENAI_API_KEY',
    defaultModel: 'gpt-5.4-mini',
    fallbackModels: ['gpt-5.4-mini', 'gpt-5.4', 'gpt-6-sol'],
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    type: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    modelsUrl: 'https://api.anthropic.com/v1/models',
    envKey: 'ANTHROPIC_API_KEY',
    defaultModel: 'claude-haiku-4.5',
    fallbackModels: ['claude-haiku-4.5', 'claude-sonnet-5', 'claude-opus-5'],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    type: 'openai-compat',
    baseUrl: 'https://api.deepseek.com/v1',
    modelsUrl: 'https://api.deepseek.com/models',
    envKey: 'DEEPSEEK_API_KEY',
    defaultModel: 'deepseek-chat',
    fallbackModels: ['deepseek-chat', 'deepseek-reasoner'],
  },
  {
    id: 'ollama',
    label: 'Ollama（本地）',
    type: 'openai-compat',
    baseUrl: process.env.OLLAMA_BASE_URL || 'http://host.docker.internal:11434/v1',
    modelsUrl: undefined,
    envKey: null,
    defaultModel: 'qwen3:8b',
    fallbackModels: ['qwen3:8b'],
    local: true,
  },
]

/** ------------------------------------------------------------------
 *  密钥解析：数据库设置 > 环境变量 >（仅 opencode）auth 文件自动发现
 *  永远不会把密钥内容写进日志/返回值，只透出布尔与来源。
 *  ------------------------------------------------------------------ */
export type KeySource = 'db' | 'env' | 'authfile' | null

export interface ResolvedKey {
  key: string | null
  source: KeySource
}

export function resolveProviderKey(def: ProviderDef, override?: AiOverrideConfig): ResolvedKey {
  if (override && typeof override.apiKey === 'string' && override.apiKey.trim() !== '') {
    return { key: override.apiKey.trim(), source: 'db' }
  }
  if (def.envKey) {
    const envValue = process.env[def.envKey]
    if (typeof envValue === 'string' && envValue.trim() !== '') return { key: envValue.trim(), source: 'env' }
  }
  if (def.id === 'opencode') {
    const authKey = findOpencodeAuthKey()
    if (authKey) return { key: authKey, source: 'authfile' }
  }
  return { key: null, source: null }
}

/** ------------------------------------------------------------------
 *  opencode auth.json 递归寻找任意以 `opencode_` 开头的字符串值。
 *  文件不存在 / 异常 / 解析失败一律静默忽略，绝不能让请求或启动崩溃。
 *  ------------------------------------------------------------------ */
let authKeyCache: { value: string | null; at: number } | null = null
const AUTH_CACHE_MS = 5 * 60 * 1000

export function findOpencodeAuthKey(): string | null {
  if (authKeyCache && Date.now() - authKeyCache.at < AUTH_CACHE_MS) return authKeyCache.value
  let found: string | null = null
  try {
    const file = process.env.OPENCODE_AUTH_FILE || path.join(os.homedir(), '.local/share/opencode/auth.json')
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'))
    found = findOpencodeKeyIn(parsed)
  } catch {
    found = null
  }
  authKeyCache = { value: found, at: Date.now() }
  return found
}

/**
 * 递归寻找密钥：
 * 1) 任意以 `opencode_` 开头的字符串值（旧版 opencode 格式）
 * 2) 名为 *opencode* 的条目下的 API key 字符串（当前格式 {opencode:{key:'sk-...'}}）
 */
interface OpencodeKeyHit {
  opencodePrefixed: string | null
  opencodeEntryKey: string | null
}

function scanOpencodeKey(value: unknown, keyPath: string, depth: number, hit: OpencodeKeyHit): void {
  if (hit.opencodePrefixed) return
  if (depth > 8 || value === null || value === undefined) return
  if (typeof value === 'string') {
    if (value.startsWith('opencode_')) hit.opencodePrefixed = value
    else if (!hit.opencodeEntryKey && (keyPath.toLowerCase().includes('opencode')) && /^[A-Za-z0-9][\w-]{16,}$/.test(value)) {
      hit.opencodeEntryKey = value
    }
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => scanOpencodeKey(item, `${keyPath}[${i}]`, depth + 1, hit))
    return
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      scanOpencodeKey(v, `${keyPath}.${k}`, depth + 1, hit)
      if (hit.opencodePrefixed) return
    }
  }
}

function findOpencodeKeyIn(value: unknown): string | null {
  const hit: OpencodeKeyHit = { opencodePrefixed: null, opencodeEntryKey: null }
  scanOpencodeKey(value, '', 0, hit)
  return hit.opencodePrefixed || hit.opencodeEntryKey
}

/** 兼容性：老调用名 */
export const findOpencodeKey = findOpencodeAuthKey
