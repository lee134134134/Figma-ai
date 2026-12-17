# 设计图 PNG 渲染 + Sana 0.6B 出图 技术方案 TODO

> 生成日期：2026-12-16
> 基准：当前工作区快照（`apps/api` NestJS + Prisma、`apps/ai-service` FastAPI、`apps/web` React、`packages/shared` DesignDoc/导出器）
> 目标：把 DesignDoc 变成**完整设计图 PNG**（不是图标占位），并用 CPU 可跑的开源模型补全页面中的图片素材。

## 0. 结论与范围

- 双管线，互相解耦：
  - **A. 渲染管线（必做）**：`DesignDoc -> exportHtml() -> Playwright/Chromium 截图 -> PNG`。纯 CPU、秒级、零模型下载。
  - **B. 图片素材管线（可选增强）**：`image 节点无 src -> Sana 0.6B（CPU）生成 -> 写回 src`。慢，只给大图用，失败必须静默回退渐变占位。
- 本机硬件基线：Intel i5-1038NG7（4C/8T）、32 GB RAM、AVX-512（含 VNNI）、无 CUDA/MPS；Chrome 已安装；HuggingFace 当前网络不可达（需镜像或代理）。
- 不做：换显卡、上云、改数据库结构、改 `/api/ai/generate` 的既有响应契约（只做增量字段）。
- 验收原则：**B 永远不能阻塞 A**。Sana 超时/装不上/显存不足时，设计稿照常生成，image 节点保留 `imageBackground()` 渐变占位。

## 1. 现状基线（代码事实，改造前必须确认）

- [x] `packages/shared/src/export-html.ts` 已有 `exportHtml(doc: DesignDoc): string`，image 节点无 `src` 时用 `imageBackground(n)` 渐变。
- [x] `apps/ai-service/app/services/visual.py` 已有 `screenshot_html(html, width, height)`：Playwright 可用时真实截图，否则返回灰色占位 PNG（`engine: "placeholder"`）。
- [x] `apps/ai-service/requirements.txt` 已含 `playwright==1.49.1`、`Pillow`。
- [x] `apps/ai-service/app/routers/verify.py` 已暴露 `POST /verify/screenshot`、`POST /verify/diff`。
- [x] `apps/api` 已有 `POST /api/ai/verify` 代理 ai-service 的模式可复用。
- [x] `apps/web/src/editor/canvas/NodeView.tsx` image 节点支持 `src`（img）与渐变占位；`RightPanel` 支持填 URL / 上传文件（data URL）。
- [x] `packages/shared/src/normalize.ts`：image `src` 长度上限 500000 字符。
- [x] Ollama 仅装了 `qwen2.5:7b` / `qwen2.5:3b`（纯文本模型，不能出图）。
- [x] `~/ComfyUI-openreel` 存在，含 SD1.5 写实模型（备选方案，不作为主路径）。

## 2. 方案 A：HTML → PNG 渲染

### 2.1 技术决策

- 复用 `exportHtml()`，不新写渲染器；PNG 由 Chromium 截图产生，保证"所见即所得"。
- 截图执行位置：**ai-service**（已有 Playwright 依赖与 `screenshot_html`），由 api 代理，避免在 Node 端再加浏览器依赖。
- 新增 `POST /render/design`（ai-service）：
  - 入参：`{ doc: DesignDoc, scale?: number=1, format?: 'png'|'jpeg' }`
  - 出参：`{ ok, engine, width, height, image_base64, format }`
  - 内部：`exportHtml(doc)` → `page.set_content(html, wait_until='networkidle')` → `page.screenshot(full_page=True, clip={0,0,doc.width,doc.height})` → base64。
- 浏览器选择：优先 `p.chromium.launch(channel='chrome')`（用系统已装 Chrome，免下载 Playwright 浏览器）；失败再尝试自带 chromium；仍失败返回占位并带 `warning`。
- 高清导出：`device_scale_factor = scale`（1x/2x），尺寸 = `doc.width * scale` × `doc.height * scale`。
- 远程图片：截图前等待 `networkidle` + 超时（默认 8s）；远程图失败不影响整体截图。
- 新增 `POST /api/ai/render`（NestJS）代理到 ai-service；`apps/web` 右侧面板加「导出 PNG」按钮，base64 → 浏览器下载。
- MVP 不做服务端文件存储：直接返回 base64。后续需要分享链接时再落盘 + 静态目录。

### 2.2 TODO

- [x] `packages/shared`：确认 `exportHtml` 输出的根节点尺寸与 `doc.width/height` 一致（现有 `boundsOfDoc`），需要时补 `html,body{margin:0}` 兜底。→ 现有代码已满足（`* { margin:0 }` 已存在），未改动。
- [x] `apps/ai-service`：`visual.py` 增加 `render_design(doc, scale, format)`；截图用 `clip` 限定文档区域，避免 `full_page` 把阴影/溢出算进尺寸。
- [x] `apps/ai-service`：`routers/render.py` 暴露 `POST /render/design`，Pydantic 校验 `DesignDoc` 基本字段（name/width/height/nodes）。→ 偏差：DesignDoc 校验在 `apps/api`（TS，`doc 必须包含 name/width/height/nodes`）；`render.py` 校验 html/width/height/scale/format。原因：`exportHtml` 唯一实现在 `packages/shared`（TS），Python 侧不做 DesignDoc→HTML。
- [x] `apps/ai-service`：Chromium 启动参数 `--headless=new --no-sandbox --disable-dev-shm-usage`（Docker 内必需）。
- [x] `apps/api`：`AiController` 增加 `POST /api/ai/render` → `proxyAiService('/render/design')`。
- [x] `apps/web`：`RightPanel` 加「导出 PNG」按钮（1x/2x 选项），调用 `/api/ai/render` 并触发下载。
- [x] 测试：用 `packages/shared` 的 sample doc 渲染，断言 PNG 可被 Pillow 打开、尺寸 = `doc.width × doc.height × scale`、非纯色占位（抽样像素方差 > 阈值）。→ `apps/ai-service/tests/test_render.py`（fixture 与 exportHtml 输出同构；另用真实 sample doc 手工验证 1600×900 @1x/2x、std≈66）。
- [x] 测试：远程图片超时时仍返回完整截图（不抛 500）。→ `test_remote_image_timeout_still_returns_full_screenshot`。

## 3. 方案 B：Sana 0.6B（CPU）图片素材

### 3.1 技术决策

- 运行位置：**独立脚本/独立可选服务**，不塞进 FastAPI 请求线程（CPU 推理几十秒到几分钟，会阻塞）。
  - 形态：`apps/ai-service/scripts/sana_generate.py`（CLI）+ `apps/api` 侧的后台任务调用（可选）。
- 环境：Python 3.11 + `torch`（CPU wheel）、`diffusers`、`transformers`、`accelerate`、`safetensors`、`sentencepiece`、`Pillow`。
  - 实测约束：macOS x86_64 的 torch 最高 2.2.2（2.3 起无 Intel Mac 轮子）→ diffusers/transformers 需锁旧版（`requirements-images.txt`），numpy 必须 <2；`sentencepiece` 需 `--only-binary` 装 0.2.2（否则源码编译失败，本机无 cmake）。
- 模型：Sana 0.6B 512px diffusers checkpoint（`Efficient-Large-Model/Sana_600M_512px_diffusers`）。**下载前必须联网核实最终 repo id 与 diffusers 版本要求**（本机当前 HuggingFace 不可达）。
- 网络：`HF_ENDPOINT=https://hf-mirror.com` 或走 ClashX 代理；下载失败即判定方案 B 不可用（不阻塞 A）。
- CPU 参数：
  - `torch_dtype=float32`（Intel Mac 无 MPS/CUDA，fp16 在 CPU 无收益）
  - `torch.set_num_threads(8)`（4C/8T）
  - 默认 512×512、步数 8–20、guidance 4.5、固定 seed 便于复现
- 集成策略（`apps/api/src/ai/ai.service.ts` 的 `generate()` 收敛成功后）：
  1. 收集 `type === 'image'` 且无 `src` 且面积 ≥ 阈值的节点（例如 ≥ 120×120），最多 N 张（默认 1，仅 Hero）。
  2. 用 `doc.name + node.name + 用户 prompt` 构造提示词，负面词固定（文字、水印、logo、UI）。
  3. 调 Sana 生成 → 编码 **JPEG/WebP q80**（注意 `normalize.ts` 的 src 上限 500000 字符；512 JPEG base64 约 6–12 万字符，安全）。
  4. 写回 `node.src = 'data:image/jpeg;base64,...'`。
  5. 任一步失败/超时（默认 180s）→ 保留渐变占位，记 warning，不影响返回。
- 开关与配置（`.env`）：`IMAGE_GEN_ENABLED=0`（默认关）、`IMAGE_GEN_PROVIDER=sana`、`IMAGE_GEN_MODEL=...`、`IMAGE_GEN_MAX_IMAGES=1`、`IMAGE_GEN_TIMEOUT_MS=180000`。
- 许可证：Sana 代码 Apache-2.0；**权重以其模型卡许可为准**（NVIDIA 模型许可），商用前需复核。

### 3.2 TODO

- [x] 确认下载通路：`HF_ENDPOINT` 镜像或代理可用（`curl -I https://hf-mirror.com`）。→ hf-mirror.com 返回 200 可用；huggingface.co 直连当前不稳定（时通时断）。
- [x] 建独立 venv（不要污染 ServBay 系统 Python）：`python3 -m venv apps/ai-service/.venv-sana`。
- [x] 安装 CPU 依赖并锁定版本（写入 `apps/ai-service/requirements-images.txt`）。→ numpy 1.26.4 / torch 2.2.2 / diffusers 0.32.2 / transformers 4.49.0 / sentencepiece 0.2.2（二进制 wheel）。
- [x] 下载并核实 checkpoint（repo id、文件体积、text encoder / VAE 是否随仓库）。→ `Efficient-Large-Model/Sana_600M_512px_diffusers`，权重约 13GB（text encoder 为 gemma2，transformer/VAE/tokenizer 齐全），经 hf-mirror 下载完成。
- [x] 编写 `sana_generate.py`：`--prompt --negative --width 512 --height 512 --steps 12 --seed 42 --out x.jpg`。
- [x] 基准测试并记录：512² / 768² / 1024² × 8/12/20 步的单张耗时、峰值内存（`/usr/bin/time -l`）。
  - 实测（`scripts/sana_benchmark.py`，一次加载多配置，峰值 RSS 约 12.4GB，模型加载热缓存 172s / 冷启动 487s）：
    | 分辨率 | 步数 | 单张耗时 |
    | --- | --- | --- |
    | 512² | 8 | 77.2s |
    | 512² | 12 | 84.2s |
    | 512² | 20 | 122.0s |
    | 768² | 12 | 112.7s |
    | 1024² | 12 | 97.3s |
- [x] 根据实测确定默认分辨率与步数（写入文档与 env）。→ 默认 **512×512 / 12 步**（`sana_generate.py` 与 `IMAGE_GEN_*` 缺省值）；集成侧节点尺寸对齐 32 并限制 256–512。
- [x] `apps/api`：新增 `image-gen.service.ts`（spawn 脚本或 HTTP 调本地服务），带超时与 kill。
- [x] `generate()` 集成：仅对大 image 节点补图，写回 data URL，附带 `imageWarnings` 字段（不破坏现有响应）。
- [ ] 前端：image 节点属性面板显示"AI 生成图"来源标记（可选）。→ 未做：DesignDoc 无来源字段且 `normalize` 会剥离未知字段，无法可靠区分"AI 生成"与"用户上传"的 data URL；需要改数据结构，超出本次范围。
- [x] 测试：`IMAGE_GEN_ENABLED=0` 时行为与现在完全一致；Sana 失败时设计稿仍成功返回。→ `apps/api/test/image-gen.test.js`（含超时 kill 用例）。
- [x] 测试：生成图写入后 `normalizeDesignDoc` 不丢 `src`（长度上限内）。

## 4. 验收标准

- A：给定 sample doc，`POST /api/ai/render` 返回的 PNG 尺寸精确等于 `doc.width × doc.height × scale`，非占位纯色，耗时 < 5s。
  - 实测：1600×900 sample doc 尺寸精确（1x/2x、PNG/JPEG），像素标准差 ≈66；`/render/design` 热请求 3.8–4.9s，**首个请求（Chrome 冷启动）约 16s**，如需稳定达标需预热浏览器。
- A：2x 导出清晰可读，文字不模糊、阴影不被裁切。
  - 实测：2x 输出 3200×1800，device_scale_factor=2 渲染。
- B：`IMAGE_GEN_ENABLED=1` 时，至少一个 Hero image 节点拿到真实生成图（base64 可解码为 JPEG）。
  - 实测：真实 Sana 0.6B 生成 Hero 配图并写回 data URL（17139 字符，`/9j/` JPEG 头），`normalizeDesignDoc` 后 src 保留，整次约 327s（含模型加载）。
- B：Sana 不可用/超时，设计生成成功率不受影响（对比开关前后）。
  - 实测：单元测试覆盖开关关闭、生成失败（退出码 3）、超时 kill：均只记 `imageWarnings`，不抛错。
- 全链路：自然语言 prompt → DesignDoc → PNG 设计图（含至少 1 张真实图片素材）。
  - 实测：真实 Sana 图 → DesignDoc → exportHtml → PNG 1600×900（engine=playwright，非占位，std≈71）；LLM 生成段复用既有 `/api/ai/generate` 链路。

## 5. 风险与回退

| 风险 | 影响 | 回退 |
| --- | --- | --- |
| HuggingFace 不可达 | 无法下载 Sana | 镜像/代理；仍失败则只交付方案 A |
| CPU 推理过慢（>5 分钟/张） | 体验差 | 只给 Hero 出图、降步数/分辨率；或改用已装的 ComfyUI SD1.5 |
| Playwright 浏览器缺失 | 截图退化为占位 | 使用系统 Chrome（`channel='chrome'`）；CI 里 `playwright install chromium` |
| Sana diffusers 版本不兼容 | 跑不起来 | 锁定 diffusers 版本；以模型卡示例为准 |
| base64 撑大 DesignDoc | 请求体过大 | 限制张数；JPEG q80；必要时改为文件存储 + URL |
| Intel Mac 无 GPU 加速 | 出图慢 | 接受；A 管线不受影响 |

## 6. 执行顺序

1. 先做 A（当天可完成，收益最大）：render 端点 → api 代理 → 前端按钮 → 测试。
2. 再做 B 的可行性验证：网络 → 依赖 → 单张 512 基准。
3. 基准可接受（单张 ≤ 3 分钟）再接入 `generate()`；否则停在 CLI 脚本，文档记录结论。
