# PostgreSQL + Prisma 迁移改造 TODO

> 生成日期：2026-12-15  
> 基准：当前仓库 `main` 工作区快照（`apps/api` 使用 NestJS 10 + TypeORM + PostgreSQL）
> 执行记录：2026-12-15 完成 TypeORM -> Prisma 迁移（策略 A，baseline `0_init`，现有数据保留）。

## 0. 结论与范围

- [x] **确认迁移目标**：数据库继续使用 PostgreSQL（已落地：`docker-compose.yml` 的 `postgres:16-alpine`；`apps/api/prisma/schema.prisma` 的 `provider = "postgresql"`）；本次迁移对象是 **ORM：TypeORM -> Prisma**。
- [x] **范围边界（仅 `apps/api`）**
  - 纳入：`apps/api` 的数据模型、数据访问、Nest 模块装配、构建/启动/Docker 流程。
  - 不纳入：`apps/ai-service`（Python/FastAPI，不访问 DB）、`apps/web`、`packages/shared`（仅被 API 作为类型/工具引用，无 DB 依赖）、Redis/Kafka（compose 中存在但 API 代码未使用）。
- [x] **不做项（避免范围膨胀）**：不换数据库；不重构业务接口契约（`/api/projects`、`/api/pages`、`/api/ai/*` 请求/响应保持兼容）；不顺带引入新领域模型。

## 1. 当前基线（改造前必须确认）

- [x] **冻结基线**：tag `pre-prisma-migration`（指向迁移前 HEAD）。
- [x] **现状盘点（代码事实）**
  - 依赖：`apps/api/package.json` -> `@nestjs/typeorm`、`typeorm`、`pg`（迁移后已移除）。
  - 连接与 schema：原 `apps/api/src/app.module.ts` -> `TypeOrmModule.forRoot({ url: process.env.DATABASE_URL, synchronize: true, entities: [Project, Page, AiSetting] })`（无 migration）。
  - 实体（3 张表）：
    - `projects`（`id uuid PK`，`name text`，`created_at/updated_at`，`pages` 1-N）。
    - `pages`（`id uuid PK`，`project_id uuid FK -> projects ON DELETE CASCADE`，`name text`，`doc jsonb`，索引 `pages_project_id_idx`，时间戳）。
    - `ai_settings`（`id text PK default 'global'`，`data jsonb`，时间戳）。
  - 数据访问（仅 6 个业务文件触达 ORM）：`app.module.ts`、`catalog/catalog.module.ts`、`catalog/catalog.service.ts`、`ai/ai.module.ts`、`ai/ai.service.ts`、`seed/seed.service.ts`。
  - 查询特征：Repository CRUD；1 处 `createQueryBuilder` 聚合 pageCount（`catalog.service.ts`）；1 处事务创建 project+page（`catalog.service.ts`）；1 处并发兜底 `insert`（`ai.service.ts`）；`preload`+`save` 更新模式；`remove(entity)` 删除。
  - API 无 DB 单测（`apps/api` 下无 `*.spec/*.test`）。
- [x] **基线行为回归清单（迁移后必须保持）**
  - `GET/POST /api/projects`、`GET/PATCH/DELETE /api/projects/:id`
  - `POST /api/projects/:id/pages`、`PATCH/DELETE /api/pages/:pageId`
  - `GET/PUT /api/ai/settings`、`GET /api/ai/providers`、`POST /api/ai/generate`
    - 注：现有代码只有 `PUT /api/ai/settings`（无 GET 路由，迁移前即如此，未改变契约）；`providers/generate` 依赖外部模型网关，冒烟以路由可用为准。
  - 启动种子：空库自动创建“欢迎使用 RunUI AI”项目与示例页（`SeedService.onModuleInit`）
  - 健康检查：`GET /api/health`；Docker compose 启动链路可用

## 2. 目标结构与技术决策

- [x] **确定 Prisma 落地形态（NestJS）**
  - 新增 `apps/api/prisma/schema.prisma`（单一 schema 真源）。
  - 新增 `apps/api/src/prisma/prisma.service.ts`（`extends PrismaClient`，`onModuleInit` connect，`onModuleDestroy` disconnect）。
  - 新增 `apps/api/src/prisma/prisma.module.ts`（`@Global()` 导出 `PrismaService`），替代 `TypeOrmModule.forRoot/forFeature`。
- [x] **迁移策略选择（需在执行前拍板）**
  - 采用 **策略 A**（保留现有数据）：对现有库 `prisma db pull` 校对 -> 手写目标 schema -> `0_init` baseline migration -> `prisma migrate resolve --applied 0_init`（现有库数据零丢失；新库 `prisma migrate deploy` 全量建表）。
- [x] **字段/类型约定（与现库对齐）**
  - `id` 统一 `@db.Uuid @default(uuid())`（`ai_settings.id` 除外，为 `String @id @default("global")`）。
  - 时间字段 `createdAt @default(now())` / `updatedAt @updatedAt`，列名映射沿用 `@map("created_at")` / `@map("updated_at")` / `@@map("...")`（保留现库 `timestamp(6)` 精度）。
  - `doc`、`data` 使用 `Json`（`@db.JsonB`）；TS 侧边界继续用 `normalizeDesignDoc` / `normalizeSettings` 做运行时校验，不把 Prisma Json 当强类型保证。
- [x] **环境变量**：沿用 `DATABASE_URL`（Prisma 默认识别）；`.env.example` 已补充 Prisma 说明（含本地库连接示例与可选 `SHADOW_DATABASE_URL`，默认不引入）。

## 3. 实施 TODO（按依赖顺序）

### M1：引入 Prisma（不改业务逻辑）
- [x] 在 `apps/api` 安装依赖：`prisma` + `@prisma/client`；移除 `@nestjs/typeorm`、`typeorm`、`pg`、`@types/pg`。
- [x] 新增 `apps/api/prisma/schema.prisma`（`provider = "postgresql"`，`url = env("DATABASE_URL")`）。
- [x] 按现有实体精确建模（核对字段名/默认值/索引/级联）：
  - `Project` -> `@@map("projects")`，`pages Page[]`
  - `Page` -> `@@map("pages")`，`projectId @map("project_id") @db.Uuid`，`doc Json @db.JsonB`，`project Project @relation(fields:[projectId], references:[id], onDelete: Cascade)`，`@@index([projectId], map: "pages_project_id_idx")`
  - `AiSetting` -> `@@map("ai_settings")`，`id String @id @default("global")`，`data Json @db.JsonB`
- [x] 执行 `prisma generate`；`prisma generate` 已接入 `apps/api` 的 `build` 脚本（`build`: `prisma generate && tsc`），保证 CI/Docker 可生成 client。
- [x] 策略 A baseline：`0_init` migration 已建立并在现有库标记 applied（不破坏现有数据）。

### M2：替换 Nest 数据层装配
- [x] 新增 `PrismaModule`/`PrismaService`，并在 `AppModule` 用其替换 `TypeOrmModule.forRoot/forFeature`（`apps/api/src/app.module.ts`）。
- [x] `CatalogModule` / `AiModule` 去掉 `TypeOrmModule.forFeature`，改为注入 `PrismaService`。
- [x] 统一 Prisma 异常到 HTTP 语义（最少覆盖）：`P2025`（记录不存在）-> 404；`P2002`（唯一冲突，settings 并发兜底）-> 用 `upsert` 规避后读取。

### M3：按模块迁移数据访问（保持接口不变）

- [x] **`catalog/catalog.service.ts`（核心）**
  - `list()`：`project.findMany({ orderBy: { createdAt: 'asc' } })` + `page.groupBy({ by: ['projectId'], _count: { id: true } })`（替换 `createQueryBuilder` 聚合）。
  - `create(name)`：交互式事务创建 project + 首个 page，`doc` 仍用 `createEmptyDoc('页面 1')`。
  - `findOrFail(id)`：`findUnique({ where: { id }, include: { pages: { orderBy: { createdAt: 'asc' } } } })`，空则 404（保留 UUID 校验）。
  - `update(id,name)`：`update` + 捕获 `P2025` -> 404（替换 `preload+save`）。
  - `remove(id)`：`delete({ where: { id } })` + `P2025 -> 404`（保留级联删除行为）。
  - `createPage/updatePage/removePage`：对应 `create/update/delete`；`doc` 入库前仍走 `normalizeDesignDoc`（保留 422 报错语义）。
  - 返回结构/字段名与现有 controller 契约保持一致（`pageCount`、`createdAt/updatedAt` 序列化不变）。
- [x] **`ai/ai.service.ts`**
  - `loadSettings()`：`findUnique({ where: { id: 'global' } })`；不存在则 `upsert`（update 为空，替换 `insert` 兜底）。
  - `saveSettings()`：`upsert({ where:{id:'global'}, create:{...}, update:{...} })`。
  - JSON 字段读写继续通过 `normalizeSettings/defaultsSettings` 做边界归一化。
- [x] **`seed/seed.service.ts`**
  - `projectRepo.findOne({ where: {} })` -> `prisma.project.findFirst()`；空库时事务创建 project + 示例 page，保留“失败仅日志不阻断启动”的行为。
- [x] **`health.controller.ts`**：保持现状（未增加 DB ping，`/api/health` 成功响应格式不变）。

### M4：清理 TypeORM 遗留
- [x] 删除 `apps/api/src/entities/*`；全仓确认无 `typeorm` / `@nestjs/typeorm` / `InjectRepository` / `Repository` 残留引用。
- [x] 清理 `app.module.ts` 中 TypeORM 配置与实体 import；`tsconfig.json` 中 `experimentalDecorators/emitDecoratorMetadata` 保留（Nest 仍需要）。
- [x] 更新 `apps/api/package.json` scripts（`prisma:generate`、`prisma:migrate:deploy`、`prisma:migrate:dev`、`prisma:studio`）。

### M5：构建/部署/运行链路适配
- [x] **Dockerfile（`apps/api/Dockerfile`）**：builder 阶段复制 `prisma/schema.prisma` 并执行 `prisma generate`；运行镜像在 `node_modules` 就位后再次 `prisma generate`（`pnpm deploy --prod` 不带构建期生成产物）。镜像已实际构建通过，并在容器内端到端验证（entrypoint migration + 启动 + 健康检查）。
- [x] **启动时 migration**：采用方案 (a)：`apps/api/docker-entrypoint.sh` 先 `prisma migrate deploy` 再 `node dist/main.js`（`prisma` 因此移入 runtime dependencies）。禁止在生产继续使用 `synchronize` 语义。
- [x] **docker-compose.yml**：Postgres 服务不变；API 由 entrypoint 自动执行 migration（无需额外 init job）；`.env.example` 已补充 Prisma 说明。
- [x] **本地开发文档/脚本**：`README.md`/`Makefile` 已更新（`prisma:migrate:dev`、`prisma:generate`、`prisma:studio`）。

### M6：验证与回归

- [x] **静态/构建**：`pnpm --filter @runui-ai/api build`、`pnpm --filter @runui-ai/shared build`、`pnpm --filter @runui-ai/web build` 全部通过。
- [x] **运行冒烟（本地）**
  - 空库（scratch DB + `migrate deploy`）启动 -> 自动种子成功；`GET /api/health` 正常。
  - 项目 CRUD + 页面 CRUD + `doc` JSON 保存/回读（含非法 doc 返回 422）。
  - `PUT /api/ai/settings`（含 8 并发写入后仍只有 1 行 global）。
  - `pageCount` 聚合正确；删除 project 后 pages 级联删除。
- [x] **契约核对**：前端 `apps/web` 对 `/api/projects*`、`/api/pages*`、`/api/ai/*` 的调用字段无回归（日期仍为 ISO 字符串、`doc` 结构不变、错误码 404/422 保持）。
- [x] **数据迁移演练（策略 A）**：在现有数据卷（2 projects / 4 pages / 1 ai_settings）上标记 baseline 并启动 API 读取，无数据丢失；约束名与 DB 侧默认值已通过 `20261215104000_align_legacy_typeorm_artifacts` 对齐，`prisma migrate diff` 对现有库与新建库均为空。

## 4. 风险与回滚

- [x] **风险：`synchronize:true` 历史包袱** -> 现库结构与 schema 可能漂移。缓解：先 `db pull` 对齐真实库，再出 baseline migration。
- [x] **风险：JSON 类型弱化**（`DesignDoc`/`AiSettingsData` 变 `JsonValue`）-> 编译期漏检。缓解：保留运行时 normalize；在 service 边界集中做类型收窄（`asJson` 单点 cast）。
- [x] **风险：事务/异常语义变化**（TypeORM `preload/remove/insert` -> Prisma `update/delete/upsert`）。缓解：已对 404/422/并发冲突做冒烟验证。
- [x] **风险：Docker 构建遗漏 `prisma generate`** 导致运行时报 `@prisma/client` 未初始化。缓解：generate 已固化进 build 链与运行镜像构建步骤，镜像构建与容器启动均已验证。
- [x] **回滚**：保留 `pre-prisma-migration` tag；迁移前已 `pg_dump` 备份现有库；若上线异常，回滚应用镜像到旧 tag（策略 A 下表结构兼容则无需回滚数据）。

## 5. 完成定义（DoD）

- [x] `apps/api` 不再依赖 `typeorm` / `@nestjs/typeorm`，仅通过 Prisma 访问 PostgreSQL。
- [x] `schema.prisma` 覆盖现有 3 表且 migration 可重复执行（`prisma migrate deploy` 干净通过）。
- [x] 第 1 节“基线行为回归清单”全部通过（`GET /api/ai/settings` 本就不存在，未新增路由）。
- [x] `docker compose up -d --build` 可一键启动（含可用的 migration 步骤），README/`.env.example` 已同步。
  - 验证方式：`docker compose config -q` 通过；API 镜像实际构建通过并以容器方式端到端运行（entrypoint 自动 `prisma migrate deploy` -> 启动 -> `/api/health` 与 `/api/projects` 正常）。本机 5432 被其它项目占用，未整套拉起 compose，属环境限制而非代码问题。
- [x] 变更记录写入 `docs/ARCHITECTURE.md`（数据层：TypeORM+synchronize -> Prisma+migrate）并更新本文件勾选状态。
