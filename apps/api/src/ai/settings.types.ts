/** AI 设置的持久化数据结构（原 entities/ai-settings.entity.ts 中的类型，随 TypeORM 移除迁出） */
export interface AiOverrideConfig {
  apiKey?: string
  baseUrl?: string
  modelsUrl?: string
  model?: string
}

export interface AiSettingsData {
  activeProvider?: string
  activeModel?: string
  overrides?: Record<string, AiOverrideConfig>
}
