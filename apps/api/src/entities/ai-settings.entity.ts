import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm'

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

@Entity('ai_settings')
export class AiSetting {
  @PrimaryColumn({ type: 'text', default: 'global' })
  id: string

  @Column({ type: 'jsonb' })
  data: AiSettingsData

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date
}
