# 多阶段构建：在仓库根目录为 build context
#   docker build -f apps/api/Dockerfile .
FROM node:22-alpine AS build
WORKDIR /repo
# 启用 pnpm（packageManager 字段由 corepack 激活）；Prisma 引擎需要 openssl
RUN corepack enable && apk add --no-cache openssl
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY packages/shared/src ./packages/shared/src
COPY apps/api/package.json apps/api/tsconfig.json ./apps/api/
COPY apps/api/docker-entrypoint.sh ./apps/api/
COPY apps/api/prisma ./apps/api/prisma
COPY apps/api/src ./apps/api/src
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @runui-ai/api... build

# 仅复制生产运行时需要的 node_modules（pnpm deploy 剪裁出独立目录）
RUN pnpm --filter @runui-ai/api --prod deploy --legacy /deployed

FROM node:22-alpine
RUN apk add --no-cache dumb-init wget openssl
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /deployed/node_modules ./node_modules
COPY --from=build /deployed/dist ./dist
COPY --from=build /repo/apps/api/package.json ./package.json
# schema + migrations 供容器启动时 `prisma migrate deploy`
COPY --from=build /repo/apps/api/prisma ./prisma
# 在最终镜像内生成 Prisma Client（pnpm deploy 不会带上构建期生成产物）
RUN ./node_modules/.bin/prisma generate
COPY --from=build /repo/apps/api/docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x ./docker-entrypoint.sh
EXPOSE 3001
ENTRYPOINT ["dumb-init", "--"]
CMD ["./docker-entrypoint.sh"]
