.PHONY: help dev build up down logs deploy seed-clean

help:
	@echo "Figma AI 在线设计 monorepo"
	@echo "  make dev      - 本地开发（API + Web，需先 make up-db 或已有的 postgres）"
	@echo "  make build    - turbo 构建全部"
	@echo "  make up       - Docker 一键部署（build + 启动，端口 3000）"
	@echo "  make down     - 停止容器"
	@echo "  make logs     - 跟踪日志"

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

deploy:
	pnpm deploy
