# 接口契约 / 数据流（`ARCHITECTURE.md` §4 分册）

> 从 `ARCHITECTURE.md` §4 拆出（2026-12-07，体量超 25,000 字）。**改接口、字段或事件签名时更新本文件**；
> 定位入口仍见 [`../ARCHITECTURE.md`](../ARCHITECTURE.md) 的 §0.5 路由表与 §1 文件职责。

## 4. 数据流 / 接口契约

| 调用方 | 路由 / 入口 | 鉴权 | 关键字段 / 约定 |
|---|---|---|---|
| 扩展 ↔ agent 进程 | ACP over stdio JSON-RPC（SDK 2.15 `/unstable` 的 `client()` app，`ConnectionManager.AcpConnectionHandle` 包装） | `initialize` + `authenticate`（-32000） | 每个请求带 `sessionId`；`session/new\|load\|resume\|fork\|rewind\|close\|delete` 等控制面调用串行，`prompt` 并发；声明 `session.compaction` 后压缩摘要/实时压缩走 `compaction_update` 并渲染为 compact 记录；声明 `session.cursors` + `session.rewind` 后接收 `cursor_update` / `session_rewound` |
| 宿主 ↔ Chat webview / 偏好 | `postMessage`（`ui/chat/protocol.ts`）+ `workspaceState` + `ChatPanelHost.*UiPrefs` | CSP + nonce；`canSurfaceAccess` 限定 session；来源 surface 判 `main\|side` | `onDidReceiveMessage` 每个视图只有一个；`SurfaceKey = view\|editor\|side`，Side 见 `arch/chat-panel.md` §5.7；Main/Side 存储与分域见 `arch/chat-panel-state.md` §5.55；**页签分组**（`UiPrefs.tabGroups`：组定义 / 会话归属 / 收起）与 `tabOrder` 同为工作区级，见 `arch/chat-panel-state-1b.md`；`duplicateSession` 可带可选 `groupId`，宿主 fork 完成后把新会话写入同组 |
| 宿主 ↔ Chat 快捷键 | `UiPrefs.shortcuts` → `uiPrefs`；设置面板 `setSetting(panel.shortcut.<action>)`；懒恢复 `trackRestore` → `restoreFinished` | 宿主校验、webview 仅在本面消费键盘事件 | action 为 scrollTop/scrollBottom/focusInput/previousCard/nextCard/previousSession/nextSession/closeSession/restoreClosed；值为规范组合键或 `null`（禁用），仅宿主逐项校验写入；Main/Side 共用，恢复结果定向回复来源面 |
| 宿主 ↔ 自定义模型排序 / Dashboard | Chat：`setModelList` → `SettingItem.modelSync`；Dashboard：`postMessage` | Chat 宿主串行 CAS；Dashboard CSP + 命令白名单 | Chat `requestId` 匹配回执、基线含生效层/目标层/数组签名；Dashboard 见 `dashboard/DashboardModel.ts`，只投 `snapshot` |
| 会话缓存 | `workspaceState`（`SessionHistoryStore`） | —— | key `vac.sessionHistory.v1`，**改名即丢历史**；每条可带 `additionalDirectories`（可选字段，旧记录无需迁移） |
| 草稿页配置项快照 | `<globalStorage>/draft-options.json`（`ChatPanelHost.draftSnapshot` / `rememberAgentOptions` / `probeDraftOptions`），`globalState` key `vac.draftOptions.v1` 仅兜旧数据 | —— | 按 agent 存最后见到的 `configOptions` + `availableCommands`；**文件为准**（Memento 按窗口缓存，多窗口会读到旧副本）；内存缺条目时按需重读文件；精确条目缺失/为空时回退到同基础 agent 的派生提供商连接（`<agent>@<providerId>`）条目；启动时从旧扩展 ID（`zouv.vscode-acp-client`）的 globalStorage 补回升级前快照；**全新环境没有任何快照时**由 `listDraftOptions` 触发 `SessionManager.probeAgentOptions`：临时 `session/new` 读 `configOptions` 后立即 `session/delete`（仅声明 `delete` 能力的 agent），清理绝不注册会话/写历史，完成后广播 `draftOptionsChanged` 让草稿重问；快照变化广播 `draftOptionsChanged`，打开的草稿用 `composer.noteDraftOptionsChanged` 重问 `listDraftOptions`。`draftOptions` 回执带 `agentLabel` / `agentConnected`；`listDraftOptions` 在 `autoConnectOnOpen` 开启时对未连接 agent 触发 `prepareDraftAgent`（与连接相同的固定适配器检查/安装/握手，不聚焦会话、不建空会话），`connection` 消息带 `agentName` 供客户端按当前草稿过滤 |
| 跨 IDE 全局配置 | `VAC_HOME/config.json`（默认 `~/.vac`，`GlobalSettings.ts`） | —— | 白名单键（`vac.customModels` / `vac.modelProviders`）；原子写（临时文件 + rename，0600）；顺序：工作区 > 用户 > 全局 > 默认；**`vac.modelProviders` 只认全局**（`SettingScope.GLOBAL_ONLY_SETTING_KEYS`） |
| 提供商分组 / 会话路由 | `setProviderList` → `handleSetProviderList`（与 `setModelList` 同一 CAS 队列）；会话创建时 `createDraftAndSend.providerId` | 宿主串行 CAS | 每个提供商一条派生连接 `<agent>@<providerId>`：Claude 同进程（路由走会话 `_meta`），Codex 每提供商一进程；历史行带 `agentName`，重开经 `routeSessionAgent`；详见 `arch/task-index.md` |
| Codex 自定义模型目录 | `AgentConfig.getAgentConfig`（Codex 连接 env）→ `codexExtraModelsEnv` → `CODEX_ACP_EXTRA_MODELS`；codex-acp `ModelCatalog.withClientModelsCatalog` | —— | `vac.customModels` / 提供商模型 ID 在适配器启动时并入当前生效模型目录（用户 `config.toml` 的 `model_catalog_json` 或内置目录），写临时 catalog 并通过 `model_catalog_json` 启动 app-server；`CODEX_CONFIG.model_catalog_json` 也作为启动参数下发（Codex 仅启动时读取），消除未知模型 fallback metadata 警告 |
| 会话内切换提供商 | Claude 等 `AgentProfile.liveProviderSwitch=true`：`switchProviderModel`（`ui/chat/protocol.ts`）→ `ChatPanelHost.handleSwitchProviderModel` → `SessionManager.switchProvider`；Codex 等：`continueSessionWithProvider` → `ChatPanelHost.handleContinueSessionWithProvider` | `verifySession` + `providerChoicesFor(...).compatible` 校验 | **支持 live switch 的 agent**：在原 sessionId 上对目标派生连接 `session/resume`（新 `_meta` 路由 env），迁移连接/历史缓存、恢复旧配置并应用目标模型，不新建会话；**不支持者**：在目标连接上**新开会话**（同 cwd / 额外根），`copyContext` 时把源会话最近 12 条 user/assistant 正文作为首条提示，源会话保留、新标签落在右侧。`SessionMeta.liveProviderSwitch` 下发能力位 |
| 会话配置恢复 | `SessionManager.loadSession` / `resumeSession` / 自动重连 `resumeRetainedSessionOnce` → `restoreStoredConfigValues`；`SessionHistoryStore.configValues` | 宿主按会话保存最近一次配置项值（模型/模式/Effort/开关） | 恢复响应落地后逐项校验并重新 `set_config_option`；修复 Claude 适配器以用户 `settings.json` 的 `model` 覆盖转录模型导致恢复后变回默认模型 |
| 子代理模型 | `SessionMeta.subagentModel` / `subagentModelsSupported`（`focus`/`boot`/`meta`）；`draftOptions.subagentModelsSupported`；`createDraftAndSend.subagentModel`；会话作用域 `setSubagentModel`（`modelId: string \| null`） | `verifySession`；仅 `AgentProfile.subagentModel` 为 true 的 agent（Claude）显示/生效 | 草稿选择随 `session/new` 的 `_meta.claudeCode.options.env.CLAUDE_CODE_SUBAGENT_MODEL` 下发；已有会话切换时 `SessionManager.setSubagentModel` 更新映射并用带新 `_meta` 的 `session/resume` 让适配器重建 Query（运行中轮次延后到结束后应用），随后 `restoreConfigChoices` 恢复原有模型/模式/Effort 等配置项 |
| 「Recently used」的删除 | `workspaceState`（`SessionHistoryStore`） | —— | key `vac.recentCwdDismissed.v1`（路径数组）；同一目录新建会话即自动移除 |
| 目录收藏 | `workspaceState`（`SessionHistoryStore`） | —— | key `vac.favoriteCwds.v1`（路径数组，保留收藏顺序）；`setDirectoryFavorite` 非会话作用域；随 `directoryChoices.favorites` 下发，客户端渲染在「Recently used」上面，按 `directoryKey` 去重 |
| 用户消息卡片最大高度 | `UiPrefs.userMessageMaxHeight` → `composer.applyUiPrefs` → `--vac-user-msg-max-h` | 宿主夹紧 0–1200（0 = 不限） | 默认 360px，同时 `min(px, 50vh)`；设置面板 Appearance 可改，超长正文在卡片内滚动；滚轮与工具卡同走点击聚焦门控（再点取消） |
| Details 卡片最大高度 | `UiPrefs.detailCardMaxHeight` → `detailPane.applyUiPrefs` → `--vac-detail-card-max-h` | 宿主夹紧 0–1200（0 = 不限） | 设置项 `panel.detailCardMaxHeight`，默认 600px；超过时在 `.detail-card-body` 内部滚动、卡头固定 |
| Files 文件树 | `listFiles { path, requestId }` → `ChatPanelHost.handleListFiles` → `filesListed { path, requestId, entries: FileTreeEntry[], error? }`（定向回来源面） | 非会话作用域（草稿页可用）；宿主校验非空路径 | 宿主用 `vscode.workspace.fs.readDirectory` 只列当前目录一层，目录优先并按名字排序；客户端 `filesPane.ts` 按 requestId 对账、切换当前目录清空旧树、展开时懒加载；`FileTreeEntry = { name, path, kind: 'file' \| 'directory' }` |
| Details Pin / 模式宽度 | 客户端本地状态（`vscode.setState`）：`detailPaneBySession` / `detailPanePinnedBySession` / `detailPaneWidth` / `filesPaneWidth` / `outlineWidthLocal` | —— | 按会话记临时激活卡与 Pin 卡（Pin 列表顺序 = Pin 时间倒序）；Outline 宽度仍走宿主 `UiPrefs.outlineWidth`，Details/Files 宽度独立本地持久化；`outline.ts` 以 width-owner 区分拖动写入 |
| 会话恢复快照 | `globalState`（`ChatPanelHost.saveOpenSessions`） | —— | key `vac.openSessions.v1`；每条 `RecoverableSession` 可带 `app`（写入时的 IDE 标签），与当前环境相同的会在下发前剥掉，只用于标注 |
| 模型切换诊断 | `SessionManager.noteModelChange` | —— | `model <旧> -> <新> (<source>)`，source = `session-response` / `set-response` / `notification`；只在值真的变化时写 |
| 用量索引 | `globalStorageUri` 下 `usage-index.json` | —— | 原子写（临时文件 + rename），损坏则重建 |
| 上下文用量（圆环 / Tip） | 宿主内存 `ChatPanelHost.contextStats` → `meta.usage` → webview | —— | **`used` 只由 `usage_update` 写**；`PromptResponse.usage` 是**本轮**累计（适配器轮次激活时重置），直接记成 `lastTurn`（本轮构成），并给 `history` 追加一个每轮采样点，绝不回写 `used`。`usage.parts`（最近一次调用的 input/output/cache 拆分）来自适配器 `_meta["_claude/usage"]`，圆环据此画「提示 / 输出」双色，缺失退回单色；`rateLimits` 取 `_meta["_claude/rateLimit"]` 每种 type 的最新一份；`subagentCostUsd` 来自 `AgentMapStore.totalCostUsd`；重启 / 重开历史后从 0 重新观察 |
| agent API key | `SecretStorage`（`auth.ts`） | —— | key `vac.apiKey.<agent 名>`；登出（`vac.logoutAgent`）或被拒时删除；**绝不进 settings.json / 日志** |
| 迁移旧适配器配置 | `AgentConfig.migrateAgentSettings`（激活）+ `getAgentConfigs` 读取归一化 | —— | 无 Memento 开关；旧 spec（如 `@zed-industries/codex-acp`）静默改写为固定 fork，使 `AdapterPins` 命中并自动安装固定版 |
| 独立移动端 Web 服务 | HTTP (`/api/health`, `/api/auth/{status,login,logout}`, `/api/{sessions,settings}`, 静态 `dist/web/public/`) + WS (`/ws`, `src/web/protocol.ts`) | 256-bit Token → HMAC `HttpOnly; SameSite=Strict` Cookie；WS Upgrade 校验 Cookie/Token + 同源 `Origin`；`VAC_WEB_MODE=readonly` 拦截写消息 | `.env` 配置 `VAC_WEB_PORT=18619` / `VAC_WEB_HOST` / `VAC_WEB_TOKEN` / `VAC_WEB_MODE`；复用 `~/.vac/config.json`（`vac.*` 配置键）与 `~/.vac/agents/` 适配器缓存，Web 运行态独立落 `~/.vac/web-state.json`；`DiskSessionWatcher` 监听 Claude/Codex 磁盘 JSONL 自动广播 `sessions.updated`，点击会话直连 ACP `session/load`（被其他客户端占用时降级本地 JSONL 只读回放）；支持 `dirs.pick` 原生目录选择与 `side.open`/`side.close` 临时 ephemeral fork（不入历史、级联关闭） |

**数据/单位铁律**：

- 会话的 `cwd` 是**会话级**属性，与 agent 进程的 cwd 无关。
- 终端输出按字节限长（`TailBuffer`），截断按 UTF-8 边界，不切半个字符。
- Dashboard 的成本是**等价 API 成本估算**，订阅用户并不按此付费；未知模型计入 `unpriced` 而非 0 成本。

### 4.1 `SessionManager` 事件契约

订阅点集中在 `src/extension.ts`、`src/ui/**` 与 `src/dashboard` 的 host 适配。**改事件签名 = 改契约**，同步更新本表。

> `available-commands-changed` / `config-options-changed` / `mode-changed` 这三条**由 core 直接消费 agent 推送产生**
> （`SessionManager` 订阅 `SessionUpdateHandler`）——即"谁 emit 它们"不是面板的职责。UI 只订阅事件。
> 早于 `session/new|load|resume` 响应到达的推送会先缓冲（`PendingSessionState`），随会话注册时落盘。

| 事件 | 参数 | 说明 |
|---|---|---|
| `agent-connected` | (agentName) | 握手成功（此时可能还没有会话） |
| `agent-disconnected` | (agentName) | 进程与它的全部会话都没了 |
| `agent-error` / `agent-stderr` / `agent-closed` | (agentId, …) | 进程级事件，由 `AgentManager` 转发 |
| `active-session-changed` | (sessionId \| null, agentName \| null) | **焦点**变化；唯一出口是 `focusSession()` |
| `session-created` | (sessionId, agentName, origin: `'new'` \| `'load'` \| `'resume'` \| `'side'`) | `origin` 为追加参数，老订阅者不受影响；Side 不套用主会话默认配置与恢复快照 |
| `session-closed` | (sessionId, agentName, reason: `'user'` \| `'agent-disconnected'`) | 关闭会话 / 断开 agent |
| `turn-state-changed` | (sessionId, running) | 驱动 `vac.turnInProgress` 上下文键 |
| `session-load-start` / `session-load-end` | (sessionId, agentName, ok) | 重放历史时的覆盖层 |
| `mode-changed` / `model-changed` | (sessionId, id) | 旧 API 路径（无 configOptions 的 agent） |
| `config-options-changed` | (sessionId, options \| null) | 新 API 路径，优先 |
| `available-commands-changed` | (sessionId, commands) | 斜杠命令 |
| `session-info-changed` | (sessionId, { title?, updatedAt? }) | 标题更新 |
