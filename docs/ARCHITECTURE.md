# 架构说明（MVP 改造落地版）

## 当前落地（本次改造）

```text
apps/
  web/         React+Vite+zustand 编辑器（前端技术栈不变）
  api/         NestJS 主后端（业务/API/AI 网关/验证代理）
  ai-service/  FastAPI（UI2C 编排/视觉验收检测骨架）
packages/
  shared/      DesignDoc + DSL/UI2C 契约 + 导出器
```

## UI2C 流水线（目标）

1. 输入理解：自然语言/约束 -> RequirementSpec
2. 规划编排：RequirementSpec -> Plan(DAG)
3. DSL 中间表示：RequirementSpec + Plan + DesignDoc -> Ui2cDsl
4. 生成渲染：DSL -> DesignDoc/代码/页面
5. 本地运行验证：渲染结果 + acceptance -> VerifyReport
6. 自动修复循环：失败项 -> patch -> 再验证（支持停止/轮次上限）
7. 一键生成 Docker：产物打包（compose/dockerfile/env）

## 本次已接通

- `packages/shared/src/dsl.ts`：UI2C/DSL/验收/任务类型。
- `apps/ai-service`：`/health`、`/pipeline/understand`、`/pipeline/plan`、`/verify/render`、`/verify/autofix`。
- `apps/api`：`POST /api/ai/verify` 代理到 ai-service。
- `apps/web`：三栏布局（左 AI 交互/图层，中画布，右配置/导出/验证）；验证面板可调用 `/api/ai/verify`。
- `docker-compose.yml`：新增 `ai-service`、`redis`，Kafka 以 `full` profile 可选启用。

## AI 生成收敛循环（强制规则）

- 当使用 `opencode-go` 免费模型（如 `*-free`）进行 **AI 设计** / **设计转代码** 时，必须走 loop：
  1. 生成（design/code）
  2. 校验（JSON/DSL/schema/验收规则/结构完整性）
  3. 反馈修复（将问题回灌模型）
  4. 重复直到收敛
- 收敛条件（MVP）：无阻断问题（可解析、结构合法、关键节点完整、验收通过）。
- 安全阀：最大轮次/手动停止/预算上限（避免无限烧 token）。
- API 响应返回 `loop` 元信息（iterations/converged/issues）。

## UI 图加工（VLM Loop）要求

- VLM 自检对比：渲染截图 vs 设计目标/上一轮截图，输出差异项。
- 样式对齐：颜色/字体/间距/圆角/阴影/层级对齐设计规范。
- 图层规整：命名规范、分组合理、无冗余节点、可导出。
- 可访问性高：对比度、字号、点击区域、语义层级（基础检查）。
- 人工干预：可暂停/中断/修改验收标准后恢复。
- 事后恢复：任务状态持久化（轮次、截图、diff、决策、patch 历史）。

## UI 转代码（VLM + Sandbox）要求

- VLM 结构理解：识别布局、组件层级、重复模式、状态/交互。
- 组件拆分映射：DesignDoc/DSL 节点 -> 组件树（shadcn/ui + TS + zod）。
- 沙箱预览：生成代码在隔离环境运行（Docker/Playwright sandbox）后截图验证。
- 代码质量：类型通过、lint 通过、组件可复用、无硬编码敏感信息。

## 自验证与迭代（严格）

- 渲染截图（Playwright）
- 视觉 diff（像素/布局/结构）
- 定位差异并修复（节点/样式/代码级）
- loop 直到达到预期；AI 自主制定严格标准（可配置阈值）
- 收敛信号：验收全通过 + diff 低于阈值 + 连续 N 轮无新增问题
- 安全阀：手动停止、最大轮次、预算上限、超时

## 数据层（PostgreSQL + Prisma）

- ORM：**Prisma**（唯一数据访问方式）；schema 真源 `apps/api/prisma/schema.prisma`（`Project`/`Page`/`AiSetting` -> `projects`/`pages`/`ai_settings`）。
- Nest 装配：`apps/api/src/prisma/`（`PrismaModule` 为 `@Global()`，`PrismaService` 管理连接生命周期）替代原 `TypeOrmModule.forRoot/forFeature`。
- Migration：`apps/api/prisma/migrations/`；`0_init` 为对既有库的 baseline（`prisma migrate resolve --applied 0_init`，数据无损），`20261215104000_align_legacy_typeorm_artifacts` 幂等对齐历史 TypeORM 的约束名与 DB 侧默认值。生产容器启动时由 `apps/api/docker-entrypoint.sh` 执行 `prisma migrate deploy` 后再启动 API。
- 已移除 TypeORM `synchronize:true` 自动建表；JSONB 字段（`pages.doc`、`ai_settings.data`）仍在 service 边界用 `normalizeDesignDoc` / `normalizeSettings` 做运行时校验，不依赖 Prisma 的 JSON 类型做编译期保证。
- 回滚：迁移前的代码 tag `pre-prisma-migration`；数据侧迁移前 `pg_dump` 备份。

## 下一步（按 TODO）

- 将 `AIPanel` 生成链路升级为任务化 UI2C（任务ID、阶段状态、日志）。
- 在 ai-service 接入 Playwright 截图/DOM 断言与多模态视觉检测。
- 实现自动修复循环（有状态 worker，支持取消/预算熔断）。
- 补齐 Vue3/React19/NestJS/FastAPI 代码生成器与 zip 打包。
- 新增 Electron `apps/desktop` 壳并复用 web 构建产物。
