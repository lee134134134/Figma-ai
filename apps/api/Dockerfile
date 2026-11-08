# 多阶段构建：在仓库根目录为 build context
#   docker build -f apps/api/Dockerfile .
FROM node:22-alpine AS build
WORKDIR /repo
# 启用 pnpm（packageManager 字段由 corepack 激活）
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY packages/shared/src ./packages/shared/src
COPY apps/api/package.json apps/api/tsconfig.json ./apps/api/
COPY apps/api/src ./apps/api/src
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @figma-ai/api... build

# 仅复制生产运行时需要的 node_modules（pnpm deploy 剪裁出独立目录）
RUN pnpm --filter @figma-ai/api --prod deploy --legacy /deployed

FROM node:22-alpine
RUN apk add --no-cache dumb-init wget
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /deployed/node_modules ./node_modules
COPY --from=build /deployed/dist ./dist
COPY --from=build /repo/apps/api/package.json ./package.json
EXPOSE 3001
ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "dist/main.js"]
