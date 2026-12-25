# 接力进度 / Handoff

> **这是什么**：AI 断点续作的「交接包」。只放**还在路上**的状态；计划归 `ROADMAP.md`，发布细节归 `CHANGELOG.md`。
> **冷启动 4 步**：读 `AGENTS.md` → 按 `ARCHITECTURE.md` §0.5 路由只读相关文件 → 读本文件「当前任务 / 下一步」→ 从下一步第一条动作开始。
> **维护约定**：每完成一个子步骤即时更新；本文件超过 150 行视为堆积超标。

## 状态快照

- **最近更新**：2026-12-25
- **整体状态**：**v1.26.0 已发布**（2026-12-25；扩展 ID `zouv.vscode-agent-client`，Release `v1.26.0`）。本版新增 `F7` 开关 Files、`/side` 菜单直开 Side Chat，修关闭 Side 的 `Webview is disposed`；docs 命名统一、VSIX 仅英文；待真机验收。
- **当前分支（必填）**：`main`。
- **最后验证状态**（2026-12-25）：`npm run lint` ✅、`npm run typecheck` ✅、`npm run test:unit` ✅（520 / 54 文件）、`npm test` ✅（真实宿主 **954 passing**）；`sh check-docs.sh` ✅、`node scripts/check-docs-en.mjs` ✅、`npm run vsix` ✅（VSIX 只含英文 README/CHANGELOG）。

## 当前任务（In Progress）

- **2026-12-25 F7 / `/side` / Side 关闭修复（已随 1.26.0 发布，待真机验收）**：F7 → `outline.toggleFiles`；`/side` 直发 `openSide`（`/side abc` 普通消息）；关闭先 detach；954 passing。

- **2026-12-24 草稿页切换 Agent 自动准备（实现与自动验证完成，待真机验收）**：`AgentConfig.migrateAgentSettings` 激活时静默改写旧适配器配置（不再弹窗），`getAgentConfigs` 读取时同步归一化；`ChatPanelHost.handleListDraftOptions` 发 `draftOptions`（带 `agentLabel`/`agentConnected`）并调用 `prepareDraftAgent`（`autoConnectOnOpen` 开启时自动跑固定适配器检查/安装 + `ensureConnected`，不聚焦会话/不建空会话）；`connection` 消息带 `agentName`，客户端按当前草稿过滤并更新状态卡标签/连接态；`AgentConnector` 在握手失败时把最后 stderr 并入错误。验收：旧 `~/.codex` 配置下切到 Codex 自动迁移+安装固定版并连接；状态卡显示 “Codex CLI”；失败时显示 stderr 原因。测试 938 passing。

- **2026-12-23 Agents 设置页与标题生成配置（实现与自动验证完成，待真机验收）**：Settings 新增顶层 `Agents` 页，内部顶部子页签为 `Common`（虚线样式通用配置：customModels/modelProviders/vac.agents/cache）与每个已配置 Agent（图标+名称页签，默认模型/推理强度/Adapter version，Codex 额外有标题设置）；`vac.sessionTitleModel` 改为下拉（选项来自 Agent default models，留空 = gpt-5.6-luna），与 `vac.sessionTitleSourceMaxChars` 经 `_meta["vac/sessionTitle"]` 下发；`zouv/codex-acp` 支持覆盖（`f05037e1` 已推送），`AdapterPins.ts` 更新 commit。验收点 #281–#283。

- **2026-12-23 原地 Rewind / 设置版本信息 / F 键 Following / 适配器同步与固定版自动更新（实现与自动验证完成，待真机验收）**：
  - 适配器：`zouv/claude-agent-acp` 合并上游 `v0.119.2`、`zouv/codex-acp` 合并上游 `v2.17.0`，已 push `origin/main`；保留 `_meta.extraModels` / `_claude/usage` / `agentMap` / `prepare`。Windows 上单测有既有平台路径失败（Linux 基线），关键自定义测试与 rewind/cursor 测试通过。
  - 插件 Rewind：`@agentclientprotocol/sdk` 固定 `2.15.0`（`/unstable` 入口，`tsconfig` paths + `scripts/compile-tests.mjs` 补 `unstable.js` 垫片）；`ConnectionManager` 迁到 `client()` app + `AcpConnectionHandle` 并声明 `session.cursors` / `session.rewind`；新增 `transcript/SessionCursors.ts`（`SessionCursorStore`）；`ChatPanelHost.onSessionUpdate` 处理 `cursor_update` / `session_rewound`，`rewindTo` 优先 `SessionManager.rewindSession`（原地截断、同 tab/sessionId、`rewindReady` 带 snapshot），无 cursor 回退旧 fork；`TranscriptStore.truncateFrom`；`UserEntry.messageId` 保存回放 messageId；`boot.ts` 收到带 snapshot 的 `rewindReady` 重建记录区。
  - 设置：`about.version` 从 Advanced 行移到左侧导航底部 `.settings-about`（`settings` 消息带 `about.version`）；`about.author` 仍在 Advanced 行。
  - 设置新增只读适配器版本行：Advanced 显示 `ACP SDK` 与每个 npx agent 的缓存/固定版本 + commit 短号 + spec（`ChatPanelHost.adapterVersionItems` / `BuildInfo.readPackageDependency`）。
  - 固定版自动更新：`AdapterPins.ts` 固定 version + commit；`refreshRuntimeIfStale` 比对缓存，缺失/旧版由 `ensurePinnedRuntime` 下载安装（临时目录 staging + 成功后 swap 保留旧缓存；失败自动退避重试）；连接卡片新增 `preparing` 相位显示下载/重试/耗时，`connecting` 超时改为中性提示；不做 GitHub 版本查询。自定义 spec 不套 pin；适配器同步后需更新 `AdapterPins.ts`。
  - Following：`tail.ts` 暴露 `toggle()`，`shortcuts.ts` 在消息面板聚焦且非输入控件时用 `F` 切换 Tail（无修饰，忽略 repeat）。
  - 测试：`SessionCursors.spec.ts`、`TranscriptStore.spec.ts`、`shortcuts.spec.ts`、`settingsPanel.spec.ts`、`chat-panel.test.ts` 新增用例；验收点见 `docs/03-acceptance-checklist.md` #275–#280。
  - 真机验收：旧缓存下直接连接 Claude / Codex 自动更新到固定版；各做一次中间消息 Rewind（原会话、不 fork、再发不带上文）；首条消息回退旧行为；F 切 Following；设置 Version / Advanced 适配器版本。

- **2026-12-17 Restore 后台加载仍不生效修复（已实现，待验证）**：用 `restoreQueue` 替代 `openSessions` 判断待恢复项，`saveOpenSessions` 合并队列保留未加载项；测试 `chat-panel.test.ts` 更新模拟快照重写。
- **2026-12-17 长会话快速滚轮卡顿优化（已实现，待验证）**：`scroll.ts` 去掉未聚焦滚轮的内层几何查询、面板滚轮按帧合并、`scroll` 重算改 rAF；`stickyUser.activePrefix` 改二分并调整读写阶段；rail/outline scroll 帧内去重；回归见 `chat-client.test.ts`。
- **2026-12-17 侧边栏默认布局 / 设置中英文切换 / Models 顺序（已实现，待验证）**：Dashboard/Agents `visibility: collapsed`、Chat `visible`；General 新增 Language（en 默认 / zh），共享词典 `src/ui/chat/uiLanguage.ts` + `client/i18n.ts`，设置面板/设置项/子编辑器即时切换并持久化 UI 偏好（当前覆盖设置面板）；Agent default models 移到 Model providers 上方并注明请求使用 Agent 工具自身配置的 Base URL。测试：`settingsPanel.spec.ts` 中文渲染、`chat-panel.test.ts` 语言持久化/顺序/说明。

> 更早的验收细节见 `docs/03-acceptance-checklist.md`；更早的会话记录查 git log。

## 阻塞 / 待决策

- **上架前的截图**：README 与 Marketplace 列表都还没有截图（`ROADMAP.md` P2-5）。

## 下一步（Next Steps）

0. `npm run dev:host` 验收 2026-12-23（`docs/03-acceptance-checklist.md` #275–#283）：旧缓存自动更新到固定适配器版本、Claude / Codex 各做一次原地 Rewind、首条消息兜底、`F` 切换 Following、Settings 的 Agent 分页与标题模型下拉/输入字符数设置。
1. `npm run dev:host` 验收 2026-12-15 四项：长会话切换滚动位置、流式会话滚轮上滚不被 `reassert` 拽回底部、`Alt+I` 焦点循环、Claude 子代理模型（草稿 / 已有会话 / 运行中切换）。
2. `npm run dev:host` 验收会话内切换提供商：Claude / Codex 各切一次；确认框取消不建会话；取消勾选后新会话不带上下文；新标签落在源会话右侧；源会话仍可继续。
3. `npm run dev:host` 验收目录抽屉收藏：历史行星标 → 实心 + 收藏分组出现；再点取消；收藏行右侧移除；关掉抽屉再开、`Reload Window` 后收藏仍在；切换工作区后收藏按工作区隔离。
4. `npm run dev:host` 验收 `/` 命令搜索与光标插入（有正文/选区、光标在中间、搜索过滤、Esc/回车）以及 MPE 关联下的文件链接打开；对应 `docs/03-acceptance-checklist.md` #267–#270。
5. `npm run dev:host` 验收「Reload 后编辑区 VAC Chat 面板保留」与「连接不再自动建空会话」：开编辑区面板 → `Reload Window` → 面板应回来；恢复卡片 / New Session 草稿页正常；agent 历史里不应再新增空的 `session/new` 会话。
6. `npm run dev:host` 验收今天的工具卡状态圆点悬停文案（Running / Completed…）；页签栏末尾 `+` 发首条消息后新页签留在末尾（分组打开时也一样）。若复现「跑到前面」，抓 `~/.vac/vac.log` 里 `[vac] draft adopt` 那一行。
7. `npm run dev:host` 验收 v1.21.2：右键文件路径链接出现 **Copy path**（带行号复制 `path:line[-endLine]`）；点击正文链接不再让卡片跳动；置顶悬浮卡里的链接 / 文件 chip 不再触发跳转；历史抽屉只有一个目录候选时筛选 chip 仍可见、可打开 **All folders**。
8. 按「当前任务」里 v1.21.1 / 会话页签分组 / 上下文圆环三条做真机验收；发现问题在 `CHANGELOG.md` 的 `[未发布]` 记修复并补测试。
9. 验收通过后继续 `ROADMAP.md`：P1-8 连接健壮性 → P1-9 SDK 更新类型 → P1-3 打包瘦身。

## 如何运行 / 测试（Quick Verify）

- 运行：`npm run dev:host`（宿主内 `Ctrl+R` 重载）。
- 构建：`npm run compile`；生产打包 `npm run package`；`npm run vsix`（产物落 `release/`）。
- 图标：`npm run icon`（改 `scripts/make-icon.mjs` 的 `MARKS` 后重跑；`resources/icon.*` 是生成物）。
- 校验：`npm run test:unit`（vitest，秒级）· `npm test`（编译 + lint + 真实宿主；shell 带 `ELECTRON_RUN_AS_NODE=1` 时用 `env -u ELECTRON_RUN_AS_NODE npm test`；最低宿主 `VSCODE_TEST_VERSION=1.85.0`）。
- lint / 类型：`npm run lint` · `npm run typecheck`；文档体检：`sh check-docs.sh`。
- agent 探针：`node scripts/probe-agent-init.mjs --agent "npx -y github:zouv/codex-acp#main" --session --extra-model vac-probe-model`（会留一个空会话；输出含本机模型配置，别提交）。

## 关键决策记录（仍未过时）

- **文档去痕边界（2026-12-06）**：只清理工作区里的历史仓库具名、旧路径与旧命名空间；**不改写 git 历史**（彻底无痕暂不做）。历史坑点条目保留中性表述，不删除。
- **继续走 ACP**：不用 Anthropic 专有 SDK；当前只接 Claude 与 Codex。
- **agent 差异集中在 `agents/AgentProfile.ts`**：UI 需要的差异按 kind 取（`transcriptStore` / `nesting` / `messageFork` / `customModels`），**不按配置名判断**；能力位随 `SessionMeta` 下发。
- **消息级 fork 是 ACP 的 AIR 扩展**：`_meta.jetbrains.air.fork`（`version: 1` + `messageId`），Claude 与 codex-acp 都认；`messageFork=false` 的 agent 保留菜单但提示不支持，宿主同时拒绝。
- **Codex 用量不是 `usage_update`**：只在 `PromptResponse.usage` 与 `_meta.quota` 给单轮 token，圆环/Tip 数据不完整；要完全对齐需适配器补 `usage_update`（优先上游 PR）。
- **两个适配器都走 fork 的 `#main`**：`zouv/claude-agent-acp` 与 `zouv/codex-acp` 的 main 跟踪上游，仅在上游未支持时保留定制；同步流程见 `docs/04-dev-workflow.md`。
- **Codex 自定义模型由 fork 承担**：`_meta.extraModels` 随 `session/new|load|resume` 下发，fork 追加进 model 配置项；官方 npm 包不支持，迁移表会换到 fork。
- **不声明 `_meta.terminal_output(_delta)`**：Codex 不声明也会发；Claude 会因此改走 `_meta` 终端输出、改变 Bash 渲染。
- **图标只有一个几何源**：`scripts/make-icon.mjs` 同时产出 SVG 与 PNG；PNG 必须以二进制提交（`.gitattributes` 已钉）。
- **列表浮层谁画在上面**：靠抬 `#history .outline-head` 的 `z-index`；详见 `arch/chat-panel-sessions.md` §5.24。
- **草稿快照以文件为准**（2026-11-21）：`globalState` 按窗口缓存，跨窗口不可靠；`<globalStorage>/draft-options.json` 是权威副本。

## 待解问题 / 给用户的提问（Open Questions）

- Dashboard 价格表（`PRICING_AS_OF = '2026-01'`）需按官方口径复核。
- 是否在首个发布版本保留 `vac.restoreSessionsOnOpen` 的默认 `ask` 行为。
- `doc-audit` skill 的扫描范围仍是「5 份根文档 + `docs/00-outline.md`」，**未覆盖 `arch/*.md`**。
- 活跃会话豁免 LRU；agent terminal ID 总数仍无硬限。真机验收重点核对大结果截断与 Windows batch 参数限制。
