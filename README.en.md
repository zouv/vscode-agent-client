<div align="center">

<img src="resources/icon.png" width="120" alt="VAC icon" />

<h1>VAC · VS Code Agent Client</h1>

<p><b>Chat with AI coding agents inside VS Code — a model-vendor-agnostic ACP client.</b></p>

[![VS Code Marketplace](https://img.shields.io/badge/Marketplace-VAC%20%C2%B7%20VS%20Code%20Agent%20Client-007ACC?style=flat-square)](https://marketplace.visualstudio.com/items?itemName=zouv.vscode-agent-client)
[![Release](https://img.shields.io/github/v/release/zouv/vscode-agent-client?label=release&color=3b82f6&style=flat-square)](https://github.com/zouv/vscode-agent-client/releases)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)
[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.85-007ACC?style=flat-square)](https://code.visualstudio.com/)
[![Node](https://img.shields.io/badge/Node-%E2%89%A520%20runtime%20%C2%B7%20%E2%89%A522.13%20dev-339933?style=flat-square)](https://nodejs.org/)

[Marketplace](https://marketplace.visualstudio.com/items?itemName=zouv.vscode-agent-client) · [Releases](https://github.com/zouv/vscode-agent-client/releases) · [Issues](https://github.com/zouv/vscode-agent-client/issues) · [Docs](docs/) · [Contributing](#contributing)

</div>

[English](README.en.md) | [中文](README.md)

---

VAC (VS Code Agent Client) is an [ACP (Agent Client Protocol)](https://agentclientprotocol.com/) client: it **spawns your already-configured agent CLI** (Claude Code, Codex CLI, …) as a child process, communicates with the agent over JSON-RPC on stdio, and renders the session in the VS Code sidebar and editor area — streaming output, tool calls, diffs, permission cards, forms, multi-session tabs, subagent views, and a usage dashboard.

> **Implements the protocol, not a vendor.** Unlike extensions that hard-wire a single agent, any ACP-speaking agent can plug in: adding a new agent usually just takes one `vac.agents` entry in settings.

> The extension is published on the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=zouv.vscode-agent-client).

## Table of Contents

- [Features](#features)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [Configuration](#configuration)
- [Commands and Keybindings](#commands-and-keybindings)
- [Data and Privacy](#data-and-privacy)
- [FAQ](#faq)
- [Roadmap](#roadmap)
- [Development](#development)
- [Contributing](#contributing)
- [Acknowledgments](#acknowledgments)
- [License](#license)

## Features

**Multiple agents and sessions**

- Connect to multiple agents at once, each with its own session list; disconnecting / restarting one agent does not affect the others.
- **Default Agent**: the icon at the right of the tab bar shows the current default Agent (Claude / Codex); click it to switch. New sessions and unsent drafts use it.
- Each agent can host multiple session tabs; switching tabs does **not** re-fetch history from the agent; tab state (busy / waiting for answer / idle) and tooltip are clear at a glance.
- Session history can be reopened: if the agent supports `session/list`, the agent is authoritative; otherwise local cache is used. Opening across working directories is supported; the directory drawer supports favoriting frequently used directories.
- **Switch provider within a session**: an already-started session can choose a model from another compatible provider in the model menu; after confirmation, a new session is forked on the target connection (optionally carrying the recent conversation as handoff context), and the source session is kept.
- **Fork from here** — right-click any assistant message to fork a new session from that point.
- **Delete Session** — real deletion: first cancel / close the live session, then send `session/delete` to the agent, and finally clear the local cache.

**Chat and interaction**

- **Two chat surfaces coexist**: the sidebar Chat view and the editor-area tab share the same transcript; closing and reopening doesn't lose content, and each surface tracks its own focused session.
- **Side Chat**: type `/side` in the main session input (or pick `/side` from the `/` command menu to open directly), or select a message and right-click **Side Chat with Selection**, to fork a temporary side session from the main session's current context; multiple same-source / cross-source Side tabs are supported, and toolbar state is isolated from the main session. Side uses an ephemeral fork: it is not written to the agent's session records or history list and is not restored after closing; opened from the editor chat it splits to the right of the main chat, while opening from the sidebar keeps the previous behavior. Side is not a read-only sandbox — tools / files / terminal still have real side effects.
- **Tool call rendering**: diffs, file reads, terminal output, nested subtask calls, and images are all rendered by type in the transcript; the transcript area supports search (`Ctrl/Cmd+F`).
- **Permissions and forms**: ACP permission requests and forms (such as Claude Code's AskUserQuestion) render as in-session cards / drawers; when the panel isn't visible they automatically fall back to VS Code modals. Options with previews expand inline to show the sample content.
- **Mid-turn steering**: when the agent declares steering support, sending another message during a turn appends it to the current turn instead of queuing a new turn.
- **Subagent view**: ACP `subagent_update` subagents show as cards in the parent session; the bottom-bar **Agents** badge opens the subagent panel to inspect status, elapsed time, and usage, and to stop one individually; while a subagent is still running, the session won't be marked idle when the main turn ends.
- `/` **command button**: one click pops up the agent-provided slash command list, with search filtering and insertion at the cursor.

**Usage and statistics**

- **Dashboard**: token and equivalent-cost estimates, broken down by model / project, 30-day trend, connection status, and recent sessions.
- **Context usage ring**: the ring in the input card's bottom bar can be hovered / clicked to view context occupancy, growth curve, current-turn composition, cost, and quota; `/compact` can be run directly from the panel.
- **Custom models and provider groups**: `vac.customModels` are injected into the model list via ACP `_meta.extraModels`; `vac.modelProviders` manages compatible providers and their models grouped by API Key / Base URL.

**Privacy**

- **No telemetry** — it reports nothing over the network; all data stays on your machine (see [Data and Privacy](#data-and-privacy)).

## Installation

### Install from VS Code Marketplace (Recommended)

Search for **VAC - VS Code Agent Client** in the VS Code Extensions view, or open the [Marketplace page](https://marketplace.visualstudio.com/items?itemName=zouv.vscode-agent-client) directly, or use the command line:

```bash
code --install-extension zouv.vscode-agent-client
```

### Install VSIX from GitHub Releases

Download the latest `vscode-agent-client-<version>.vsix` from [Releases](https://github.com/zouv/vscode-agent-client/releases), then:

- **GUI**: Extensions panel → top-right `…` → *Install from VSIX…* → select the downloaded file; or
- **Command line**:

  ```bash
  code --install-extension vscode-agent-client-<version>.vsix
  ```

### Run from Source

See the steps in [Development](#development).

## Quick Start

### 1. Prerequisites

| Dependency | Purpose | Required |
|---|---|---|
| VS Code ≥ 1.85 | Host | Yes |
| Node.js ≥ 20 (with `npx`) | The default agent launches its ACP adapter via `npx`; the extension itself uses VS Code's bundled runtime | Required for default config (not needed if using an absolute command) |
| A working agent CLI | The agent that actually does the work (Claude Code / Codex CLI, or any ACP-capable CLI) | Yes |
| `git` | Build fingerprint takes the commit ID | Optional |
| Node.js ≥ 22.13 | Development, test, and packaging tooling for this repo | Required for source development only |

### 2. Connect Your First Agent

1. Open **VAC** in the activity bar → **Agents** view, and click the plug icon on an agent row (or use the command palette `VAC: Connect to Agent`).
2. Expand the agent to see its sessions; click one to open it.
3. Type in the **Chat** view and send. Tool calls, permission cards, and forms are rendered in the transcript.

Two agents are preconfigured:

| Name | `kind` | Command |
|---|---|---|
| Claude Code | `claude` | `npx -y github:zouv/claude-agent-acp#main` |
| Codex CLI | `codex` | `npx -y github:zouv/codex-acp#main` |

> **The first connection is slower**: the default config launches the adapter via `npx`, which downloads the package on first run. During this time, `[<agent> stderr]` download output in the log and "Connecting…" in the panel are normal.

To add another agent, just add a `vac.agents` entry (`kind` can be omitted; it is inferred from the name / command); see [Configuration](#configuration) for details.

### 3. UI Tour

| Entry | What it is |
|---|---|
| **Dashboard** (sidebar) | Usage stats: today / 7-day / 30-day tokens and cost estimates, 30-day trend, breakdown by model and project, recent sessions |
| **Agents** (sidebar) | Agents and their session trees; connect / disconnect / restart / delete sessions all live here |
| **Chat** (sidebar) | Main chat panel: transcript, input card, permission and form cards, session tabs |
| **VAC Chat** (editor-area tab) | The same chat panel in editor-area form, great for chatting while writing on large screens (`Ctrl+Alt+A`, or click the extension icon at the right of the editor tab bar) |

## Configuration

All in VS Code settings (prefix `vac.`); search `vac` to see them. Scope-layered custom model / provider config can be maintained through the **Settings** panel in the chat panel.

| Setting key | Type | Default | Description |
|---|---|---|---|
| `vac.agents` | object | Claude Code / Codex CLI | Agent list: name → `{ kind, command, args, env }` |
| `vac.autoApprovePermissions` | `ask` \| `allowAll` | `ask` | Whether to auto-approve agent permission requests |
| `vac.autoConnectOnOpen` | boolean | `true` | Auto-connect 0.5 seconds after opening the chat panel |
| `vac.defaultAgent` | string | empty | Which agent to connect when the panel has no session; empty = first item in `vac.agents` |
| `vac.restoreSessionsOnOpen` | `ask` \| `always` \| `never` | `ask` | How to handle sessions that were open when the last window closed |
| `vac.defaultWorkingDirectory` | string | empty | Default working directory for new sessions; empty = the workspace folder of the active editor (then the most recently edited directory, then the first folder) |
| `vac.autoAddWorkspaceFolders` | boolean | `false` | Multi-root workspaces: whether new sessions automatically add other workspace folders to `additionalDirectories` (shown as removable chips on the draft tab) |
| `vac.logTraffic` | boolean | `false` | Whether to log ACP protocol traffic (to the `VAC Traffic` channel and log file; sensitive content and credentials are redacted by default) |
| `vac.customModels` | array | `[]` | Models appended to the agent's model list (injected via `_meta.extraModels`; supported by Claude and the `zouv/codex-acp` fork). The settings panel stores data in a cross-IDE global file; this setting can override the current IDE's value |
| `vac.modelProviders` | array | `[]` | Compatible provider groups (managed by API Key / Base URL; can declare Anthropic / OpenAI endpoints at once); stored only in the cross-IDE global config `~/.vac/config.json` |
| `vac.dashboard.enabled` | boolean | `true` | Whether to scan local transcripts to build the usage dashboard; turning it off stops all background scanning |
| `vac.dashboard.claudeProjectsDir` | string | empty | Override the Claude transcript directory (default `~/.claude/projects`) |
| `vac.dashboard.codexSessionsDir` | string | empty | Override the Codex rollout directory (default `$CODEX_HOME/sessions` or `~/.codex/sessions`) |
| `vac.connectionTimeoutMs` | number | `60000` | ACP initialize handshake timeout (ms, 1000–300000); a timed-out agent process is stopped |
| `vac.autoReconnect` | boolean | `true` | After an unexpected agent exit, if `session/resume` is supported, automatically reconnect and restore open sessions (up to 3 attempts; prompts are not resent, and auth failures must be handled manually) |

### Adding a New Agent

```jsonc
{
  "vac.agents": {
    "Claude Code": {
      "kind": "claude",                    // claude | codex | generic (optional, auto-inferred)
      "command": "claude-agent-acp",
      "args": [],
      "env": { "ANTHROPIC_API_KEY": "…" }  // put secrets here
    }
  }
}
```

- `kind` decides which agent profile is used (a few agent-specific behaviors); use `generic` for unknown agents.
- `command` / `args` are just an ordinary child-process command; any CLI that speaks ACP can connect.

> ⚠️ **Do not write secrets into repository files.** Settings (especially user-level settings) are local to the user and do not enter version control; put agent credentials in `vac.agents.<name>.env`, or use the agent-provided API Key auth method (stored in VS Code Secret Storage).

## Commands and Keybindings

| Action | Windows / Linux | macOS | Purpose |
|---|---|---|---|
| Open chat panel | `Ctrl+Shift+A` | `Cmd+Shift+A` | `VAC: Open Chat Panel` |
| Open chat in editor area | `Ctrl+Alt+A` | `Cmd+Alt+A` | `VAC: Open Chat in Editor Area` |
| Stop current turn | `Esc` | `Esc` | Only effective while a turn is in progress and focus is inside the chat UI (shows a confirmation first) |

The chat panel also provides a set of customizable keybindings (change / disable them in the chat **Settings** panel):

| Keybinding | Purpose |
|---|---|
| `Alt+A` / `Alt+E` | Scroll to top / bottom |
| `Alt+I` | Toggle focus between the input box and message panel |
| `Alt+P` / `Alt+N` | Previous / next session |
| `Alt+W` / `Alt+T` | Close current session / reopen most recently closed session |
| `F2` / `F3` / `F4` / `F7` | Rename session / session history / directory address bar / right sidebar Files |
| `Ctrl/Cmd+F` | Search the current session transcript |

<details>
<summary>Full command list (search <code>VAC</code> in the command palette)</summary>

| Command | Description |
|---|---|
| `VAC: Connect to Agent` / `VAC: Disconnect Agent` / `VAC: Restart Agent` | Connect / disconnect / restart the agent child process |
| `VAC: Log Out of Agent` | Clear the saved API Key credential for that agent |
| `VAC: New Conversation` | Create a new session |
| `VAC: Send Prompt` | Send the content of the input card |
| `VAC: Cancel Current Turn` | Cancel the in-progress turn |
| `VAC: Attach File to Prompt` | Add a file to the input card as an attachment |
| `VAC: Set Agent Mode` / `VAC: Set Agent Model` | Switch the agent's mode / model |
| `VAC: Open Chat Panel` / `VAC: Open Chat in Editor Area` | Open the two chat surfaces |
| `VAC: Add Agent Configuration` / `VAC: Remove Agent` | Add / remove `vac.agents` entries |
| `VAC: Open Session` / `VAC: Load More Sessions` / `VAC: Copy Session ID` / `VAC: Delete Session` | Session tree operations |
| `VAC: Refresh` / `VAC: Refresh Sessions` / `VAC: Refresh Dashboard` | Refresh the various views |
| `VAC: Show Log` / `VAC: Show Protocol Traffic` | Open the `VAC` / `VAC Traffic` output channels |
| `VAC: Reload Chat Webview` | Rebuild the webview document when the panel is gray / blank; does not restart the extension host or agent, and running turns are unaffected |

</details>

There are also several commands not in the command palette, only in context menus: the session tree's inline row menu (`Open Session` / `Load More Sessions` / `Copy Session ID` / `Delete Session`), the `Fork from here` context menu on **assistant messages** in the chat panel, and the three icon buttons `Archive` / `Delete` / `Rename` that appear on hover at the right end of each row in the session **history popup** (Delete is a real deletion).

## Data and Privacy

VAC **collects and reports no data; there is no telemetry**. Everything it reads and writes stays on your machine:

| File / Location | Content | Location |
|---|---|---|
| Extension log | All host logs (includes redacted protocol traffic when `vac.logTraffic` is enabled; rotates at 5 MB) | `~/.vac/vac.log` |
| Cross-IDE global config | Custom model / provider config written by the settings panel (allowlisted keys only; no extra data beyond credentials) | `~/.vac/config.json` (`0600`) |
| Usage index | Dashboard aggregation results and file cursors | `<globalStorage>/usage-index.json` |
| Session history cache | Local client-side session list (bucketed by agent + directory) | Extension `workspaceState`, key `vac.sessionHistory.v1` |
| Favorite directories | Favorites list for history session directories (isolated per workspace) | Extension `workspaceState`, key `vac.favoriteCwds.v1` |
| Panel preferences | Tab order, outline width, auto-connect toggle, keybindings, etc. | Extension `globalState` |
| agent API Key | The key entered when choosing API Key auth | VS Code Secret Storage (`vac.apiKey.<agent name>`) |
| Agent transcripts (read-only) | Usage source for the Dashboard | `~/.claude/projects/**`, `~/.codex/sessions/**` |

- `~/.vac` can be relocated via the `VAC_HOME` environment variable.
- Actual session content lives in the agent's own directory; VAC only caches "which sessions exist".
- Setting `vac.dashboard.enabled` to `false` completely stops scanning of local transcripts.
- When troubleshooting, strip keys / credentials from logs before pasting them into an issue.

## FAQ

**Clicking connect does nothing, or it stays on "Connecting…"?**
Check the `VAC` output channel and `[<agent> stderr]`. The most common causes are `npx` downloading the adapter (wait for it to finish), or the command configured in `vac.agents` not existing on your PATH — on Unix-like systems it runs through a login shell, and the IDE's environment variables may not include a `node` installed via nvm.

**Pressing Escape doesn't cancel the current turn?**
Cancellation requires both conditions: a turn is actually running, and focus is inside the chat UI (the sidebar Chat view or the editor-area chat tab). When focus is in another editor, Escape doesn't trigger cancellation; when triggered, a stop confirmation appears first.

**Dashboard shows "Unpriced"?**
The model isn't in the built-in price table. To add prices, see [`src/dashboard/usage/pricing.ts`](src/dashboard/usage/pricing.ts) (`PRICING_AS_OF` marks the data as-of date). Also note: **costs are estimates** — computed at equivalent API prices; subscribers don't pay these prices.

**Can't see a certain history session in the session list?**
When the agent supports `session/list`, the agent is authoritative; otherwise local cache is used, and the cache is scoped to `workspaceState`, so **switching workspaces hides** records created in other workspaces. To open across directories, use the history selector in the transcript area.

**How do I rebuild statistics from scratch?**
Delete `<globalStorage>/usage-index.json` and refresh the Dashboard. A single session can be deleted via right-click **Delete Session** in the Agents tree (real deletion: both agent-side and local cache are cleared).

**Something behaves wrong — how do I self-check?**
First confirm the window is running the current build: the first line of the `VAC` channel and the chat panel client log both contain the build fingerprint (version · git sha · build time · bundle hash); the two hashes must match. Then read `~/.vac/vac.log`. More troubleshooting techniques are in [`docs/02-usage.md`](docs/02-usage.md) and [`docs/05-pitfalls.md`](docs/05-pitfalls.md).

## Roadmap

Plans and completion status are tracked in [`ROADMAP.md`](ROADMAP.md); release history is in [`CHANGELOG.md`](CHANGELOG.md). Currently working on:

- Host-verified acceptance testing (rendering, reconciling stats against real runs)
- End-to-end validation of the Codex flow
- Trimming package size
- Adding screenshots and marketing material to the Marketplace listing

## Development

### Development Environment

```bash
git clone https://github.com/zouv/vscode-agent-client.git
cd vscode-agent-client
npm install
npm run dev:host      # compile + open Extension Development Host
```

Open the **VAC** icon in the activity bar of the host window to see the three views; after editing code, press `Ctrl+R` to reload. Development / testing / packaging require **Node.js ≥ 22.13** (the extension host runtime uses VS Code's bundled Node; for end users, the external Node requirement for the default agent is in [Prerequisites](#1-prerequisites)). See [`docs/04-dev-workflow.md`](docs/04-dev-workflow.md) for the full development workflow.

### Tech Stack

TypeScript + VS Code Extension API; as an ACP client it uses [`@agentclientprotocol/sdk`](https://www.npmjs.com/package/@agentclientprotocol/sdk) over JSON-RPC on stdio; esbuild bundles it into the single file `dist/extension.js`. Tests are two-layered: vitest for pure logic, and `@vscode/test-electron` + Mocha API for the real Extension Host. Rationale for choices and component responsibilities are in [`docs/01-tech-stack.md`](docs/01-tech-stack.md).

### Common Scripts

```bash
npm run compile        # esbuild bundle → dist/extension.js
npm run watch          # incremental build
npm run dev:host       # compile + launch Extension Development Host
npm run typecheck      # tsc --noEmit
npm run lint           # eslint --max-warnings 0
npm run test:unit      # vitest: pure logic, seconds
npm test               # compile + lint + real Extension Host tests
npm run package        # production bundle (minified, external sourcemap)
npm run vsix           # build .vsix → release/
npm run icon           # regenerate resources/icon.{svg,png}
sh check-docs.sh       # mechanical check of the docs system
```

After changing pure-logic modules (`core/SessionStore`, `core/cwd`, `agents/`, `utils/TailBuffer`, `dashboard/usage/`), run `npm run test:unit`; after changing activation, commands, settings, or the panel protocol, run `npm test`.

Bilingual docs: develop against the Chinese `README.md` / `CHANGELOG.md`; when `/release` runs, the release workflow automatically translates and updates `README.en.md` / `CHANGELOG.en.md`; `npm run vsix` validates the English docs and packages only them into the `.vsix` (see [`docs/02-usage.md`](docs/02-usage.md) §6).

### Project Structure

```
src/extension.ts        Activation entry: wires up services, registers views and commands
src/commands.ts         vac.* command registry
src/agents/             AgentProfile: agent-specific behaviors differentiated by kind
src/config/             AgentConfig (vac.agents), CustomModels, ModelProviders
src/core/               Transport and orchestration: AgentManager / ConnectionManager / AgentConnector /
                        SessionManager / SessionStore / SessionHistoryStore / auth / cwd
src/handlers/           ACP client capabilities: fs / terminal / permission / elicitation / session update
src/ui/                 SessionTreeProvider / StatusBarManager / chat/ (chat panel subsystem)
src/dashboard/          Dashboard view + usage/ (data layer and aggregation for usage stats)
src/test/               Mocha tests on the real Extension Host
resources/              Icons (icon.svg sidebar / icon.png extension badge)
scripts/                Tool scripts: build, package, icon generation, headless screenshots, etc.
docs/                   Usage and maintenance docs (for humans)
arch/                   ARCHITECTURE volumes (for AI, split by module)
```

### Other Docs in the Repository

| Doc | Content |
|---|---|
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | Code-link graph: file responsibilities, task → code location, data flow, and key flows |
| [`docs/`](docs/) | For humans: tech stack notes, usage guide, acceptance checklist, dev workflow, pitfalls, Dashboard design, ACP protocol cross-reference |
| [`ROADMAP.md`](ROADMAP.md) | Overall development plan and completion status |
| [`CHANGELOG.md`](CHANGELOG.md) | Release change log ([Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)) |
| [`HANDOFF.md`](HANDOFF.md) | Session handoff: in-progress status and next steps |

## manager.sh Command Reference

`manager.sh` provides a thin forwarding layer equivalent to the npm scripts above (on Windows, use Git Bash); run `sh manager.sh help` to view it:

| Command | Description |
|---|---|
| `dev` | Launch Extension Development Host (= `npm run dev:host`) |
| `watch` | Incremental build (= `npm run watch`) |
| `build` | Development build (= `npm run compile`) |
| `package` | Production build (= `npm run package`) |
| `lint` | ESLint, zero-warning gate (= `npm run lint`) |
| `typecheck` | `tsc --noEmit` (= `npm run typecheck`) |
| `test-unit` | vitest pure-logic tests, seconds (= `npm run test:unit`) |
| `test` | Compile + lint + real Extension Host tests (= `npm test`) |
| `verify` | Run lint + typecheck + test-unit + test all at once |
| `docs` | Mechanical check of the docs system (= `sh check-docs.sh`) |
| `vsix` | Package into a `.vsix` (`npx vsce package`; for releases use `npm run vsix`, output goes to `release/`) |
| `clean` | Delete build output `dist/` and `out/` (leaves `node_modules` alone) |
| `help` | Show help |

## Contributing

Issues and Pull Requests are welcome!

- **Make sure everything is green before submitting**: `npm run lint` + `npm run typecheck` + `npm run test:unit` + `npm test`.
- **Start commit messages with a category prefix**, matching the categories in [`CHANGELOG.md`](CHANGELOG.md):
  `新增：` / `变更：` / `修复：` / `移除：` / `废弃：` / `安全：`.
- **Code style**: 2-space indentation (`src/test/extension.test.ts` uses tabs), single quotes + semicolons, TypeScript strict mode, **LF only**.
- **Don't commit secrets or personal / local machine information**; use only npm as the package manager; when adding a top-level directory, update `.vscodeignore` too, otherwise it gets packed into the `.vsix` shipped to users.
- **If you change the code structure, update the code-link graph** [`ARCHITECTURE.md`](ARCHITECTURE.md) — it is the navigation for all future iterations.
- If you develop with an AI agent, have it **read [`AGENTS.md`](AGENTS.md) first**.

## Acknowledgments

- [Agent Client Protocol](https://agentclientprotocol.com/) — the protocol VAC implements; ACP decouples the "editor" from the "agent", and VAC is a client under that contract.
- [`@agentclientprotocol/sdk`](https://www.npmjs.com/package/@agentclientprotocol/sdk) — client-side protocol types and connection implementation.
- [`zouv/claude-agent-acp`](https://github.com/zouv/claude-agent-acp) — the ACP adapter for Claude Code, used by this project's default configuration.
- [`zouv/codex-acp`](https://github.com/zouv/codex-acp) — ACP adapter fork for Codex; `main` tracks upstream `agentclientprotocol/codex-acp` and keeps this project's customizations only where upstream doesn't support them yet (used by the default configuration).

## License

[MIT](LICENSE) © 2026 zouv
