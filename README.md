# Figma AI · 在线设计 monorepo

一句话生成设计稿 → 像用 Figma 一样在线拖拽编辑 → 一键导出 HTML / React 代码。
AI 自动使用 opencode2 的大模型：优先 **OpenCode Go 订阅**（`opencode-go` provider，带会话头直连 Go 网关；付费额度触顶自动换免费模型），其次 opencode 控制台，再往后 NVIDIA NIM 兜底；并可在网页 ⓘ"AI 模型"面板里零重启无缝切换（OpenAI / Anthropic / DeepSeek / NVIDIA / Ollama / 自定义网关）。

```
├── apps/
│   ├── api        # NestJS 10 + TypeORM/Postgres：项目/页面 CRUD、AI 网关抽象（opencode/OpenAI 兼容、Anthropic 协议）
│   └── web        # React 18 + Vite + zustand：无限画布编辑器、图层/属性面板、AI 生成面板、导出
├── packages/
│   └── shared     # 设计文档(DesignDoc)契约、树操作、样式计算、HTML/React 导出器、AI 输出规范化
├── docker-compose.yml      # postgres + api + web
├── apps/*/Dockerfile       # 多阶段构建（pnpm workspace）
├── scripts/deploy.sh       # 一键部署：cp .env → docker compose up -d --build → 健康检查
└── Makefile
```

## 快速开始

### 一键 Docker 部署（推荐）

```bash
make up                # = docker compose up -d --build
# 或 bash scripts/deploy.sh
# 打开 http://localhost:3000
```

首次启动自动建库建表并写入示例项目。AI 生成密钥注入方式（任选其一，优先级：网页设置面板 > .env > opencode CLI 自动发现）：

| 方式 | 操作 |
| --- | --- |
| 网页设置（即时生效） | 右上角「AI 模型」→ 选 provider → 填 API Key → 保存 |
| `.env` 环境变量 | `OPENCODE_GO_API_KEY=oc_sk-xxx`（Go 订阅）或 `OPENCODE_API_KEY` / `OPENAI_API_KEY` 等 |
| opencode CLI 自动发现（零配置） | 本机装有 opencode CLI 时，`deploy.sh` 自动执行 `opencode auth export` 导出 Go 订阅/控制台凭据挂载进容器；CLI 重新登录后下次 `deploy.sh` 自动同步 |

默认激活 `opencode-go` 网关 + `glm-5.3-flash`（Go 套餐最便宜日抛款，周/月额度充裕）；付费额度触顶时自动降级免费模型（`iceman-contributor-free` 不限地区时段），生成失败自动沿「付费 → 免费 → 下一 provider」链条重试。模型列表从 `/models` 动态拉取（5 分钟缓存），下拉即可切换，无需重启。

### 本地开发

```bash
pnpm install
make up-db                   # 或 docker compose up -d postgres
pnpm dev                     # turbo 并行：api(3001, nest --watch) + web(5173, vite proxy /api)
# 打开 http://localhost:5173
```

本地无 Docker 时请把 `DATABASE_URL` 指向任一 Postgres。

## 能力速览

- **AI 生成**（聊天→设计稿）：一句话描述需求 → 后端以严格 system prompt 调用大模型 → 输出 JSON 设计稿 → 共享层 `extractJsonLoose + normalizeDesignDoc` 宽松修复 → 画布可视化；支持「生成新页面 / 调整当前页面」两种模式。
- **编辑器**：无限画布缩放（⌘+/滚轮）、平移、8 向手柄缩放（⇧ 保比例）、文本行内编辑、右键菜单、对齐/层级/复制粘贴、图层树、属性面板、多页面、撤销/重做（⌘Z）、自动保存、`⇧1` 适配视图。
- **导出**：`packages/shared` 是唯一渲染真源（编辑画布与导出器共用 `computeStyle/computePosition`），导出 HTML（独立文件）或 React 组件（.tsx，默认导出）。
- **模型无缝切换**：`GET /api/ai/providers` 动态聚合（模型发现 + 密钥来源徽标），`PUT /api/ai/settings` 持久化到 `ai_settings`；单次请求也可带 `provider/model` 覆盖。
- **API**：`/api/projects`、`/api/projects/:id/pages`、`/api/pages/:pageId`、`/api/ai/{providers,settings,generate}`、`/api/health`。

## 常用运维

```bash
pnpm docker:logs     # 跟踪 api/web 日志
make down            # 停止（卷保留）
docker compose down -v   # 彻底清库
```

### 常见问题

- **AI 生成报「密钥已过期 / 额度超限」**：自动降级链已内置（Go 付费→免费→控制台→NVIDIA）。若全部失败：网页「AI 模型」面板填新 key，或在 opencode CLI 里重新 `/connect` 后重跑 `bash scripts/deploy.sh`（会重新导出凭据）。
- **AI 生成报「无法解析为设计稿」**：对同一模型自动重试 1 次后沿链条降级；仍失败多为网络抖动，稍后重试即可。
- **端口占用**：web `3000`、api `3001`、postgres `5432`，可在 `docker-compose.yml` 修改。
- **Ollama**：`.env` 里 `OLLAMA_BASE_URL=http://host.docker.internal:11434/v1`，compose 已加 `host-gateway`。

## 技术说明

- 布局协议：所有节点 `x/y` 为相对父节点坐标，绝对定位渲染；frame 默认 `overflow:hidden`（同 Figma）。导出 HTML/React 与画布渲染逐像素同源。
- AI 网关：opencode 为 OpenAI 兼容协议（`POST {base}/chat/completions`）；Anthropic 走 `v1/messages`；统一 170s 超时、结构化错误（400/502/422）。
- 数据库：TypeORM `synchronize:true` 自动建表（脚手架默认；生产建议改迁移模式）。
