# RunUI AI 项目改造 TODO 清单

> 生成日期：2026-12-15  
> 基准版本：当前仓库 `main` 工作区快照（pnpm monorepo + Turbo）

## 本次已落地（MVP 第一轮）

- [x] 盘点当前项目基线（monorepo/apps/web/apps/api/packages/shared/docker-compose）。
- [x] 新增 `docs/ARCHITECTURE.md`（目标架构与本次落地说明）。
- [x] 新增 `apps/ai-service`（FastAPI）骨架：`/health`、`/pipeline/understand`、`/pipeline/plan`、`/verify/render`、`/verify/autofix`。
- [x] 新增 `packages/shared/src/dsl.ts`（UI2C/DSL/验收/任务契约）并导出。
- [x] 扩展 `docker-compose.yml`：新增 `ai-service`、`redis`；Kafka 以 `full` profile 可选启用。
- [x] 扩展 `.env.example`：`AI_SERVICE_URL`/`REDIS_URL`/`KAFKA_BROKERS`/Supabase 可选项。
- [x] Web 编辑器重构为三栏：左侧 AI 交互+图层（`LeftPanel`），中间画布（`CanvasStage`），右侧配置/导出/验证（`RightPanel`）。
- [x] NestJS 新增 `POST /api/ai/verify` 代理到 ai-service，前端验证面板可调用。
- [x] 校验通过：`packages/shared build`、`apps/api build`、`apps/web tsc --noEmit`、`ai-service` Python 语法检查。

**第二轮（进行中）**
- [x] `ai-service` 自动修复循环 MVP：`/verify/autofix` 启动任务、`/verify/tasks/{id}` 查询、`/verify/tasks/{id}/stop` 停止；内存任务存储 + 迭代历史 + 最大轮次熔断。
- [x] NestJS 代理：`POST /api/ai/autofix`、`GET /api/ai/tasks/:id`、`POST /api/ai/tasks/:id/stop`。
- [x] Web 验证面板：单次检测 / 自动修复循环 / 停止 / 轮询状态与历史展示。
- [x] DesignDoc 节点级自动修复（NestJS）：`/api/ai/autofix-design` + 任务查询/停止，基于验收失败自动补文本节点并回写编辑器。
- [x] 代码生成模板（`packages/shared/src/codegen.ts`）：Vue3 / React19 / NestJS / FastAPI bundle；API `POST /api/ai/codegen`；Web 右侧“生成并导出代码包”。
- [x] 质量闭环要求已固化：VLM 自检对比/样式对齐/图层规整/可访问性/人工中断恢复；UI转代码 VLM 结构理解+组件拆分映射+沙箱预览；截图+视觉diff+定位修复+严格收敛标准。
- [x] ai-service 增加 `/verify/screenshot`（Playwright 优先，失败降级占位）、`/verify/diff`（像素 diff）、`/verify/vlm-review`（规则+可选 OpenAI兼容VLM/opencode-go）、`/verify/sandbox-preview`（骨架）；任务支持 pause/resume/stop 与 standards/screenshots/diffs/history 字段。
- [x] NestJS/API 与 Web 增加暂停/恢复/停止控制（design-autofix 任务）。
- [x] Electron 桌面端骨架：`apps/desktop`（复用 `apps/web` dev/build）+ electron-builder 打包配置。
- [x] Docker 沙箱预览接口增强：`/verify/sandbox-preview`（SANDBOX_ENABLE 开关 + docker 可用性探测）。
- [ ] 待继续：Playwright 浏览器依赖安装与真实截图基线、VLM 评审结果驱动 DSL/代码 patch 闭环、Docker 沙箱实际跑生成项目、Kafka/Redis 实际队列、完整回归测试。

## 0. 当前项目基线（改造前必须确认）

- [ ] **确认现状快照（作为改造基线）**
  - 前端：`apps/web`（React 18 + Vite + zustand + 自定义 CSS，见 `apps/web/package.json`）
  - 后端：`apps/api`（NestJS 10 + TypeORM + PostgreSQL，见 `apps/api/package.json`）
  - 共享层：`packages/shared`（DesignDoc 契约/树操作/样式计算/HTML+React 导出，见 `packages/shared/src/*`）
  - 部署：`docker-compose.yml`（postgres + api + web），`apps/*/Dockerfile`
  - AI：`apps/api/src/ai/*`（OpenAI 兼容/Anthropic 协议网关，`/api/ai/providers|settings|generate`）
  - 编辑器：`apps/web/src/editor/*`（左侧 `LeftPanel`+`AIPanel`、中间 `CanvasStage`、右侧 `RightPanel`、顶部 `Toolbar`）
- [ ] **冻结基线分支/标签**：创建 `pre-refactor-baseline` tag，确保可回滚。
- [ ] **盘点现有行为回归清单**（改造后必须保持）：项目/页面 CRUD、AI 生成新页面/调整当前页面、画布编辑/撤销重做/自动保存、HTML/React 导出、Docker 一键启动。

## 1. 目标架构与决策（先定规约，再开工）

- [ ] **明确技术决策（写入 ADR）**
  - [ ] “前端技术栈不变”的边界：保持 React + Vite + zustand + TS 主体不变；新增 Electron 壳与 UI 组件层（shadcn/ui）作为增量改造。
  - [ ] 前端版本策略：当前 React 18；若升级 React 19，需评估 `react-dom`/`@vitejs/plugin-react`/依赖兼容性（单独里程碑）。
  - [ ] 后端策略：保留 NestJS 作为业务主后端；新增 Python FastAPI 作为 AI/视觉检测服务（独立 `apps/ai-service`）。
  - [ ] Supabase 使用边界（免费版可选）：仅用于 Auth/Storage/托管 Postgres 的可选方案；默认本地 Docker Postgres 为主，避免双源真相。
  - [ ] Kafka/Redis 落地范围：用于“生成后端代码模板/运行时脚手架”与实际平台能力分层（见第 7 节）。
- [ ] **目标目录结构（规划）**
  - `apps/web`：现有 Web 编辑器（保留）
  - `apps/desktop`：Electron 桌面端壳（新）
  - `apps/api`：NestJS 业务 API（保留/增强）
  - `apps/ai-service`：FastAPI（T2UI/视觉检测/规划编排）（新）
  - `packages/shared`：DesignDoc/DSL/导出器/协议（增强）
  - `packages/ui`（可选）：shadcn/ui + TS + zod 组件与 schema（新）
  - `docs/`：架构、ADR、TODO、运行手册
- [ ] **统一环境变量与密钥管理**：更新 `.env.example`，区分 web/api/ai-service/desktop；敏感 key 仅服务端持有。

## 2. UI2C 架构落地（核心流水线）

> UI2C：输入理解 → 规划编排 → DSL 中间表示 → 生成渲染 → 本地运行验证 → 一键生成 Docker

- [ ] **定义 UI2C 流水线契约（`packages/shared`）**
  - [ ] 新增 DSL 类型定义（建议 `packages/shared/src/dsl.ts`）：页面/组件/布局/约束/验收标准（acceptance criteria）。
  - [ ] 新增流水线状态模型：`understand | plan | dsl | generate | render | verify | fix | package`。
  - [ ] 新增校验层：zod schema（前后端共用）校验 AI 输出与 DSL。
- [ ] **输入理解（Understand）**
  - [ ] 扩展 `apps/api/src/ai/prompt.ts`：支持结构化输入（目标、页面类型、组件约束、验收标准）。
  - [ ] 输出标准化“需求理解结果”（JSON），落盘到项目/任务记录。
- [ ] **规划编排（Plan/Orchestrate）**
  - [ ] 在 `apps/ai-service`（FastAPI）实现编排器：任务拆解、步骤 DAG、失败重试策略。
  - [ ] NestJS `apps/api` 通过 HTTP/gRPC 调用 ai-service（新增 `ai-orchestrator` 模块）。
- [ ] **DSL 中间表示（DSL）**
  - [ ] 将现有 `DesignDoc`（`packages/shared/src/types.ts`）与新 DSL 对齐：明确“DSL → DesignDoc → 渲染/导出”映射。
  - [ ] 实现 DSL 校验/归一化（复用/扩展 `packages/shared/src/normalize.ts`）。
- [ ] **生成渲染（Generate/Render）**
  - [ ] 生成目标拆分：UI 设计稿（DesignDoc）+ 前端代码（Vue3/React19）+ 后端代码（NestJS 模板）+ Python（FastAPI 模板）。
  - [ ] 渲染链路：DSL/DesignDoc → `apps/web` 画布实时预览（复用 `CanvasStage`/`NodeView`）。
- [ ] **本地运行验证（Verify）**
  - [ ] 接入第 5 节视觉检测闭环：渲染结果截图/DOM 快照 → 检测 → 不通过则回到生成/修复。
- [ ] **一键生成 Docker（Package）**
  - [ ] 生成产物包含可运行 `docker-compose.yml` + Dockerfile + `.env.example` + 启动脚本（见第 6 节）。

## 3. 前端编辑器改造（布局与交互）

> 目标布局：左侧 AI 交互工具栏 / 中间编辑区域 / 右侧配置区域与导出

- [ ] **布局重构（基于现有组件演进）**
  - [ ] 左侧：合并/重构 `apps/web/src/editor/panels/LeftPanel.tsx` + `AIPanel.tsx` 为“AI 交互工具栏”（对话、提示词、生成模式、任务进度、验收点）。
  - [ ] 中间：保留 `apps/web/src/editor/canvas/CanvasStage.tsx` 为主编辑区；增强选中态/标注层。
  - [ ] 右侧：重构 `RightPanel.tsx` 为“配置 + 导出 + 验证”面板（属性、数据绑定、导出选项、视觉检测结果）。
  - [ ] 顶部：瘦身 `Toolbar.tsx`，保留全局操作（缩放/撤销/对齐/预览/发布）。
- [ ] **状态管理扩展（`apps/web/src/editor/store.ts`）**
  - [ ] 新增 UI2C 任务状态、验证结果、修复历史、导出配置（Vue3/React19/NestJS/FastAPI）。
  - [ ] 新增“验收标准”编辑与持久化字段（随页面/项目保存）。
- [ ] **AI 交互体验**
  - [ ] 支持流式状态展示（规划中/生成中/验证中/修复第 N 轮）。
  - [ ] 支持“按验收点重新生成/局部修复”。
- [ ] **样式与组件体系**
  - [ ] 引入 shadcn/ui + Tailwind（或保持现有 CSS 但组件按 shadcn 规范封装，需决策）并统一 tokens（对齐 `DESIGN.md`）。
  - [ ] 组件统一 TS + zod schema（表单/配置面板优先落地）。
- [ ] **保持不回归**：现有拖拽/缩放/多页面/撤销重做/自动保存/导出入口可用。

## 4. T2UI / UI2Code 严格质量闭环（必须）

### 4.1 UI 图加工（VLM Loop）
- [ ] VLM 自检对比：渲染截图 vs 设计目标/上一轮截图，输出结构化差异。
- [ ] 样式对齐：颜色/字体/间距/圆角/阴影/层级自动对齐。
- [ ] 图层规整：命名规范、分组、去冗余、导出友好。
- [ ] 可访问性：对比度、字号、点击区域、语义层级检查。
- [ ] 人工中断干预：暂停/停止/修改验收标准/手动改图后继续。
- [ ] 事后恢复：任务状态、轮次、截图、diff、patch 历史可恢复。

### 4.2 UI 转代码（VLM + Sandbox）
- [ ] VLM 结构理解：布局/组件层级/重复模式/状态识别。
- [ ] 组件拆分映射：DSL -> shadcn/ui + TS + zod 组件树。
- [ ] 沙箱预览：Docker/Playwright 沙箱运行生成代码并截图。
- [ ] 生成目标：Vue3 / React19；后端 NestJS+Postgres+Redis+Kafka；Python FastAPI。

### 4.3 自验证与迭代（严格收敛）
- [ ] 渲染截图（Playwright）。
- [ ] 视觉 diff（像素/布局/DOM 结构）。
- [ ] 定位差异并修复（节点/样式/代码）。
- [ ] loop 直到达预期；AI 自主制定严格标准（阈值/验收项/可访问性门槛）。
- [ ] 收敛退出条件：验收全通过 + diff < 阈值 + 连续 N 轮稳定。
- [ ] 安全阀：手动停止、最大轮次、预算上限、超时、可恢复。

## 4. T2UI 视觉检测与自动修复闭环（执行项）

- [ ] **验收标准（Expectation Spec）定义**
  - [ ] 在 DSL/页面模型中增加 `acceptance[]`：文本存在、元素存在、布局约束、颜色/字号区间、交互可达性等。
  - [ ] 支持用户在右侧面板勾选/编辑验收点（初始预期）。
- [ ] **视觉检测服务（`apps/ai-service` FastAPI）**
  - [ ] `POST /verify/render`：输入渲染产物（URL/HTML/截图）+ acceptance，输出 pass/fail + 差异报告。
  - [ ] 检测手段（分层）：
    - [ ] 规则检测：DOM 结构/样式/断言（Playwright）
    - [ ] 像素/布局检测：截图对比（阈值）/区域 OCR（可选）
    - [ ] 多模态模型视觉判定（可选，接现有 AI provider）
  - [ ] 产出结构化报告：失败项、定位（节点 id/selector）、建议修复动作。
- [ ] **自动修复编排器**
  - [ ] 在 `apps/ai-service` 实现 `verify -> diagnose -> patch -> re-render -> verify` 循环。
  - [ ] 循环控制：最大轮次默认无限（按需求）但必须支持**手动停止/超时熔断/预算上限**配置（防止失控）。
  - [ ] 修复策略：优先局部 patch（节点级），失败再全量重生成。
- [ ] **与编辑器集成**
  - [ ] `apps/web` 增加“验证/自动修复”按钮与进度面板；显示每轮 diff 与结果。
  - [ ] `apps/api` 新增任务接口（创建/查询/取消）持久化验证记录（Postgres 表）。
- [ ] **验收**
  - [ ] 给定一个示例页面与 3 条验收标准，系统可自动循环修复直到全部通过，并记录轮次与变更。

## 5. 代码生成能力（Vue3 / React19 / 后端模板）

- [ ] **前端代码生成（`packages/shared` 导出器扩展）**
  - [ ] 保留现有 `export-react.ts`（React 18/通用）并新增 `export-react19.tsx`（或参数化版本）。
  - [ ] 新增 `export-vue3.ts`（SFC + `<script setup lang="ts">`）。
  - [ ] 组件规范：shadcn/ui 风格映射（React 侧）+ TS + zod props/schema；Vue 侧对应等价组件规范（明确映射表）。
  - [ ] 导出内容包含：组件代码、类型、zod schema、README/依赖说明。
- [ ] **后端代码生成（模板）**
  - [ ] NestJS + PostgreSQL + Redis + Kafka 模板（注意：用户写“kafak”，按 Kafka 落地）：
    - [ ] 模块骨架（CRUD + DTO + zod/class-validator）
    - [ ] TypeORM/Prisma（二选一，默认贴合现有 TypeORM）
    - [ ] Redis 缓存/队列配置
    - [ ] Kafka producer/consumer 示例（`kafkajs`/Nest microservices）
  - [ ] Python 生成统一为 FastAPI 架构模板（pydantic + uvicorn + router/service/repo 分层）。
- [ ] **生成器入口**
  - [ ] Web 右侧“导出/生成”面板支持选择目标栈：`Vue3` / `React19` / `NestJS` / `FastAPI`。
  - [ ] API 提供 `POST /api/generate/code`（或复用 ai generate）返回多文件包（zip）。

## 6. Docker / 桌面端（Electron）与本地运行

- [ ] **Docker 化（全栈）**
  - [ ] 扩展 `docker-compose.yml`：新增 `ai-service`（FastAPI）、`redis`、`kafka`（+ zookeeper/kraft，按选型）、`desktop`（可选仅构建）。
  - [ ] 为 `apps/ai-service` 编写 Dockerfile（python slim + uv/pip）。
  - [ ] 为生成产物提供“一键生成 Docker”打包器（输出 compose + env + scripts）。
  - [ ] 健康检查：`/api/health`（Nest）+ `/health`（FastAPI）+ web 可达。
- [ ] **Electron 桌面端（`apps/desktop`）**
  - [ ] 新增 Electron 主进程/预加载/打包配置（electron-builder 或 forge）。
  - [ ] 加载方式：开发连 `http://localhost:5173`，生产加载打包后的 `apps/web/dist`。
  - [ ] 桌面能力：本地项目目录选择、导出文件写入、调用本地 Docker（可选）。
  - [ ] 与“前端技术栈不变”一致：复用 `apps/web` 构建产物，不重写 UI。
- [ ] **本地运行验证链路**
  - [ ] 一条命令启动：`docker compose up -d --build` 启动 web+api+ai-service+db(+redis/kafka)。
  - [ ] 桌面端可指向本地服务或内置服务地址。

## 7. 后端能力增强（NestJS）与可选 Supabase

- [ ] **NestJS API 扩展**
  - [ ] 新增模块：`tasks`（生成/验证任务）、`exports`（代码包导出）、`pipelines`（UI2C 状态）。
  - [ ] 实体/表：任务、任务步骤、验证报告、产物版本（TypeORM entities + migration 计划）。
  - [ ] 与 `apps/ai-service` 的内部鉴权（service token）与超时/重试策略。
- [ ] **Redis / Kafka 接入（平台侧，可选按阶段启用）**
  - [ ] Redis：任务队列/缓存/限流（NestJS `cache-manager`/ioredis）。
  - [ ] Kafka：异步任务事件（生成完成/验证完成）— 先做接口抽象，MVP 可先用内存队列。
- [ ] **Supabase（免费，可选）**
  - [ ] 方案 A：仅用 Supabase Postgres 替代本地 Postgres（改 `DATABASE_URL`）。
  - [ ] 方案 B：用 Supabase Auth 做登录（前端 `@supabase/supabase-js`，NestJS 校验 JWT）。
  - [ ] 方案 C：用 Supabase Storage 存截图/导出包。
  - [ ] 在文档中标注：免费额度/暂停策略风险，不作为唯一生产依赖默认项。

## 8. 质量、安全与验收

- [ ] **测试**
  - [ ] `packages/shared`：DSL/normalize/export 单测（vitest/jest 择一）。
  - [ ] `apps/api`：e2e（health/ai/generate/tasks）。
  - [ ] `apps/web`：关键交互 smoke（Playwright）。
  - [ ] `apps/ai-service`：验证器单测 + 端到端验证用例。
- [ ] **安全**
  - [ ] API key/Service role key 仅服务端；前端不落地敏感密钥。
  - [ ] 生成代码沙箱执行（Docker 隔离），禁止任意命令注入。
  - [ ] 验证循环熔断：最大时长/最大轮次可配置、手动取消、预算上限。
- [ ] **文档与交付**
  - [ ] 更新 `README.md`（新架构、启动方式、端口）。
  - [ ] 新增 `docs/ARCHITECTURE.md`、`docs/UI2C-PIPELINE.md`、`docs/RUNBOOK.md`。
  - [ ] 每个里程碑提供可演示的端到端路径。

## 9. 里程碑建议（按依赖顺序）

- [ ] **M1 基线与架构**：完成第 0/1 节，产出 ADR + 目录骨架 + compose 扩展草案。
- [ ] **M2 DSL & UI2C 最小闭环**：完成第 2 节最小链路（理解→DSL→渲染→导出），无视觉修复。
- [ ] **M3 编辑器布局改造**：完成第 3 节，三栏布局可用，旧功能不回归。
- [ ] **M4 视觉检测闭环**：完成第 4 节，自动修复可跑通并可停止。
- [ ] **M5 多栈代码生成**：完成第 5 节，Vue3/React19/NestJS/FastAPI 模板可导出。
- [ ] **M6 Docker+Electron 交付**：完成第 6/7 节，一键启动 + 桌面端可用。
- [ ] **M7 验收与加固**：完成第 8 节，回归通过、文档齐全。

## 10. 关键风险与待确认问题

- [ ] “前端技术栈不变”与“React19 / Electron / shadcn/ui”存在范围张力：需确认是“保持 React+Vite+TS 主体”还是“严格锁 React18 且不加新 UI 库”。
- [ ] 视觉检测“无限循环直到满足预期”需配套熔断（手动停止/超时/成本上限），否则可能死循环烧资源。
- [ ] Kafka/Redis 在本地 Docker 资源占用较高：建议 MVP 先抽象接口，默认用内存/Redis，Kafka 按需启用 profile。
- [ ] Supabase 免费版有暂停/额度限制：不建议作为默认唯一数据库；优先本地 Docker Postgres。
- [ ] 现有 `DesignDoc` 与新 DSL 的边界要先定：避免双协议漂移（建议 DSL 为超集，DesignDoc 为渲染子集）。
