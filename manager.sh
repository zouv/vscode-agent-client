#!/usr/bin/env bash
# =============================================================================
# manager.sh — 统一管理脚本（Node / npm 版）
#
# 用法：sh manager.sh <command>
#       sh manager.sh help        # 列出全部命令
#
# 说明：本脚本只做「命令转发 + Web 服务启停编排」，构建与测试的**单一源**仍是
# package.json 的 scripts 与 scripts/*.mjs。改流程改那边，别在这里另写一套。
# =============================================================================
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${ROOT}"

RUNTIME_DIR="${ROOT}/.runtime"
ENV_FILE="${ROOT}/.env"
PID_FILE="${RUNTIME_DIR}/web.pid"
PORT_FILE="${RUNTIME_DIR}/web.port"
LOG_FILE="${RUNTIME_DIR}/web.log"

info() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m[ ok  ]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[warn ]\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m[FAIL]\033[0m %s\n' "$*" >&2; exit 1; }

get_env() {
  local key="$1" def="${2:-}"
  local line=""
  if [ -f "${ENV_FILE}" ]; then
    line="$(grep -E "^${key}=" "${ENV_FILE}" 2>/dev/null | head -n1 || true)"
  fi
  if [ -n "${line}" ]; then
    local val="${line#*=}"
    val="${val#\"}" ; val="${val%\"}"
    val="${val#\'}" ; val="${val%\'}"
    val="$(printf '%s' "${val}" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
    printf '%s' "${val:-${def}}"
  else
    printf '%s' "${def}"
  fi
}

WEB_HOST="$(get_env VAC_WEB_HOST 127.0.0.1)"
WEB_PORT="$(get_env VAC_WEB_PORT 18619)"
DISPLAY_HOST="${WEB_HOST}"
[ "${DISPLAY_HOST}" = "0.0.0.0" ] && DISPLAY_HOST="127.0.0.1"
WEB_URL="http://${DISPLAY_HOST}:${WEB_PORT}"

ensure_deps() {
  [ -d node_modules ] || { info "node_modules 不存在，先跑 npm install"; npm install || fail "npm install 失败"; }
}

ensure_web_ready() {
  ensure_deps
  if [ -f web/package.json ] && [ ! -d web/node_modules ]; then
    info "web/node_modules 不存在，先跑 npm install --prefix web"
    npm install --prefix web || fail "web npm install 失败"
  fi
  if [ ! -f "${ENV_FILE}" ] && [ -f "${ROOT}/.env.example" ]; then
    cp "${ROOT}/.env.example" "${ENV_FILE}"
    warn "已从 .env.example 生成 .env（默认端口 18619）"
  fi
  if [ ! -f dist/web/server.js ] || [ ! -f dist/web/public/index.html ]; then
    info "Web 产物缺失，先跑 npm run web:build"
    npm run web:build || fail "npm run web:build 失败"
  fi
}

_web_running() {
  [ -f "${PID_FILE}" ] && kill -0 "$(cat "${PID_FILE}")" 2>/dev/null
}

_kill_pid() {
  local pid="$1"
  [ -n "${pid}" ] || return 0
  if kill -0 "${pid}" 2>/dev/null; then
    kill "${pid}" 2>/dev/null || true
    sleep 0.3
    kill -9 "${pid}" 2>/dev/null || true
  fi
  if command -v taskkill >/dev/null 2>&1; then
    taskkill //F //PID "${pid}" >/dev/null 2>&1 || true
  fi
}

cmd_help() {
  cat <<'EOF'
统一管理脚本 · 命令一览

  开发
    dev            编译后启动 Extension Development Host（= npm run dev:host）
    watch          增量构建（= npm run watch）

  移动端 Web 服务
    web-build      构建独立移动端 Web 服务端与前端（= npm run web:build）
    start          后台启动移动端 Web 服务（读取 .env，默认端口 18619）
    stop           停止移动端 Web 服务（PID + 端口兜底）
    restart        重启移动端 Web 服务
    status         查看移动端 Web 服务运行状态
    logs           跟踪移动端 Web 服务日志末尾（默认 80 行）

  构建
    build          开发构建（= npm run compile）
    package        生产构建（= npm run package）

  校验
    lint           ESLint，零警告闸门（= npm run lint）
    typecheck      tsc --noEmit（= npm run typecheck）
    test-unit      vitest 纯逻辑测试，秒级（= npm run test:unit）
    test           编译 + lint + 真实 Extension Host 测试（= npm test）
    verify         一次跑齐 lint + typecheck + test-unit + test
    docs           文档体系机械体检（= sh check-docs.sh）

  其它
    vsix           打包成 .vsix（npx vsce package）
    clean          删除构建产物 dist/ 与 out/（不动 node_modules）
    help           显示本帮助
EOF
}

cmd_dev() { ensure_deps; info "启动开发宿主"; npm run dev:host; }
cmd_watch() { ensure_deps; npm run watch; }
cmd_web_build() { ensure_deps; [ -d web/node_modules ] || npm install --prefix web; npm run web:build; }
cmd_build() { ensure_deps; npm run compile; }
cmd_package() { ensure_deps; npm run package; }
cmd_lint() { ensure_deps; npm run lint; }
cmd_typecheck() { ensure_deps; npm run typecheck; }
cmd_test_unit() { ensure_deps; npm run test:unit; }
cmd_test() { ensure_deps; npm test; }

cmd_start() {
  mkdir -p "${RUNTIME_DIR}"
  ensure_web_ready
  if _web_running; then
    warn "Web 服务已在运行（PID=$(cat "${PID_FILE}")）  ${WEB_URL}"
    return 0
  fi
  info "后台启动移动端 Web 服务（${WEB_URL}）"
  nohup node dist/web/server.js > "${LOG_FILE}" 2>&1 &
  echo $! > "${PID_FILE}"
  echo "${WEB_PORT}" > "${PORT_FILE}"
  local i
  for i in $(seq 1 30); do
    sleep 0.2
    if curl -fsS -o /dev/null --max-time 1 "${WEB_URL}/api/health" 2>/dev/null; then
      ok "已启动 PID=$(cat "${PID_FILE}")  ${WEB_URL}  日志：${LOG_FILE}"
      grep -E 'Local:|Mobile:|Token:' "${LOG_FILE}" 2>/dev/null | tail -n 5 || true
      return 0
    fi
  done
  warn "启动超时，日志末尾："
  [ -s "${LOG_FILE}" ] && tail -n 20 "${LOG_FILE}" | sed 's/^/    /'
  rm -f "${PID_FILE}" "${PORT_FILE}"
  fail "移动端 Web 服务启动失败"
}

cmd_stop() {
  if ! _web_running; then
    warn "未在运行（按 PID 文件）；尝试按端口 ${WEB_PORT} 兜底"
  else
    local pid
    pid="$(cat "${PID_FILE}")"
    info "停止 PID=${pid}"
    _kill_pid "${pid}"
  fi
  rm -f "${PID_FILE}" "${PORT_FILE}"
  if command -v taskkill >/dev/null 2>&1 && command -v netstat >/dev/null 2>&1; then
    local pids p
    pids="$(netstat -ano 2>/dev/null | grep -E ":${WEB_PORT}[[:space:]].*LISTENING" \
            | awk '{print $NF}' | sort -u || true)"
    for p in ${pids}; do
      case "${p}" in ''|*[!0-9]*|0) continue ;; esac
      taskkill //F //PID "${p}" >/dev/null 2>&1 || true
    done
  elif command -v lsof >/dev/null 2>&1; then
    local pids p
    pids="$(lsof -ti tcp:"${WEB_PORT}" 2>/dev/null || true)"
    for p in ${pids}; do kill -9 "${p}" 2>/dev/null || true; done
  fi
  ok "已停止"
}

cmd_restart() { cmd_stop || true; cmd_start; }

cmd_status() {
  if _web_running; then
    ok "运行中 PID=$(cat "${PID_FILE}")  ${WEB_URL}"
  elif curl -fsS -o /dev/null --max-time 1 "${WEB_URL}/api/health" 2>/dev/null; then
    ok "运行中（端口 ${WEB_PORT}，非本脚本后台启动 / 或前台运行）"
  else
    warn "未运行（端口 ${WEB_PORT}）"
  fi
}

cmd_logs() {
  [ -f "${LOG_FILE}" ] || { warn "暂无日志：${LOG_FILE}"; return 0; }
  tail -n "${1:-80}" -f "${LOG_FILE}"
}

cmd_verify() {
  ensure_deps
  info "1/4 lint";      npm run lint       || fail "lint 未通过"
  info "2/4 typecheck"; npm run typecheck  || fail "类型检查未通过"
  info "3/4 test:unit"; npm run test:unit  || fail "纯逻辑测试未通过"
  info "4/4 test";      npm test           || fail "宿主测试未通过"
  info "全部通过 ✅"
}

cmd_docs() { sh check-docs.sh; }

cmd_vsix() {
  ensure_deps
  info "打包 .vsix"
  npx vsce package || fail "vsce package 失败"
}

cmd_clean() {
  if _web_running; then cmd_stop; fi
  info "清理 dist/、out/ 与 .runtime/"
  rm -rf dist out "${RUNTIME_DIR}"
}

case "${1:-help}" in
  dev)        cmd_dev ;;
  watch)      cmd_watch ;;
  web-build)  cmd_web_build ;;
  start)      cmd_start ;;
  stop)       cmd_stop ;;
  restart)    cmd_restart ;;
  status)     cmd_status ;;
  logs)       cmd_logs "${2:-80}" ;;
  build)      cmd_build ;;
  package)    cmd_package ;;
  lint)       cmd_lint ;;
  typecheck)  cmd_typecheck ;;
  test-unit)  cmd_test_unit ;;
  test)       cmd_test ;;
  verify)     cmd_verify ;;
  docs)       cmd_docs ;;
  vsix)       cmd_vsix ;;
  clean)      cmd_clean ;;
  help|-h|--help) cmd_help ;;
  *) printf '\033[1;31m[FAIL]\033[0m 未知命令：%s\n\n' "$1" >&2; cmd_help; exit 1 ;;
esac
