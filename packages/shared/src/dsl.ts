import type { DesignDoc } from './types'

export type Ui2cStage =
  | 'understand'
  | 'plan'
  | 'dsl'
  | 'generate'
  | 'render'
  | 'verify'
  | 'fix'
  | 'package'

export type TargetStack = 'vue3' | 'react19' | 'nestjs' | 'fastapi'

export interface AcceptanceItem {
  id: string
  type: 'text_exists' | 'element_exists' | 'style' | 'layout' | 'custom'
  description: string
  selector?: string
  expected?: unknown
}

export interface RequirementSpec {
  summary: string
  goals: string[]
  pages: string[]
  constraints: string[]
  acceptance: AcceptanceItem[]
}

export interface PlanStep {
  id: string
  name: string
  dependsOn: string[]
  status?: 'pending' | 'running' | 'done' | 'failed' | 'skipped'
}

export interface Ui2cPlan {
  target: TargetStack
  summary: string
  steps: PlanStep[]
}

export interface Ui2cDsl {
  version: '0.1'
  requirement: RequirementSpec
  plan: Ui2cPlan
  design: DesignDoc
  meta?: {
    createdAt?: string
    source?: 'ai' | 'manual'
  }
}

export interface VerifyFailure {
  id: string
  type: string
  description: string
  reason: string
  suggestion?: string
  selector?: string
}

export interface VerifyReport {
  passed: boolean
  iteration: number
  failures: VerifyFailure[]
  report: {
    checked: number
    passed: number
    engine: string
    [k: string]: unknown
  }
}

export interface PipelineTask {
  id: string
  projectId?: string
  pageId?: string
  stage: Ui2cStage
  status: 'pending' | 'running' | 'passed' | 'failed' | 'stopped'
  iteration: number
  maxIterations: number
  target: TargetStack
  requirement?: RequirementSpec
  dsl?: Ui2cDsl
  lastReport?: VerifyReport
  createdAt: string
  updatedAt: string
}

export const DEFAULT_UI2C_STEPS: PlanStep[] = [
  { id: 'understand', name: '输入理解', dependsOn: [] },
  { id: 'plan', name: '规划编排', dependsOn: ['understand'] },
  { id: 'dsl', name: 'DSL 中间表示', dependsOn: ['plan'] },
  { id: 'generate', name: '生成渲染', dependsOn: ['dsl'] },
  { id: 'verify', name: '本地运行验证', dependsOn: ['generate'] },
  { id: 'fix', name: '自动修复循环', dependsOn: ['verify'] },
  { id: 'package', name: '一键生成 Docker', dependsOn: ['verify'] },
]

export function createEmptyRequirement(prompt = ''): RequirementSpec {
  return {
    summary: prompt.slice(0, 120),
    goals: prompt ? [prompt] : [],
    pages: [],
    constraints: [],
    acceptance: [],
  }
}
