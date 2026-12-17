# Desktop (Electron)

复用 `apps/web` 前端（技术栈不变），提供桌面壳。

## 开发
1. 启动 web: `pnpm --filter @runui-ai/web dev`
2. 启动 desktop: `pnpm --filter @runui-ai/desktop dev`

## 生产
1. 构建 web: `pnpm --filter @runui-ai/web build`
2. 以生产模式启动: `NODE_ENV=production pnpm --filter @runui-ai/desktop start`
