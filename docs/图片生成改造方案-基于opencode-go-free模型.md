# 图片生成改造方案（基于 opencode-go 免费模型 + 开源栈）

> 日期：2026-04-17  
> 适用仓库：`/Users/lee/Documents/ai/Figma-ai`（RunUI AI）  
> 目标：在**当前机器可实际跑通**的前提下，基于现有 DesignDoc DSL + render 架构，落地一套“可实现、可渐进上线”的图片生成能力。  
> 关联现状文档：`docs/设计图PNG渲染与Sana出图TODO.md`（A 渲染管线 / B Sana 素材管线的基线与实测）。

---

## 1. 结论先行

- **可行，但要分层做。** 本机是 Intel Mac（无 CUDA/MPS 可用 GPU 加速），适合“LLM 出 JSON/SVG + CPU 小模型出少量位图 + 浏览器渲染出整图”的组合，不适合重型 SDXL/FLUX 本地实时出图。
- **opencode-go 免费模型在这里的角色不是“直接生成像素”，而是“生成 JSON/文本指令”。** 这与项目现状一致：`apps/api/src/ai/prompt.ts` 约束模型只出 JSON，`ai.service.ts` 解析/normalize 后渲染。图片链路应复用同一模式：
  - LLM 产出：`image plan JSON`（给哪个节点配图、提示词、风格、尺寸、是否用 SVG/位图）
  - LLM 产出：`SVG/渐变/装饰 JSON`（可直接落到 DesignDoc 或 `image.src` data URL）
  - 本地开源渲染器产出：PNG/JPEG/最终设计图
- **推荐落地顺序：P0 SVG/提示词增强（当天可用，零新模型）→ P1 Sana 位图补全（已具备，补齐产品化）→ P2 整图渲染与异步化（已具备原型，补稳定性）。**

---

## 2. 机器基线（实测）

| 项目 | 实际情况 | 对方案的影响 |
|---|---|---|
| OS/CPU | macOS 26.7.4，x86_64，Intel i5-1038NG7 4C/8T | 无 Apple Silicon MPS；只能 CPU 推理 |
| 内存 | 32 GB | 跑 Sana 0.6B CPU 可行（实测峰值 RSS ~12.4GB） |
| GPU | Intel Iris Plus，VRAM 1.5GB（动态） | 不走 CUDA；PyTorch GPU 路线不可用 |
| Python | 3.11.17（ServBay） | 与 `requirements-images.txt` 兼容 |
| Node/pnpm | Node 可用，pnpm 可用 | 现有 monorepo 可直接开发 |
| Docker | 29.10.2 | 可用于隔离/部署，但本机 CPU 出图仍慢 |
| Ollama | 已安装（ServBay） | 可作为本地 LLM 兜底（非图片主链路） |
| ffmpeg | 已安装 | 后续图片/动效导出可复用 |
| ComfyUI | 未安装 | 不作为主路径 |
| 网络/模型 | HuggingFace 直连不稳定，hf-mirror 可用 | Sana 权重下载走 `HF_ENDPOINT=https://hf-mirror.com` |

**结论：** 本机最现实的开源图片栈 = `Playwright(Chromium)` 渲染 + `Sana 0.6B(diffusers+torch cpu)` 少量位图 + `opencode-go free LLM` 负责 JSON/SVG/提示词编排。

---

## 3. 现有实现基线（代码事实）

已具备（可复用，不重造）：

- **DSL/渲染真源**：`packages/shared/src/types.ts`（`image` 节点含 `src/fill/radius` 等）、`packages/shared/src/normalize.ts`（`image.src` 长度上限 500000，缺 src 时仍是合法节点）、`packages/shared/src/export-html.ts`（无 `src` 走渐变占位）。
- **AI JSON 生成闭环**：`apps/api/src/ai/ai.service.ts` 已有 `generate -> parse/normalize -> evaluateDesignDoc -> 反馈重试(最多3轮, free/opencode-go) -> 模型降级`。
- **图片素材补全（B）原型**：`apps/api/src/ai/image-gen.service.ts`
  - 开关 `IMAGE_GEN_ENABLED=1` 才启用；默认关。
  - 选“无 src 的大 image 节点”（面积 >= 120*120，默认最多 1 张）调用 `apps/ai-service/scripts/sana_generate.py`。
  - 512px/12 steps/CPU，超时 180s，失败仅 warning，不阻塞设计稿生成。
  - 结果以 `data:image/jpeg;base64,...` 写回 `node.src`。
- **Sana 脚本**：`apps/ai-service/scripts/sana_generate.py`（`Efficient-Large-Model/Sana_600M_512px_diffusers`，torch float32 cpu）。
- **整图渲染（A）原型**：`apps/ai-service/app/routers/render.py` + `services/visual.py`（HTML -> Playwright/Chromium -> PNG/JPEG base64）；API 侧有 `/api/ai/render` 代理模式。
- **前端**：image 节点可显示 `src`；右侧属性可填 URL/上传 data URL；导出链路已有 HTML/React。

现有缺口（本方案要补）：

1. 图片提示词是本地字符串拼接（`doc.name + node.name + userPrompt`），不稳定、不可控、不可审计。
2. 只有“位图生成”一条路；没有“LLM 生成 SVG/矢量插图”的轻量路（而这在本机最稳）。
3. 生成是同步阻塞请求（Sana 单张 ~84s，冷启动更久），产品体验差。
4. 无统一“图片计划”结构（哪些节点该出图、出什么图、用哪种引擎、失败回退策略）。
5. 无缓存/去重（相同 prompt+尺寸重复生成）。
6. 无独立“只生成图片/重生成某节点图片”接口。

---

## 4. 总体方案（分层）

```text
用户 prompt / 现有 DesignDoc
        │
        ▼
[opencode-go free LLM]  —— 只输出 JSON（规划/提示词/SVG）
        │
        ├─ Layer 1: ImagePlan JSON（节点选取 + prompt + style + engine + size）
        ├─ Layer 2: SVG/装饰资产 JSON（可直接作为 image.src 的 data:image/svg+xml）
        └─ Layer 3: 文案/alt/可访问性 JSON
        │
        ▼
[Asset Resolver（本地开源执行器）]
        ├─ svg  : LLM JSON -> sanitize -> data URL（秒级，CPU 零压力）
        ├─ sana : prompt JSON -> sana_generate.py -> JPEG data URL（慢，CPU）
        └─ render: DesignDoc -> exportHtml -> Playwright -> PNG（整图导出）
        │
        ▼
写回 DesignDoc.image.src / 返回 PNG
（失败：保留渐变占位 + warning，不阻塞）
```

**关键原则：**
- LLM 只负责“结构化决策与文本资产”，不负责像素。
- 所有图片生成可开关、可超时、可降级。
- 任何图片失败都不影响设计稿 JSON 主链路（延续现有行为）。
- 优先小而稳：1 张 hero 图 > 多张失控图；SVG 优先于位图。

---

## 5. 分阶段改造计划

### P0（建议先做，0.5~1 天，立即可用）

**目标：不用新下模型，先把“图片生成”变稳、可控、可解释。**

#### P0-1 新增 ImagePlan（LLM JSON）规划层
- 新增 `apps/api/src/ai/image-plan.ts`（或同等模块）：
  - 输入：`doc`（normalize 后）、`userPrompt`、可选节点列表。
  - 通过 opencode-go free 模型生成 JSON：
    ```json
    {
      "version": 1,
      "items": [
        {
          "nodeId": "img_hero",
          "engine": "svg|sana|skip",
          "purpose": "hero",
          "prompt": "clean flat landing-page illustration, blue purple gradient ...",
          "negativePrompt": "text, watermark, logo, blurry",
          "aspect": "16:9",
          "style": "flat-vector"
        }
      ]
    }
    ```
  - 复用现有 `extractJsonLoose + normalize` 风格做宽松解析与校验（白名单 engine、长度限制、nodeId 必须存在且 type=image）。
- 接入点：`AiService.generate()` 在 `normalizeDesignDoc` 成功后、Sana 补图前调用；失败则回退到现有 `buildPrompt()`。

#### P0-2 LLM 生成 SVG（本机最稳的“生成图片”）
- 对 `engine=svg` 的 image 节点，让 opencode-go free 模型输出**受限 SVG JSON**（不是任意脚本）：
  ```json
  { "nodeId":"...", "svg":"<svg ...>...</svg>", "background":"#F6F7FB" }
  ```
- 后端做安全清洗：仅允许 `<svg><g><path><rect><circle><ellipse><defs><linearGradient><stop></svg>` 等白名单标签/属性；移除 `<script>`/`on*`/外链。
- 存储为 `data:image/svg+xml;utf8,...`（或 base64）写入 `node.src`，需确保不超过 `normalize.ts` 的 500000 长度限制；超限则简化/回退。
- 价值：**秒级、零下载、无 GPU、与“LLM 生成 JSON/文本”完全一致**。

#### P0-3 提示词与负面词模板化
- 把 `image-gen.service.ts` 的 `buildPrompt()` 升级为：
  - 优先用 ImagePlan.prompt；
  - 否则用规则模板：`场景 + 主体 + 风格 + 配色 + 构图 + no-text`。
  - 默认负面词：`text, letters, watermark, logo, UI screenshot, blurry, low quality, deformed`。
- 增加“中文业务词 -> 英文视觉提示词”映射由 LLM 完成（free 模型足够）。

#### P0-4 配置与可观测
- `.env.example` 补齐：
  ```env
  IMAGE_GEN_ENABLED=0
  IMAGE_GEN_PROVIDER=sana            # sana|svg|auto
  IMAGE_GEN_MAX_IMAGES=1
  IMAGE_GEN_TIMEOUT_MS=180000
  IMAGE_GEN_MODEL=Efficient-Large-Model/Sana_600M_512px_diffusers
  IMAGE_GEN_SVG_ENABLED=1
  IMAGE_PLAN_ENABLED=1
  ```
- API 返回增加可选字段（不破坏现有）：`imagePlan`, `imageWarnings`, `imageAssets[]`（nodeId/engine/elapsedMs/status）。

**P0 验收：** 不开 Sana 也能给 hero image 节点生成可显示的 SVG 图；开启 Sana 时提示词来自 LLM JSON plan；失败不阻塞 `/api/ai/generate`。

---

### P1（1~2 天，产品化 Sana CPU 位图）

**目标：把现有 Sana 原型变成“本机可稳定使用”的可选能力。**

#### P1-1 环境与依赖固化（按本机实测）
- 使用现有 `apps/ai-service/requirements-images.txt`（已锁 torch 2.2.2 / diffusers 0.32.2 / numpy<2 / sentencepiece wheel）。
- 安装命令（本机）：
  ```bash
  cd /Users/lee/Documents/ai/Figma-ai/apps/ai-service
  python3 -m venv .venv-sana
  .venv-sana/bin/pip install --upgrade pip
  .venv-sana/bin/pip install --only-binary=:all: -r requirements-images.txt
  ```
- 模型下载（走镜像）：
  ```bash
  export HF_ENDPOINT=https://hf-mirror.com
  .venv-sana/bin/python - <<'PY'
  from diffusers import SanaPipeline
  SanaPipeline.from_pretrained('Efficient-Large-Model/Sana_600M_512px_diffusers')
  print('ok')
  PY
  ```
- 验收：`sana_benchmark.py`/单张 512x512/12 steps 可产图；记录耗时。

#### P1-2 Node 侧 ImageGenService 增强
改造 `apps/api/src/ai/image-gen.service.ts`：
- 支持 `engine=auto`：优先 SVG（快）-> 需要照片感/复杂插图再 Sana。
- 支持按 `nodeId` 指定生成（为后续“重生成此图”做准备）。
- 增加缓存键：`sha256(model+prompt+negative+w+h+steps+seed)`，命中则复用本地文件/ dataURL（避免重复 84s）。
- 增加并发锁：同一时间最多 1 个 Sana 任务（本机 CPU 只有 8 线程）。
- 超时/失败分级 warning（timeout/model_missing/oom/invalid_output）。

#### P1-3 独立图片接口（不阻塞 generate）
- `POST /api/ai/images/plan`：输入 doc+prompt，输出 ImagePlan（仅 LLM JSON）。
- `POST /api/ai/images/generate`：输入 nodeId+prompt/plan，输出 `{nodeId, src, engine, elapsedMs}`。
- `POST /api/ai/generate` 保持兼容：默认行为不变；仅当 `IMAGE_GEN_ENABLED=1` 或请求显式 `generateImages=true` 时补图。

#### P1-4 前端最小改造
- 右侧属性面板 image 节点增加：
  - “AI 生成图片（SVG）”按钮（快）
  - “AI 生成图片（Sana，本机慢）”按钮（显示预计 1~3 分钟）
  - 失败提示展示 `imageWarnings`
- 生成中状态与可取消（前端 abort；后端任务可后续 P2 异步化）。

**P1 验收：** 对 sample doc 的 hero image 节点可稳定生成 1 张 JPEG（base64 可解码，`normalizeDesignDoc` 不丢 src）；Sana 不可用时 SVG/渐变回退成功。

---

### P2（2~3 天，体验与工程化）

**目标：让“生成图片”从 demo 变成可用功能。**

#### P2-1 异步任务化（推荐）
- 将 Sana 生成改为任务：`POST /api/ai/images/tasks` -> `GET /api/ai/images/tasks/:id`。
- 进程内先用内存 Map（单机够用）；后续可换 Redis/BullMQ。
- 前端轮询任务状态，完成后回填节点 `src`。

#### P2-2 整图导出产品化（复用 A）
- 完善 `POST /api/ai/render`（DesignDoc -> exportHtml -> Playwright PNG）。
- 前端“导出 PNG(1x/2x)”按钮；导出前等待图片加载完成。
- Chrome 冷启动预热（ai-service 启动时懒加载或首次 warmup），避免首张 16s。

#### P2-3 质量 loop（LLM + 规则）
- 图片 plan loop（opencode-go free）：生成 plan -> 校验 JSON/schema/nodeId -> 不合格反馈重试（最多 2 轮）。
- SVG loop：生成 SVG -> XML 白名单校验/尺寸校验/长度校验 -> 不合格重试。
- 位图后验（可选）：本地规则检查（非空、尺寸、文件头）；视觉语义检查可后续接多模态模型（不在本机 free 模型强依赖范围）。

---

## 6. 具体文件改造清单

| 文件 | 改造 |
|---|---|
| `apps/api/src/ai/image-gen.service.ts` | 增加 plan 驱动、SVG 引擎、缓存、并发锁、nodeId 定向生成 |
| `apps/api/src/ai/ai.service.ts` | 接入 ImagePlan；`generate()` 支持 `generateImages` 参数；返回 `imagePlan/imageAssets` |
| `apps/api/src/ai/image-plan.ts`（新增） | LLM 规划 JSON 的 prompt、解析、校验 |
| `apps/api/src/ai/prompt.ts` | 增加 IMAGE_PLAN_PROMPT / SVG_PROMPT（只输出 JSON/SVG JSON） |
| `apps/api/src/ai/ai.controller.ts` | 新增 images/plan、images/generate（及 P2 tasks）路由 |
| `apps/api/src/ai/dto.ts` | 新增图片相关 DTO |
| `packages/shared/src/normalize.ts` | 保持不变；必要时仅放宽 src 安全策略（仍需长度上限） |
| `apps/ai-service/scripts/sana_generate.py` | 已有；可补 `--device cpu --dtype float32` 参数显式化 |
| `apps/ai-service/scripts/sana_benchmark.py` | 已有；纳入验收脚本 |
| `apps/web/src/...`（属性面板/编辑器 store） | 增加“生成图片”按钮与状态展示 |
| `.env.example` | 补齐 IMAGE_* / IMAGE_PLAN_* 配置 |
| `docs/` | 本方案 + 实测记录 |

---

## 7. 推荐默认参数（本机）

```env
# LLM（已有限制为 opencode-go free）
AI_PROVIDER=opencode-go
AI_MODEL=iceman-contributor-free

# 图片生成（本机安全默认）
IMAGE_GEN_ENABLED=0          # 默认关闭；需要时手动开
IMAGE_GEN_PROVIDER=auto      # auto 优先 svg，按需 sana
IMAGE_PLAN_ENABLED=1
IMAGE_GEN_SVG_ENABLED=1
IMAGE_GEN_MAX_IMAGES=1
IMAGE_GEN_TIMEOUT_MS=180000
IMAGE_GEN_STEPS=12
IMAGE_GEN_WIDTH=512
IMAGE_GEN_HEIGHT=512
IMAGE_GEN_THREADS=8
IMAGE_GEN_MODEL=Efficient-Large-Model/Sana_600M_512px_diffusers
HF_ENDPOINT=https://hf-mirror.com
```

---

## 8. 验收标准

### 功能验收
- [ ] `IMAGE_GEN_ENABLED=0` 时，现有 `/api/ai/generate` 行为与现在一致。
- [ ] 开启 plan 后，LLM 返回合法 ImagePlan JSON；nodeId 不存在/字段非法会被拒绝并回退。
- [ ] SVG 引擎可为 image 节点生成可渲染 `src`（浏览器可见，导出 HTML 后可见）。
- [ ] Sana 引擎可为 1 个 hero image 节点生成 JPEG data URL（`/9j/` 头，长度 < 500000）。
- [ ] 任一图片生成失败不影响 DesignDoc 主返回，只附带 warning。

### 性能/稳定性（本机）
- [ ] SVG 生成：< 30s（取决于 LLM 响应）。
- [ ] Sana 512x512/12 steps：单张 90s~180s（冷启动除外）可接受。
- [ ] 整图 PNG 导出：热启动 < 5s；冷启动记录实际值（现测约 16s，需预热）。

### 测试
- [ ] `packages/shared`：normalize 保留合法 image src，拒绝超长 src。
- [ ] `apps/api`：image-plan 解析/校验单测；ImageGenService mock（成功/失败/超时/SVG）。
- [ ] `apps/ai-service`：render PNG 尺寸/非纯色测试（已有基础）；sana 脚本 smoke test（有模型时）。

---

## 9. 风险与回退

| 风险 | 影响 | 回退 |
|---|---|---|
| opencode-go free 模型输出不稳定 | plan/SVG JSON 解析失败 | `extractJsonLoose + normalize + 固定模板` 回退；最多 2 轮重试 |
| HF 不可达/模型未下载 | Sana 不可用 | 只用 SVG/渐变占位；不阻塞主链路 |
| CPU 出图慢（>3 分钟） | 请求体验差 | 默认只出 1 张；P2 异步化；或仅 SVG |
| data URL 过大 | 超过 normalize 500000 限制 | JPEG q80、512px、SVG 精简；后续改文件存储+URL |
| SVG 含不安全内容 | XSS 风险 | 标签/属性白名单清洗，禁止 script/on*/外链 |
| Intel Mac 无 GPU | 位图性能上限低 | 接受 CPU 方案；不引入 CUDA 依赖 |

---

## 10. 一句话实施建议

**先做 P0（LLM 出 ImagePlan + SVG）把“生成图片”变成稳定可用的 JSON/SVG 闭环，再把现成 Sana CPU 位图作为可选增强挂到同一套 plan 上；全程遵循“失败回退渐变占位、不阻塞 DesignDoc 生成”。** 
