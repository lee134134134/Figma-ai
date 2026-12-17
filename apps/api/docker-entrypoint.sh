#!/bin/sh
# 容器启动入口：先把 Prisma migration 应用到数据库，再启动 API。
# 生产禁止再使用 TypeORM synchronize 语义；结构变更一律走 prisma/migrations。
set -e

if [ -n "$DATABASE_URL" ]; then
  echo "[entrypoint] prisma migrate deploy"
  ./node_modules/.bin/prisma migrate deploy
else
  echo "[entrypoint] DATABASE_URL 未设置，跳过 migration"
fi

exec node dist/main.js
