#!/usr/bin/env bash
# Figma AI 在线设计 · 一键部署
# 用法: bash scripts/deploy.sh [--rebuild] [--clean-db]
set -euo pipefail
cd "$(dirname "$0")/.."

REBUILD=0
for arg in "$@"; do
  case "$arg" in
    --rebuild) REBUILD=1 ;;
  esac
done

if [ ! -f .env ]; then
  echo "[deploy] 未发现 .env，已从 .env.example 生成（可编辑后再运行，也可直接继续）"
  cp .env.example .env
fi

# AI 密钥：优先环境变量；否则尝试本机 opencode CLI 登录文件（容器已只读挂载）
if ! grep -q '^OPENCODE_API_KEY=.\+' .env 2>/dev/null; then
  AUTH_FILE="${HOME}/.local/share/opencode/auth.json"
  if [ -f "$AUTH_FILE" ]; then
    echo "[deploy] 未在 .env 配置 OPENCODE_API_KEY；检测到本机 opencode 登录文件，容器内将自动使用它（零配置）。"
  else
    echo "[deploy] 提示：未检测到 OPENCODE_API_KEY 与 opencode 登录文件。应用可正常启动，但 AI 生成前需在网页右上角“AI 模型”面板填入密钥。"
  fi
fi

# opencode v2 CLI 的活凭据（OpenCode Go 订阅 oc_sk_… / 控制台 OAuth access）存于 opencode.db，
# 通过官方 `opencode auth export` 导出为 JSON 给容器零配置自动接入：
CRED_FILE=".run/figma-ai-credentials.json"
mkdir -p .run
umask 077
for CLI in opencode opencode2; do
  if command -v "$CLI" >/dev/null 2>&1; then
    "$CLI" auth export > "$CRED_FILE" 2>/dev/null || true
    break
  fi
done
[ -s "$CRED_FILE" ] || : > "$CRED_FILE"
umask 022
if [ -s "$CRED_FILE" ]; then
  echo "[deploy] 已导出 opencode CLI 凭据（含 OpenCode Go 订阅），容器内将零配置自动使用。"
else
  echo "[deploy] 未发现 opencode CLI 可导出凭据，AI 生成将依赖 .env 中配置的密钥或网页“AI 模型”面板。"
fi

if [ "$REBUILD" = "1" ]; then
  docker compose build --pull=false
fi

echo "[deploy] 启动服务（postgres / api / web）..."
docker compose up -d --build

echo "[deploy] 等待 API 健康..."
for i in $(seq 1 60); do
  if curl -fsS http://localhost:3000/api/health >/dev/null 2>&1; then
    echo ""
    echo "----------------------------------------"
    echo "  ✓ Figma AI 已启动:  http://localhost:3000"
    echo "  ▸ 首次进入即有示例项目，试试右下角 AI 面板"
    echo "----------------------------------------"
    exit 0
  fi
  printf "." && sleep 2
done

echo ""
echo "[deploy] 等待超时，查看日志: docker compose logs -f api"
exit 1
