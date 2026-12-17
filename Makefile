.PHONY: help dev build up down logs deploy up-db prisma-generate prisma-migrate prisma-deploy

help:
	@echo "RunUI AI 在线设计 monorepo"
	@echo "  make dev             - 本地开发（API + Web，需先 make up-db 或已有的 postgres）"
	@echo "  make build           - turbo 构建全部"
	@echo "  make up              - Docker 一键部署（build + 启动，端口 3000）"
	@echo "  make down            - 停止容器"
	@echo "  make logs            - 跟踪日志"
	@echo "  make prisma-generate - 重新生成 @prisma/client"
	@echo "  make prisma-migrate  - prisma migrate dev（本地改结构）"
	@echo "  make prisma-deploy   - prisma migrate deploy（应用已有 migration）"

dev: up-db
	pnpm dev

build:
	pnpm build

up:
	pnpm docker:up

down:
	pnpm docker:down

logs:
	pnpm docker:logs

up-db:
	docker compose up -d postgres

prisma-generate:
	pnpm --filter @runui-ai/api prisma:generate

prisma-migrate:
	pnpm --filter @runui-ai/api prisma:migrate:dev

prisma-deploy:
	pnpm --filter @runui-ai/api prisma:migrate:deploy

deploy:
	pnpm deploy
