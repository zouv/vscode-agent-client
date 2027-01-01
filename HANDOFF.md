# 接力进度 / Handoff

> **这是什么**：AI 断点续作的「交接包」。只放**还在路上**的状态；计划归 `ROADMAP.md`，发布细节归 `CHANGELOG.md`。
> **冷启动 4 步**：读 `AGENTS.md` → 按 `ARCHITECTURE.md` §0.5 路由只读相关文件 → 读本文件「当前任务 / 下一步」→ 从下一步第一条动作开始。
> **维护约定**：每完成一个子步骤即时更新；本文件超过 150 行或 8,000 字视为堆积超标。

## 状态快照

- **最近更新**：2027-01-01
- **整体状态**：**无进行中任务**（v1.26.1 已发布；独立移动端 Web 服务已完成并记入 `CHANGELOG [未发布]`，待真机/手机端实测验收）。
- **当前分支（必填）**：`main`。
- **最后验证状态**（2027-01-01）：`npm run lint` ✅、`npm run typecheck` ✅、`npm run test:unit` ✅（59 文件 / 534 用例）、`npm run web:build` ✅（服务端零 `vscode` 依赖 + React 移动端构建）、18619 端口启动与鉴权冒烟 ✅；全量宿主测试与文档体检见收尾结果。

## 当前任务（In Progress）

- 无进行中开发任务；以下历史发布项待真机验收（完整清单见 `docs/03-acceptance-checklist.md`）：
  - **独立移动端 Web 服务（2027-01-01，`[未发布]`）**：`npm run web:build && npm run web:start` 后用手机/移动端浏览器验收：Token 登录、PC 新建 Claude/Codex 对话自动刷新列表、点开历史会话走 ACP `session/load` 回放、发消息/权限审批/表单/切模型与提供商/设置保存至 `~/.vac/config.json`。
  - **v1.26.1 / v1.26.0（2026-12-25～26）**：`/side` ephemeral fork（不落盘/不进历史、关闭只 close）、编辑区 Side 分屏放置、`F7` 开关 Files。
  - **2026-12-23～24 交付项**：草稿页切换 Agent 自动迁移+准备、Agents 设置页与 Codex 标题生成设置、原地 Rewind、`F` 键切 Following、固定版适配器自动更新（验收点 #275–#283）。

## 阻塞 / 待决策

- **上架前的截图**：README 与 Marketplace 列表都还没有截图（`ROADMAP.md` P2-5）。

## 下一步（Next Steps）

1. 运行 `npm run web:build && npm run web:start`，在手机浏览器（或桌面 DevTools 移动视口）实测 Claude Code 与 Codex 会话发现、`session/load` 回放、发送与审批。
2. `npm run dev:host` 验收 v1.26.1 `/side` ephemeral + 分屏放置及 `docs/03-acceptance-checklist.md` #275–#283。
3. 验收通过后继续 `ROADMAP.md`：P1-8 连接健壮性 → P1-9 SDK 更新类型 → P1-3 打包瘦身。

## 如何运行 / 测试（Quick Verify）

- 扩展运行：`npm run dev:host`（宿主内 `Ctrl+R` 重载）。
- 扩展构建：`npm run compile`；生产打包 `npm run package`；`npm run vsix`（产物落 `release/`）。
- 独立移动端 Web：`npm run web:build`；启动 `npm run web:start`（读取 `.env`，默认 `127.0.0.1:18619`；局域网手机访问可在 `.env` 将 `VAC_WEB_HOST` 设为 `0.0.0.0`）。
- 校验：`npm run test:unit`（vitest，秒级）· `npm test`（编译 + lint + 真实宿主；shell 带 `ELECTRON_RUN_AS_NODE=1` 时用 `env -u ELECTRON_RUN_AS_NODE npm test`；最低宿主 `VSCODE_TEST_VERSION=1.85.0`）。
- lint / 类型 / 文档：`npm run lint` · `npm run typecheck` · `sh check-docs.sh`。

## 关键决策记录（仍未过时）

- **独立移动端 Web 服务（2027-01-01）**：不做 PC↔Web 毫秒级双向实时同步，采用同仓库独立 Node 服务（`src/web/`）+ 独立 React 移动端前端（`web/`，不进 `.vsix`）；端口由 `.env` 的 `VAC_WEB_PORT=18619` 配置；PC 新会话靠 `DiskSessionWatcher` 监听磁盘 JSONL 推送列表更新，打开会话直连 ACP `session/load` 回放；配置复用 `~/.vac/config.json`。
- **继续走 ACP**：不用 Anthropic 专有 SDK；当前只接 Claude 与 Codex；agent 差异集中在 `agents/AgentProfile.ts`。
- **两个适配器都走 fork 的 `#main`**：`zouv/claude-agent-acp` 与 `zouv/codex-acp`，固定 commit 写在 `src/core/AdapterPins.ts`。
- **不声明 `_meta.terminal_output(_delta)`**：Codex 不声明也会发；Claude 会因此改走 `_meta` 终端输出、改变 Bash 渲染。
- **草稿快照以文件为准**：`<globalStorage>/draft-options.json` 是权威副本（插件侧）；Web 侧状态独立存在 `~/.vac/web-state.json`。

## 待解问题 / 给用户的提问（Open Questions）

- Dashboard 价格表（`PRICING_AS_OF = '2026-01'`）需按官方口径复核。
- 是否在首个发布版本保留 `vac.restoreSessionsOnOpen` 的默认 `ask` 行为。
- `doc-audit` skill 的扫描范围仍是「5 份根文档 + `docs/00-outline.md`」，未覆盖 `arch/*.md`。
