# Changelog

This file records the major milestones of **vscode-agent-client** releases.
The format follows [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/), and version numbers follow [Semantic Versioning](https://semver.org/lang/zh-CN/).

> **Maintenance conventions (for AI / humans)**:
> - In-progress changes that have not yet been "released" go in the `[Unreleased]` section.
> - When a milestone/version is complete, move the contents of `[Unreleased]` under a new version number (with a date), then clear `[Unreleased]`.
> - Categorize each entry: `Added / Changed / Fixed / Removed / Deprecated / Security`.
> - Write "changes meaningful to users", and **do not** copy the git log entry by entry.

---

## [1.26.1] - 2026-12-26

### Changed
- **Side Chat is now a true temporary session (ephemeral fork)**: `/side` and opening with a selection now require the agent to advertise `sessionCapabilities.fork._meta.ephemeral` and create a non-persisted temporary fork via `_meta.ephemeral: true` (the Claude adapter uses `resume + forkSession + persistSession: false`; the Codex adapter uses `thread/fork.ephemeral`). It writes no agent transcript and does not appear in the history list; closing sends only `session/close` and no longer `session/delete`. Agents without this capability show a clear error instead of falling back to a persistent fork. The pinned adapters were updated accordingly.
- **Side Chat split placement now follows the opening surface**: opening Side from the editor-area chat panel places it in a new split to the right of the main chat panel (an existing Side panel moves to that split), while opening from the sidebar keeps the previous `ViewColumn.Beside` / in-place reveal behavior; multiple Side chats still switch through tabs inside the Side panel.

---

## [1.26.0] - 2026-12-25

### Added
- **F7 toggles the right sidebar Files view from the message panel**: F7 opens the right sidebar in Files mode when Files is not showing, and closes the sidebar when Files is showing; the Files item in the sidebar button's context menu now shows the F7 shortcut hint.

### Changed
- **Picking `/side` from the command menu opens Side Chat directly**: selecting `/side` no longer inserts it into the input and waits for a second Enter; it opens the Side Chat panel immediately. Opening from the `/` button preserves the existing draft, and typing a slash clears only the command token; `/side abc` is still sent as a normal prompt.
- **Unified `docs/` naming and format**: `docs/` filenames now follow `NN-kebab-case` (two-digit prefix + all-lowercase ASCII kebab-case; `00-outline.md` is the fixed outline, numbered sequentially from 00), and every doc follows the template "single H1 + `> **这是什么**` / `> **配套**` intro + `---` sectioning"; `sh check-docs.sh` now checks docs naming, index registration, single-H1, intro, and LF, with `doc-record` / `doc-audit` rules updated accordingly.
- **VSIX now ships English documentation**: Development continues to use the Chinese `README.md` / `CHANGELOG.md`; the `/release` workflow automatically translates and updates `README.en.md` / `CHANGELOG.en.md`, and `npm run vsix` validates them before packaging only the English docs (mapped to the extension's `README.md` / `CHANGELOG.md`) into the `.vsix`. Chinese root docs are no longer shipped in the package.

### Fixed
- **`Webview is disposed` error after closing Side Chat**: when the Side Chat editor tab was closed externally, cleanup released Side per-session UI prefs and posted to the already-disposed Side webview; the synchronous throw skipped `detachSurface` and Side session deletion, so later panel broadcasts kept hitting the disposed webview. Cleanup now detaches the surface and clears the panel before releasing prefs and deleting sessions; `ChatPanelHost.send` also catches synchronous `postMessage` disposal errors and logs them instead of aborting host event handlers.

---

## [1.25.3] - 2026-12-25

### Changed
- **Renamed Duplicate in the session tab context menu to Fork this session**: this action actually forks a new session at the end via `session/fork`, preserving context and message history, so it is now named for what it does and aligned with Fork from here in the message context menu; the tooltip text has been updated accordingly.
- **UI naming and copy standardized to match actual behavior**: tab menu items `New Session to the Right` / `New Session in This Folder` changed to `New session to the right` / `New session in this directory`; `Open working directory` changed to `Reveal working directory`; `Copy Session ID` changed to `Copy session ID`; group items standardized to sentence case (`New group…` / `Rename group…` / `Group color` / `Delete group` / `Remove from group`, with the current group grayed out and shown as `Move to <group name>`); outline row context `Copy` clarified as `Copy message`, and address bar as `Copy path`; `Rewind to here` clarified as `Rewind conversation to here`; `Open in details` changed to `Open in Details`; Side Chat origin hints changed to `Forked from` / `Forked at:`; history list `Archive` changed to `Hide from history`, and "Folder" copy standardized to "directory" (`All directories` / `Unknown directory` / `Show all directories`). File tree context menu: `Add Reference` changed to `Attach to message`, `Reveal in File Explorer` / `Open Containing Folder` merged into `Reveal in file manager`, and `Copy Path` changed to `Copy path`. Input card `+` menu changed to `Workspace directories…` / `Attach files or folders…` / `Attach files…` / `Attach folders…`; sub-agent unified as `Sub-agent`; bottom bar badge and panel changed to `Sub-agents` / `Sub-agent map`; form title unified as `Needs input`.
- **Details panel usability improvements**: removed the duplicate title bar inside the panel (the row with the title and current type badge); each Details card now supports expanding/collapsing its body by clicking the card header (or pressing Enter / Space when focused); inner card scrolling now uses the same focus gating as the message panel — the wheel scrolls the whole Details panel by default, and only scrolls inside a card after clicking into it (`.scroll-active` focus ring).
- **Command and setting copy aligned**: command titles changed to `VAC: Focus Chat Panel` (the former "Send Prompt" actually only focused the panel), `VAC: Refresh Agents`, `VAC: New Session`, `VAC: Show ACP Traffic`, and `VAC: Attach File to Message`; settings `Outline width (px)` changed to `Sidebar width (px)`, `Expanded tool card height (px)` / `Expanded reasoning height (px)` changed to `Auto-expanded … max height (px)`, `Session title max input chars` changed to `Session title input limit (chars)`, and `Open agent cache folder` changed to `Open agent runtime folder`; removed duplicate explanatory text in shortcut rows and trimmed lengthy descriptions for Provider / model / session restore; added Chinese translations for provider fields (ID / API / Base URL / API key / Key env var, etc.); session status notifications (waiting for permission / form / turn completion / background task timeout) now match the default English UI.

### Fixed
- **Clicking the IN area after expanding a tool card caused a gray panel screen**: `content-visibility: auto` render windows could turn the entire VSCodium webview page solid gray (JS still alive): clicking the IN command area of a tool card makes `scroll.ts` add the `.scroll-active` outline to `.tool-seg-out`, hitting exactly that path; `.mermaid-chart` inside bubbles also goes through the same outline path. All `content-visibility` render window rules are now removed (collapsed card bodies are still lazily built on demand), covering tool cards, reasoning blocks, and message bubbles.
- **Rename input box auto-closed on long text or drag-select copy**: when typing long text that exceeds the width in the floating input box, the input's own horizontal scroll triggered the document scroll listener, which was treated as anchor drift and closed the overlay; when drag-selecting text inside the input and releasing the mouse outside the overlay, the click landed on a common ancestor and was treated as clicking outside, closing it. Internal scrolling inside the overlay and "pressing inside the overlay, releasing outside" no longer close the overlay; the same check (`dom.clickStartedInside`) is now applied consistently to the history drawer / directory drawer / command palette / settings panel backdrop / context usage Tip / sub-agent panel, and also fixes context menus and the sub-agent menu closing when they scroll themselves.
- **`Log ACP traffic` checkbox default display did not match actual behavior**: the settings panel previously used `!== false`, showing it as checked when unset, while logging was actually treated as off by default; it now uses `=== true`, and the description is updated to "redacted ACP JSON-RPC stream".

---

## [1.25.2] - 2026-12-24

### Fixed
- **After switching Agent on the draft page, the old Agent was still shown and startup failures only surfaced after the first message**: when switching Agent on the New Session draft page, the extension now immediately checks that Agent's pinned adapter just as it does on first connection: an already-configured legacy adapter package (such as the official `@zed-industries/codex-acp`) is automatically rewritten to the repository fork, and if the cache is missing or stale, the pinned version is downloaded automatically and the handshake completed, without requiring the user to manually change configuration or clear the cache; the status card title and connection stage also follow the current draft's Agent, without stealing focus or creating an empty session.
- **Agent startup failures only showed "ACP connection closed"**: connection failure messages now include the last line of the process's stderr, making the real cause (such as configuration parsing) immediately visible.

---

## [1.25.1] - 2026-12-23

### Added
- **New Agents page and title generation settings in Settings**: the Settings left sidebar now has a new **Agents** page, split at the top into **Common** (general Agent configuration: Agent default models / Model providers / Agent configuration / open and clean runtime cache, styled with a dashed border to distinguish it from Agent tabs) and a tab per configured Agent (icon + name: Claude Code, Codex CLI… with new Agents appended automatically; each contains default model, default reasoning effort, Adapter version, and Codex additionally contains title settings); Agent-specific items previously scattered across General / Chat / Advanced have been migrated here. The Codex tab offers a **Session title model** dropdown (options come from Agent default models; leaving it empty uses the adapter default `gpt-5.6-luna`) and **Session title max input chars** (`vac.sessionTitleSourceMaxChars`, default 4000, range 100–20000). The settings are sent via ACP `_meta["vac/sessionTitle"]` with `session/new` / `load` / `resume`, affecting only the Codex adapter's automatic title generation; Claude Code titles are generated by the CLI itself and are unaffected. `zouv/codex-acp` has been updated to support this `_meta` override, and its pinned commit has been bumped.

---

## [1.25.0] - 2026-12-23

### Added
- **In-place message Rewind**: the user message context menu **Rewind to here** now prefers ACP `session/rewind` to remove that message and everything after it within the original session, preserving the same session ID, tab, model/mode, and other configuration, instead of forking a new session; the rewound message body is still put back into the input box. When the adapter does not provide a rewind cursor (such as for the first message or an old adapter), it falls back to the previous fork / new session behavior; file changes are still not rewound.
- **Press `F` in the message panel to toggle Following**: when the message panel is focused (and focus is not in an input control), pressing `F` is equivalent to clicking the Tail button, toggling whether to automatically follow new output.
- **Settings panel shows version and adapter versions**: Version moved from a settings row in the Advanced group to a fixed display at the bottom of the Settings panel's left navigation bar; Author remains in the Advanced group. Advanced adds read-only info rows: the pinned `ACP SDK` version, and for each npx-configured agent, the cached adapter version and pinned version (up to date shows `version · short commit`, stale cache shows `old version → pinned version`, not cached shows `Not installed`, with the configured spec and pinned version in the description). Adapters have no version selector; versions update with the pinned versions bundled in the extension.

### Changed
- **Adapters and ACP SDK upgraded in sync**: `zouv/claude-agent-acp` synced to upstream `v0.119.2`, `zouv/codex-acp` synced to upstream `v2.17.0` (retaining VAC customizations such as `_meta.extraModels`); on the extension side, `@agentclientprotocol/sdk` is upgraded and pinned to `2.15.0` (using the `/unstable` entry), with the handshake declaring `session.cursors` and `session.rewind` and receiving `cursor_update` / `session_rewound`.
- **Adapter runtime fully automatically downloads/updates to the pinned versions bundled in the extension**: the extension hardcodes each fork adapter's pinned version and commit in `src/core/AdapterPins.ts`; before connecting it compares the local cache, and if it is missing or not the current pinned version, downloads and replaces it by pinned commit automatically, with no dependency on any GitHub API / network version lookup, and no need to wait for a 7-day TTL or manually clear the cache. Downloads and installation use a temporary directory plus replacement as a whole on success (failures do not damage the old cache); first-time installation goes through the same cache flow, instead of running npx first and re-downloading in the background.
  - The connection card distinguishes **Preparing (downloading/installing adapter)** from **Connecting (starting process/handshake)**: Preparing shows `Downloading/Updating <Agent> adapter <version>...`, retry reason and countdown, and an elapsed stopwatch, and does not turn into a red failure message after 45 seconds; Connecting timeouts now show a neutral message and allow retry.
  - Download failures retry automatically (2s / 5s / 10s / 20s backoff, 5-minute timeout per install, ~10-minute total budget); the old cache is retained meanwhile, and only after it ultimately fails is a message shown that lets the user click Connect to retry.

---

## [1.24.0] - 2026-12-22

### Added
- **Keyboard navigation shortcuts in the session UI**: when the message panel or input box is focused, `Alt+J` / `Alt+K` jump to the next / previous user or Agent message card (matching Messages in the outline); only when the message panel is focused and focus is not in an input control, `J` / `K` scroll down / up by one line. `Alt+J` / `Alt+K` can be rebound or disabled in Settings → Shortcuts.
- **New Session tabs can be dragged into groups**: draft tabs can be dragged into a group and displayed inside it, and keep the same group membership after the first message creates the session; they can also be dragged out of a group back to the ungrouped area.
- **Right-click creation inside a group automatically joins the same group**: when right-clicking a tab inside a group and choosing **New Session to the Right** / **New Session in This Folder** / **Duplicate**, the new draft or duplicated session automatically joins the source tab's group.
- **Claude supports switching providers mid-session**: when selecting another provider (including switching back to Agent default) from the model menu, the agent's capabilities are checked — Claude re-resumes on the original session to the target provider route, without creating a new session or losing context; unsupported agents such as Codex continue to use the "new session + copy context" confirmation flow.
- **Right sidebar mode menu and Files file tree**: the right sidebar action button in the title bar now shows the current mode's icon with a small bottom-right triangle marker close to the icon; left-click toggles the current mode, and the right-click menu switches between **Outline / Details / Files** (both menu items and the button carry the corresponding icons); removed the old in-bar Outline / Details segmented tabs and the Outline's Pin to right side/dropdown forms, unifying all modes into a persistent right sidebar; triggering **Open in details** from the message panel automatically switches to Details mode; Files mode lazily loads a file tree for the directory selected in the current session/draft (directories first, expandable, refreshable), clicking a file opens it in the IDE, and the context menu supports Open / Add Reference (add a reference to the input box) / Open Containing Folder / Copy Path; Outline / Details / Files each store their own panel width.
- **Details supports all cards and a Pin list**: all record types in the message panel can be inspected via **Open in details**; Details card headers offer **Pin / Unpin**, and pinned cards are ordered by pin time descending and persisted per session; a card temporarily activated via Open in details that is not pinned is shown at the top with a highlight border, while already pinned cards highlight in place without reordering, and unpinning removes them from Details.
- **Details card max height setting**: Settings → Appearance adds **Details card max height (px)** (default 600, 0 = unlimited); overly tall cards scroll inside the card with a fixed header.

### Fixed
- **Model reset to the global default sonnet / configuration lost after restoring a session**: the most recent model, mode, Effort, and toggles are now persisted per session and reapplied after `session/load`, `session/resume`, and automatic reconnects, preventing the Claude adapter from overriding the session's selected model with the `model` from the user's `~/.claude/settings.json`; these settings are also migrated and restored when switching providers within the same session.
- **Switching providers mid-session in Claude reported "Session id is already owned by another agent connection."**: before `session/resume` in the same session, switching providers now migrates the connection ownership of that sessionId from the old connection to the target connection (rolling back on failure), so the target connection's updates/requests are no longer blocked by the ownership check.

---

## [1.23.3] - 2026-12-17

### Fixed
- **Other tabs stayed in the "not loaded" state after Restore Sessions**: the snapshot rewrite triggered when opening the focused session wiped not-yet-loaded restore entries from `openSessions`, and the background restore queue then mistakenly treated them as "closed by the user" and skipped them all; a separate `restoreQueue` now drives background loading, and `saveOpenSessions` merges pending restore entries back into the snapshot in their original order until they finish loading, fail, or the user closes the tab.
- **Fast wheel scrolling lagged behind the mouse in long sessions (many message cards) / became more noticeable after rendering jank**: unfocused cards no longer read inner scroll area layout on every wheel event; panel wheel scrolling is coalesced into frame writes; stuck-to-bottom checks / diagnostic re-layout in `scroll` events are coalesced to once per frame; pinned user messages in scroll frames now use binary search for records near the boundary instead of an O(all user messages) `offsetTop` scan; outline and left rail scroll callbacks are also deduplicated per frame.

### Changed
- **Default layout of the left VAC sidebar on first install**: Dashboard and Agents are collapsed by default, while Chat is expanded by default (`package.json` view `visibility: collapsed / visible`).
- **Settings panel Agent default models / Model providers order and explanations**: Agent default models moved above Model providers, with descriptions and the model editor noting that its requests are based on the Base URL configured in the Agent tool itself (not Model providers).
- **Settings panel supports English/Chinese switching (English default)**: General adds Language (English / 中文); setting labels, descriptions, options, sub-editors, scope notes, and shortcut hints are all wired into the shared dictionary (`src/ui/chat/uiLanguage.ts` + `client/i18n.ts`), and switching takes effect with an immediate redraw and persists to global UI preferences.

---

## [1.23.2] - 2026-12-17

### Fixed
- **UI jank in long sessions**: collapsed tool card bodies and finalized reasoning block bodies are now lazily built on demand (DOM and markdown rendering are only created/requested on expansion), and finalized streaming reasoning releases its body DOM once collapsed; hydrating / scrolling / streaming updates in long sessions no longer pay rendering and markdown round-trip costs for hidden content.
- **Sub-agent permission requests had nowhere to be approved, hanging the task**: 500-record window trimming no longer evicts `pending` permission / form records (previously, in long sessions or with many sub-agents, pending permission cards could be trimmed, causing the floating approval drawer to disappear while the agent was still waiting for an answer); after restore, the approval drawer and record rows are always visible.
- **Agent map panel detail area too small / not resizable**: the panel's default height is increased and the detail area has its own minimum height; added a list/detail splitter (drag to adjust detail height), plus right-edge (width) and top-edge (height) drag resizing, with size state saved per current session (restored when switching sessions/reopening); snapshot refreshes now reuse row nodes, preserving scroll position and reducing rebuilds.
- **After restarting the IDE, Restore Sessions needed each tab clicked to finish initializing**: after clicking Restore, the last focused session loads first and the remaining sessions to restore load automatically in order in the background (without stealing focus); once loaded, each replaces its local pending-restore tab, and if the user clicks a loading tab midway, it is focused when loading completes.
- **Custom models in Agent default models under Codex warned about missing model metadata**: Codex's custom `model_catalog_json` completely replaces the built-in model catalog; VAC now passes `vac.customModels` (and provider models) to the Codex adapter via `CODEX_ACP_EXTRA_MODELS`, merging them into the effective model catalog before starting app-server (the user's `config.toml` `model_catalog_json` or the built-in catalog), filling in model metadata for missing models and avoiding the `Model metadata ... not found. Defaulting to fallback metadata` warning, so all models in Agent default models can be used directly.

---

## [1.23.1] - 2026-12-16

### Fixed
- **After switching to an agent with no recorded snapshot yet, such as Codex, all bottom bar mode/model selectors disappeared**: the draft page's config option snapshot now falls back to the derived provider connection snapshot of the same base agent when an exact entry is missing, and imports the pre-upgrade `draft-options.json` from the old extension ID's globalStorage; when **a fresh environment has no historical snapshot at all**, it probes the agent's config options via a temporary `session/new` → `session/delete` (not keeping an empty session), and once received automatically refreshes the open draft page's input card, so the bottom bar no longer degrades to just `+`, `/`, and the send button.

---

## [1.23.0] - 2026-12-16

### Changed
- **Input bar bottom row adapts on a single line**: bottom bar selectors no longer wrap into ragged two-line layouts; the model / sub-agent / Agents / config selectors now shrink within the remaining width and truncate with an ellipsis (hover `title` still shows the full name), while `+`, `/`, the context ring, and the send button stay fixed in place.

### Fixed
- **Clicking the Agents badge did nothing**: when clicking the icon or text inside the badge, opening the panel rebuilt the badge's child nodes, detaching the click target from the button, and the outside-click close check immediately closed the newly opened panel; badge clicks no longer trigger the outside-close check.
- **Session turned idle early when sub-agents were still running after the main turn ended**: sub-agents (running or waiting for action in the Agent map) now also count toward the session's busy state; when the main agent's turn ends but sub-agents are still running, the tab dot stays blue/busy and its tooltip shows `N sub-agent(s) running`, instead of showing a gray Idle / Turn in progress.

---

## [1.22.3] - 2026-12-16

### Changed
- **Input bar bottom row layout polish**: all bottom bar controls are unified at 26px height, 4px radius, and the same border/background/font size (`+`, `/`, the config selectors, the Agents badge, the context ring, and the send button); left-side tools and selectors can wrap while the context ring and send button stay pinned to the right; the default `Sub Agent` state is compacted to an icon + `Main` (full explanation in the hover tooltip), and long selector labels truncate uniformly while keeping the full `title`.
- **Agents badge style unified**: the plain-text `0 Agents`-style button is now a pill with an icon/border/background matching the selectors; it shows the total sub-agent count (singular shows `1 Agent`), and when sub-agents are running the icon highlights and the `title` states the total and running counts.

### Fixed
- **Overlong permission request titles made approval buttons unclickable**: when the permission drawer's title (the full command) was too long, it pushed content outside the drawer and viewport, shoving the answer buttons out of view. The title area now scrolls within the drawer's height limit, while buttons and hints stay fixed at the bottom and always visible.
- **Overlong confirmation popover text pushed buttons out of the viewport**: in-panel popovers (`#popover`) such as delete-session confirmation and switch-provider confirmation had no height limit when showing full session titles / model names / explanations, and long text pushed the Cancel / Confirm buttons off screen. Popovers are now constrained to the viewport, with the body scrolling internally and action buttons fixed and visible (overlong permission option buttons are likewise constrained to the container width and allowed to wrap).

---

## [1.22.2] - 2026-12-15

### Fixed
- **Wheel scrolling was pulled back to the bottom in streaming sessions**: after switching back to a bottom-stuck session or restoring a middle reading position, scrolling the message panel with the wheel afterward did not clear the pending "re-stick to bottom / realign" intent waiting for markdown backfill, so the viewport was written back to the bottom after each scroll (appearing as a brief flash and inability to scroll). The wheel now immediately abandons the pending settle intent once it actually moves the panel.

---

## [1.22.1] - 2026-12-15

### Added
- **Input bar sub-agent model selector (Claude Code)**: a new "Sub Agent" dropdown appears to the right of the bottom bar's main model selector, with the button showing the current sub-agent model (hover tooltip `Sub Agent: <full model name>`); options are "Same as main" to follow the main model, or a choice from the current connection's model list (built-in/custom models for Agent default, or the current provider's models, with the same ordering and alias rules as the main model selector). The draft page's choice takes effect when the first message creates the session; existing sessions can switch at any time, taking effect automatically after the running turn ends.

### Changed
- **`Alt+I` cycles focus between the input box and message panel**: when focus is in the input box, `Alt+I` moves to the message panel, and from elsewhere `Alt+I` returns to the input box; the shortcut setting description is updated to "Focus the input or messages".

### Fixed
- **Scroll position of the message panel was reset to this turn's user message when switching to a long session**: during session-switch hydration, markdown had not yet backfilled, so the bottom-stuck/scroll position written based on compressed height was clamped; after markdown expanded asynchronously, the viewport stopped at the old bottom (near this turn's user message) and was written back to the session scroll memory by repeated focus, reproducing this every time the user switched back. The intent to restore the bottom-stuck/middle position now survives markdown backfill and realigns, and repeated focus no longer overwrites the saved position before the restore settles.

---

## [1.22.0] - 2026-12-08

### Added
- **Directory drawer supports favorite directories**: a new "Favorites" group appears (above "Recently used"); the star on history rows toggles favorite on/off with one click, and the solid star on the right of favorite rows removes it. Favorites are saved per workspace and deduplicated by directory identity.
- **Switch providers within a session**: started sessions can select models from other compatible providers in the model menu; after confirmation, a new session is opened on the target provider connection (same cwd / extra roots), by default passing the most recent few turns as handoff context (can be unchecked), and the source session is kept.
- **User message card max height**: Settings → Appearance adds "User message max height (px)"; overly long user messages scroll inside the card (default 360px, 0 = unlimited, also never exceeding 50% of the panel height).

### Changed
- **Input bar model selector**: max width tightened to 160px, so long model names no longer stretch the input bar; when truncated with an ellipsis, hovering the button shows the full model name (and the option's description).

### Fixed
- **User message card wheel scrolling and focus**: the scrollbar inside long message cards previously did not receive the wheel (the gate assigned all vertical scroll to the record area). It now uses the same click-to-focus logic as tool cards: when unfocused, the wheel scrolls the record area normally; clicking into a bubble scrolls only the card, and clicking again hands scrolling back; also fixed clicks on body text (inline elements) being misclassified as "clicked the scrollbar" and failing to focus.
- **After switching providers, the "Agent default" group in the model menu only had "Continue on Agent default"**: it now shows the base agent's complete model list + global custom models.
- **Model button on the New Session draft page incorrectly showed "(GS) model name"**: the previous session's `providerId` / `providerName` are now cleared when switching to the draft page, so the display matches the routing.

---

## [1.21.5] - 2026-12-06

### Added
- **Search box in the `/` command popover**: after opening the list with the `/` button below the input box, commands can be filtered at the top of the popover, making it faster to locate commands when there are many; name matches rank before description matches, and the first match is selected automatically.

### Changed
- **Selecting a command now inserts at the cursor**: the input box is no longer cleared; when there is text or a selection, `/command ` is inserted only at the current position, preserving content on both sides.

### Fixed
- **File links in chat respect editor associations**: `openFile` now uses `vscode.open`, so `workbench.editorAssociations` (such as MPE's Preview) take effect, instead of being forced open in the text editor.

---

## [1.21.4] - 2026-12-05

### Fixed
- Fixed **the editor-area VAC Chat panel disappearing after Reload Window or closing and reopening the IDE**: registered a `WebviewPanelSerializer` for `vac-chat-editor` (and added the `onWebviewPanel` activation event), so after a window reload the editor-area panel is restored together with the previous session tabs.
- Fixed **an extra empty session appearing automatically after connecting (instead of the New Session draft page)**: the panel no longer proactively calls `session/new` when connecting, instead staying on the client draft page and only creating a session on the first message. This also avoids leaving empty sessions in the agent's history and prevents the restore snapshot on the next reload from bringing that empty tab back.

---

## [1.21.3] - 2026-12-05

### Added
- **Tool card status icon has a hover tooltip**: hovering the status dot in the card header (`◷` waiting / `◐` running / `✓` completed / `✗` failed) shows the corresponding status text (Running / Completed, etc.), updating with the state while running.

### Fixed
- Fixed **under tab groups, the new tab jumped to a different position after New Session sent its first message**: the new session's placeholder was previously computed by logical order (`tabModels`) while visual order was written separately in `tabGroups.layout`, and the two could diverge; when the grouped section, another panel, or the layout was rebuilt it reordered by logical order, moving the new tab away from where the draft was (appearing to jump after the grouped section / to the start of the ungrouped area). The insertion point is now computed from the **actual rendered strip order** (expanding grouped sections by member), and written to both `tabOrder` and `layout`; it falls back to logical order when the strip has not yet rendered the draft.

---

## [1.21.2] - 2026-12-03

### Added
- **Right-click a file path link to copy the path**: right-clicking local file links in conversation body text, file reference chips in user bubbles, or file locations in tool cards now adds **Copy path** to the menu; when a line number is present it copies `path:line` or `path:line-endLine` (matching where clicking navigates).

### Fixed
- Fixed **clicking text containing a link made the whole message card jump upward**: pressing a link gave it focus, the browser immediately scrolled it into view, and the body's `content-visibility` flipped from `auto` to `visible` via `:focus-within`, so when the height changed surrounding text was squeezed along with it. Pressing a link no longer focuses it (left mouse button; keyboard Tab and Enter are unaffected). Links / file chips in the pinned floating card are also no longer mistaken for "clicking the card" and jumping back to the original message.
- Fixed **the directory filter in the session history drawer not appearing when there is only one directory, leaving "All folders" unselectable**: the draft page (New Session) history list often has only one directory candidate, and the old condition hid the entire filter chip, leaving users with no way to open the directory menu. The chip is now shown whenever there is a candidate (hidden only when there are none).

---

## [1.21.1] - 2026-12-03

### Changed
- **The `/` command list now uses a compact Claude-like display**: arranged under **Commands / Skills** group headings, with each row showing "icon + command name + single-line truncated description"; command names are bold and descriptions use the secondary color for quick scanning. Entries are grouped under Skills when the adapter provides the `_meta` skill marker.
- **Tab groups and ungrouped tabs can be interleaved**: added mixed ordering (`UiPrefs.tabGroups.layout`), so group icons can be dragged between two ungrouped tabs, and ungrouped tabs can be dragged between two groups.

### Fixed
- Fixed **context menu submenus (Group / Color) disappearing when the mouse moved in, leaving no time to click**: submenu items previously also carried "hovering away collapses the submenu" logic, so the submenu closed itself as soon as the mouse entered an item. Now only root menu items collapse the submenu.
- Fixed **the active tab highlight inside a group mixing in the theme blue**: the 2px top accent line previously still used `tab-activeBorderTop`; now the entire outline (top/left/right) uses the group's color.
- Fixed **inaccurate insertion line position when dragging tabs**: switched to a floating insertion line shared across the whole tab bar, drawn at the actual pointer position — when dragging before a group icon the line is on the icon's left side, and gaps between groups are recognized correctly; when dragging across groups, the entire target group also stays highlighted.

---

## [1.21.0] - 2026-12-03

### Added
- **Search in the directory address bar and session history drawer supports ignoring separators and in-order subsequence matching**: typing `deskbox` matches `desk-box` (same for `_`, `.`, and spaces, in both directions); typing `deehar` matches `Deepseek-harness`. Both lists share the same matching rules.
- **"New Session in This Folder" also inherits the source session's Agent type**: when right-clicking a session tab to create a draft in that directory, the draft is created with the original session's agent in addition to the directory (the Agent icon in the address bar can still be switched afterward).
- **Session tab groups (group mode)**: tabs are displayed as grouped segments — ungrouped tabs come first, followed by each group in order, and each group icon carries the group name abbreviation and group color. The tab context menu's top-level **Group** menu lets you create a new group, move to an existing group, or remove from the group; clicking a group icon collapses/expands its members; right-clicking a group icon lets you rename it, change its color in the **Color** submenu (with color swatches), or delete the group (members return to ungrouped, optionally closing the sessions inside). Group icons can be dragged to reorder; tabs can be dragged into other groups or out to become ungrouped. Group definitions, membership, and collapse state are persisted with the current workspace and survive reloads.
- **Right-click Markdown links in the record area to copy the address**: right-clicking a hyperlink in conversation body text now adds **Copy link address** to the menu.

### Changed
- **The default Agent button on the right side of the tab bar now uses the same style as the session directory bar**: it has a filled rounded block showing the brand icon + dropdown triangle (without the Agent tool name), with an outline highlight when the menu is open, making it clear that it is a switchable dropdown.
- **The context ring in the input box supports hover and click**: hovering shows the context panel and moving away closes it; clicking pins the panel (moving away does not close it), and clicking the ring again, clicking outside the panel, or pressing Esc closes it. Clicking gives the ring a pulsing feedback ring, and while the panel is open the ring keeps its background color as a visible cue that "it is clickable and has been clicked".
- **Tab dragging now gives "in-bar-only feedback"**: dragging no longer shows a floating tab following the mouse, instead dimming the source tab + showing an insertion line / target group highlight.
- **Added separators to the tab context menu** for easier navigation when there are many items; group-related items are collected into a submenu.

### Fixed
- Fixed **the panel showing "X is ready" after clicking "Restore N sessions" before sessions finished restoring**: during restore the status card now shows "Restoring N sessions…" with a spinner, returning to ready only after the host finishes (or fails).
- Fixed **clicking items in the command list opened by the `/` button did nothing**: hover highlighting previously rebuilt the entire list, detaching the row about to be clicked from the DOM so the click never dispatched. Hover now only toggles the `active` style, and clicking properly inserts `/command ` into the input box.
- Fixed **clicking the `/` button again could not collapse the command list**: the button is now a toggle (clicking again when the list is open collapses it).

---

## [1.20.0] - 2026-11-29

### Added
- **Provider-grouped custom models (Model providers)**: Advanced → **Model providers** in the Settings panel lets you configure `baseUrl` / API key (plaintext or env var name) / extra headers and env per provider, with each provider having its own model list. Provider values are stored in the cross-IDE `~/.vac/config.json` (not written to settings.json; the file is written with 0600 permissions); **the provider is selected and locked when the session is created**, so create a new session to switch providers afterward.
  - Claude uses the `anthropic` provider: routing is delivered through both process env and `_meta.claudeCode.options.settings.env`, which overrides old routing in the user's `~/.claude/settings.json`.
  - Codex uses the `openai` (Responses API) provider: one agent process per provider (`CODEX_CONFIG` + `MODEL_PROVIDER`), with the key kept only in the environment variable pointed to by `env_key`, never in process arguments or logs.
  - The draft page's model dropdown groups by provider (selecting a provider's model selects that provider); existing sessions only list models from their own provider, with built-in models no longer mixed in.
  - Opening a session from the history list / Agents tree / command palette automatically routes back to its original provider connection; if the provider has been deleted, it falls back to the agent's default route.
- The former `vac.customModels` is renamed to **Agent default models** in the Settings panel: it is the models in the "Agent default" group, with behavior identical to before.
- **Switch Agent directly on the draft page**: on the New Session page, clicking the Agent icon to the left of the address bar opens an Agent list for direct switching (affecting only this draft, not changing the global default Agent). Its clickable state is clearly indicated — the icon is not dimmed and has a dropdown triangle on the right, with a background and outline on hover; once the session has started the icon is not clickable, and the hover tooltip states "the agent is locked when the session is created; create a new session to change agents".
- **Models from different providers are shown in separate sections in the model dropdown**: one section per provider, with a name + protocol label and separators, and indented model rows; **"Agent default" comes first** (the agent's own models are the default path, while providers are additional options). **Existing sessions' model menus use the same layout as the draft page**: provider sessions list only that provider's section, while Agent default sessions list the agent's candidates + custom models from Settings; when there are no candidates, a message is shown instead of an empty box.
- The model selector button displays **"(provider) model name"** (e.g. `(Deepseek) deepseek-v4-flash`); Agent default models still display by the original rules (alias / agent name).
- **The API key input in Model providers now has an "eye" toggle** to temporarily reveal it in plaintext.
- **Form (AskUserQuestion) option preview now matches Claude Code**: the preview panel only appears for "single-select where at least one option has a preview" — arranged side by side (options / preview) when the panel is wide enough (≥576px), or stacked when narrow; the preview follows the **highlighted row** (defaults to the first item, switches on hover or keyboard focus; rows without a preview show "No preview for this option"). Multi-select no longer shows a preview (same as Claude Code).
- **One provider configuration can serve both Claude and Codex**: the card adds optional **Anthropic base URL** / **OpenAI base URL** — a single gateway often provides both compatible endpoints, so filling in the other protocol's address lets both share the same id, key, and model table (Claude uses the anthropic endpoint, Codex uses the openai endpoint). The provider's label in the model menu shows `ANTHROPIC + OPENAI`.

### Fixed
- Fixed **the Model providers panel getting stuck on "Saving…" after clicking Done / closing and being unable to close**: the write acknowledgement and the values collected from the UI differed only in key order (and also returned fields like `apiKey`), so they were judged as "still changed" and resubmitted repeatedly. Comparison is now key-order independent; when the host discards invalid entries, a hint is shown below the panel instead of repeatedly resending the same values.
- Fixed **newly configured providers not appearing in the draft page model menu**: after saving a provider, open draft pages now immediately refetch candidates. In addition, the draft page menu lists **inapplicable** providers with the reason (`openai` providers can only be used by Codex, `anthropic` only by Claude, and providers with no models yet prompt you to add models), instead of silently disappearing.
- Fixed the Model providers card dropping manually written `headers` / `env` in `~/.vac/config.json` when only editing the name/address/key.
- Fixed **configuring the same provider twice (one anthropic, one openai) only saved one**: provider uniqueness is now determined by "id + protocol" — the same id can have both an `anthropic` and an `openai` configuration (two endpoints of the same gateway), and routing picks the matching one by agent protocol; the same id with the same protocol still counts as a duplicate (the first is kept), with the reason shown on save.
- Fixed **the model button in provider sessions showing an alias from another group** (e.g. with a provider model `deepseek-v4-pro` configured, the button showed `[fable] deepseek-v4-pro`): models in provider sessions now **always** display as "(provider) model name" (using the id when no display name is available), no longer falling back to aliases from the Agent default custom model group.
- Fixed **the Model providers UI suddenly refreshing during editing and overwriting earlier configuration**: the card is no longer rebuilt when a save acknowledgement arrives (which would wipe out a just-opened Add provider / Add model form and any text being typed); when the host discards invalid entries, a hint below the panel says "some entries were not saved", and the same values are not resent repeatedly.
- Fixed **session history listing the wrong agent after switching Claude / Codex**: the history drawer now requests the list for **the agent shown in the address bar** (previously no agent was passed, so the host fell back to the agent of the "last focused session", meaning selecting Claude on the draft page listed Codex sessions); the Agent icon in the address bar and the history drawer title icon now stay in sync.

---

## [1.19.3] - 2026-11-27

### Added
- Chat panel adds fixed function keys (no configuration required): **F2** renames the current session, **F3** toggles the session history, **F4** toggles the directory address bar; press again to collapse. When the transcript search bar is open, F3 still means "next match".

### Changed
- Removed the **New Conversation** and **Attach File to Prompt** buttons from the chat view title bar: create sessions via the tab bar's `+` or context menu; files can still be referenced via drag-and-drop / paste (both commands remain in the Command Palette).

### Fixed
- Fixed **session tab context menu / rename overlay / default Agent dropdown being closed by auto-follow scrolling** during streaming output in chat history: auto-scrolling of the transcript area (including inside tool cards) no longer closes these fixed-position overlays; user scrolling elsewhere still closes them.

## [1.19.2] - 2026-11-23

### Changed
- The chat panel's **session directory address bar** is now a colored, rounded pill, visually separating the directory path from the icon buttons on either side (darker on hover / when open; in empty state it still shows as a non-clickable description); the opened directory list is fully aligned with the pill's left/right edges and width.

### Fixed
- Fixed **Tail / auto-expand / Times toggle buttons having no background feedback on hover** (off-state style had the same specificity as `:hover` and came later, overriding the hover color); all three icons now match the other address-bar buttons, with a hover background in off state and the accent-colored border in on state.
- Fixed **the earliest user message disappearing when reopening a long session**: the panel's in-memory record was capped at 500 entries per session, and previously evicted from the head, so the first thing trimmed was the initial user message (and early tool cards), while the reply right after it remained — users saw "first question vanished". Trimming now evicts the oldest process records (tool cards / thinking / hints, etc.) first, keeping `user` / `assistant` messages until last (only trimming from the head when messages alone exceed the limit); memory cap unchanged. Affected open sessions can be reopened once from history to restore missing content via `session/load` replay.

## [1.19.1] - 2026-11-22

### Added
- **Session Agent identity**: tab tooltips show the brand icon before the SessionId; the directory address bar shows the current Agent inline on the left; the history drawer title row shows only the current Agent's icon (name in tooltip); sidebar Agents tree root uses the same brand icon (Claude / Codex / generic). Tabs themselves get no icon to avoid lengthening each tab.

### Changed
- Removed the **Agent dropdown bar** at the top-left of the chat panel (the full-width dropdown that appeared when multiple agents have sessions): it only "focused the last session of that agent", duplicating clicking a tab directly; switching the default Agent still uses the icon on the right side of the tab bar.

### Fixed
- Fixed **new session input card missing model / reasoning effort / mode selectors and slash commands** on multi-window or first use of a new agent: the draft page's options snapshot is now stored in `<globalStorage>/draft-options.json` (readable across windows, no longer relying on per-window cached `globalState`), and open drafts are notified to reload when the snapshot updates.

## [1.19.0] - 2026-11-21

### Added
- Added `vac.defaultAgent`: the agent the config panel connects to by default when there is no session (Settings → General → **Default agent**); when empty or the configured agent has been removed, falls back to the first item in `vac.agents`.
- Added a **default Agent icon** on the right side of the session tab bar (Claude / Codex brand icon, left of the settings gear): click the dropdown to switch the default Agent; new drafts/sessions are created per this setting, and unsent drafts also follow switches.
- **Codex experience alignment**: the empty-state status card and connect button now use the current agent's name (e.g. "Connect Codex CLI"), no longer hardcoded to Claude Code.
- **Codex custom models**: the `zouv/codex-acp` fork supports `_meta.extraModels`; `vac.customModels` now appears in Codex's model menu and default model candidates; the official Codex package still uses its own `config.toml`.
- Dashboard adds `vac.dashboard.codexSessionsDir`: can override the Codex rollout directory (default `$CODEX_HOME/sessions` or `~/.codex/sessions`); the empty-state hint also points out both Claude / Codex directory settings.
- Dashboard pricing table adds common Codex / OpenAI models (`gpt-5-codex`, `gpt-5.1-codex`, `o3`, `o4-mini`, etc.); unknown models are still clearly marked as unpriced.
- Context Tip falls back to the session's current model name when the agent doesn't provide `_meta["_claude/model"]` (also visible for Codex).

### Changed
- **Codex default adapter switched to `github:zouv/codex-acp#main`**: the fork's `main` tracks upstream `agentclientprotocol/codex-acp`, retaining project customizations only where upstream doesn't support them; old `@zed-industries/codex-acp` and the official npm package will prompt one-click migration on activation.
- **Claude adapter fork synced to upstream 0.109.0**: cross-compaction full history replay now uses the upstream implementation (`readHistoryAcrossCompactions`), and the fork keeps only `_meta.extraModels`, `_meta["_claude/usage"]` and `_meta["vac/agentMap"]` customizations still missing upstream; `prepare` is retained to support `npx github:` installation.
- `vac.agents` ordering no longer forces Claude to the front; the default agent follows the configured order (the default config itself still puts Claude Code first).
- Default agent differences continue to be consolidated in `AgentProfile`: new `messageFork` / `customModels` capability bits are delivered with `SessionMeta`.

### Fixed
- Dropdowns in the settings panel no longer misalign left/right due to varying selected text widths: each row is now a "text column + fixed 160px value column", with all controls sharing the same right edge; sub-item indentation only applies to the text column, and narrow panels stack vertically automatically.
- Codex also supports message-level **Fork from here / Rewind to here**: upstream `codex-acp`'s `session/fork` recognizes `_meta.jetbrains.air.fork` (no client opt-in). `AgentProfile.messageFork` remains as the capability bit; generic agents still prompt unsupported when clicked, and the host also rejects their messageId fork / rewind.
- The `/compact` button only shows when the current session actually offers the `compact` command, avoiding sending `/compact` as a normal message to agents that don't recognize it.

## [1.18.0] - 2026-11-19

### Added
- Settings → Appearance adds **History list width (px)**: width of the session history drawer, default 600, adjustable 320–1200; shrinks automatically when the panel is narrower. (Appearance also now includes **Recently used directories** and **Sessions in history list**.)
- The session history directory filter menu sorts alphabetically by **directory name** (`Unknown folder` always last).
- When the directory filter is not the current session's directory, a **restore** button (left-pointing return arrow) appears on the right of the chip; clicking returns to the current directory.

### Changed
- New session directory drawer: when search has results but doesn't include the exact directory typed (e.g. typing `/old` yields only `/old/project`), **Use this directory** is also shown, without needing to clear the search first.
- Settings → Custom models drag handle is now the standard **2 × 3 dot** icon (previously a single-column braille dot grid); drag and keyboard ↑/↓ sorting unchanged.

### Fixed
- Fixed the model selection list on a new session (draft page) still showing old candidates after configuring custom models: the draft page now supplements custom models just configured but not yet in the snapshot (new sessions already inject them via `_meta.extraModels` at creation); default model candidates in the settings panel are also supplemented.

## [1.17.0] - 2026-11-17

### Added
- Session tab context menu adds **Open working directory**: opens the session's working directory in the system file manager (grayed out for sessions without cwd).
- Transcript search (**Ctrl/Cmd+F**): searches only message card content; Enter / Shift+Enter or ↑ / ↓ jumps between matches, scrolling the match into view and highlighting it. By default searches only conversation body (user / assistant / reasoning / plan / notification / compact); checking **All cards** also searches tool cards and command output; the checked state is saved and reused by new sessions.
- Image zoom context menu adds **Copy image**: writes the current image (normalized to PNG) to the system clipboard; supports keyboard/mouse context menu.

### Changed
- Opening the working directory drawer or session history list auto-focuses the search box so you can type to filter directly.
- The slash command list in the input box truncates the command token at the **first space**: text after the cursor's space no longer participates in filtering, and no longer makes the list disappear unexpectedly; selecting a command replaces only the command token, keeping the rest of the line.

### Fixed
- Fixed tabs jumping back to the end when sending the first message to create a session after manually dragging the **New Session** tab; new sessions now inherit the draft's original position.
- Fixed the first message of a new Session keeping only the file reference and **losing the line range**: references accumulated on the draft page now carry the same `name` / `lineStart` / `lineEnd` as subsequent `attachPath`.
- Fixed right-click doing nothing on the image zoom overlay: the custom context menu was previously covered by the image overlay (z-index 60 < 90); it is now above all panel overlays.

## [1.16.2] - 2026-11-13

### Fixed
- Fixed a pile of `Sub-agent · unnamed` / Idle cards at the bottom of the transcript when reopening a long session: the sub-agent status scan at the end of replay no longer recreates cards already evicted by the 500-record window; sub-agents actually still running are restored with their original announced titles.

## [1.16.1] - 2026-11-13

### Fixed
- Fixed the settings panel writing `vac.*` config with keys duplicated with the section prefix (e.g. `vac.vac.autoAddWorkspaceFolders`) causing "not a registered configuration"; `inspect` / `update` / clear layers now uniformly use relative keys, fixing existing settings such as `vac.autoConnectOnOpen` as well.

## [1.16.0] - 2026-11-13

### Added
- Added command **VAC: Reload Chat Webview**: when webview renderer crash causes Chat panel gray/blank screen, rebuilds only the chat webview document without restarting the extension host or killing agent processes; running turns and transcripts are unaffected (the panel fully restores from host state). Also appears in the Chat view title bar `...` menu.
- Added setting **`vac.autoAddWorkspaceFolders`** (off by default): in multi-root workspaces, new sessions automatically add other workspace folders to `additionalDirectories` (shown on the draft page as removable chips), same effect as `+ → Workspace directories`.

### Changed
- Settings panel → Advanced → Custom models: removed the per-row up/down buttons on the right (the left drag handle already covers mouse sorting); the drag handle is now focusable, and keyboard users can still reorder with ↑ / ↓.
- Input card `+` → **Files or folders** now splits into two levels: **Add files… / Add folders…**; directory references carry a folder icon (Windows system dialogs cannot select files and directories together, hence the split).
- Default working directory for multi-root workspaces: when `vac.defaultWorkingDirectory` is empty, prefer the **workspace folder containing the active editor**, then the last-edited directory (when the editor-area chat panel is active `activeTextEditor` is empty, so this is the fallback), and only then the first folder.

### Fixed
- Fixed custom models appearing before built-in models in the model selector (e.g. `Default (recommended)` pushed to the end): built-in candidates stay in agent order first, and custom models are appended in `vac.customModels` setting order.

## [1.15.0] - 2026-11-12

### Added
- Session tab context menu adds **New Session to the Right**: creates a New Session (draft) using the default directory to the right of the current tab, without creating a session immediately.
- The context ring at the bottom-right of the input card is now clickable and opens a usage panel above the input box: big ring and remaining tokens, context growth curve (marking the turn where compaction occurred), current-turn token breakdown (cache read / cache write / input / output and cache hit rate), cost (this session / last turn / sub-agents), subscription quota progress bars (when reported by adapter); from the panel you can directly trigger `/compact` or open the usage dashboard.
- The context ring shows the latest model call's breakdown in two colors ("prompt / output") (output segment green, prompt segment uses the yellow / red warning color near the limit); hover tooltip and usage panel give the split numbers. The Tip panel also labels both "sum of all calls this turn" and "latest call" to avoid misreading repeated cache reads as context usage.

### Changed
- Session tab context menu's **New Session in This Folder** no longer creates a session directly: it only opens a New Session (draft) prefilled with that directory, and the session is created only when the first message is sent, consistent with the `+` path.
- New Session (draft) tabs can now be drag-reordered and are placed per the "new to the right of which tab" anchor; draft order is stored only within the current panel.
- With many tabs, a horizontal scrollbar no longer appears immediately: each tab's width is compressed first (title ellipsized), then title text hidden, then the close button hidden, and finally horizontal scrolling (like browser tabs).
- Settings panel Advanced group adds an Author info row (@zouv), alongside Version / Agent.

### Fixed
- Fixed the context usage Tip panel aligning to the whole input card and being too far from the ring: it now pops directly above the ring button (right edge aligned to the ring) and recalculates on window resize.
- Fixed `/` at the start of the first line not opening the command panel when the input box already has multiple lines: now only the first line is considered (no interruption when the cursor isn't on the first line), and selecting a command replaces only the first line, no longer discarding content below.

## [1.14.2] - 2026-11-11

### Changed
- Documentation system: synced vibe-coding-starter 2026-11-10.1 (check-docs / skills / hook / ARCH chapters / HANDOFF cleanup / README command table).
- When sending the first message of a new session, the input box immediately clears and shows the user message, no longer waiting for `session/new` to return or for mode/model/config to apply before refreshing the UI (config still lands before the first turn is sent; text typed is restored automatically if session creation fails).
- When directory dropdown search has no results, in addition to "Clear search" there is now "Use this directory": uses the path in the search box directly as the working directory of that session (or new draft).

### Fixed
- Fixed image/file references in the input box not clearing promptly after sending a message, only disappearing after the whole turn ended: now cleared when the prompt is actually sent (retained if sending fails).

## [1.14.1] - 2026-11-10

### Changed
- The "N Agents" badge in the message panel footer moved from far right to the right of the model selector, staying in the left cluster (no longer occupying its own spot next to the send area).

### Fixed
- Fixed clicking anywhere in a long message handing the scroll focus ring to an embedded Mermaid diagram in the body, so the wheel only scrolled that diagram: now only clicking the scroll area itself (including the diagram itself) focuses it; clicking the body or card title still scrolls the whole panel.
- Fixed toggling a Mermaid diagram between "diagram / source" graying out the entire chat panel (VS Code webview renderer native crash): before toggling, collapse the text selection inside the view about to be hidden; the diagram area and toolbar no longer participate in text selection (double-clicking blank toolbar area no longer enters word-selection path); and styles written by mermaid inside SVG now attach to a normal style element on the block, avoiding SVG stylesheet-related paths.
- Fixed Mermaid block Diagram / Source buttons jumping left/right between diagram and source views: now always right-aligned.
- The temporary container for Mermaid rendering no longer enters page layout (rendered in an offscreen stage); single diagrams get a timeout and size limit, falling back to source display when exceeded or failed.
- Fixed pending-to-restore (not yet loaded) session tabs being undraggable after an editor restart, and other tabs being unable to insert between them: pending tabs now share the same tab order list as loaded sessions, are draggable, and can serve as drop targets.

## [1.14.0] - 2026-11-09

### Added
- The right sidebar is no longer only for the outline; adds a **Details** mode: tool card headers add an "open details in sidebar" button, and the card context menu has **Open in details**. The details pane has independent width, scroll position, and expanded state, remembering the last viewed card per session; press Esc or switch back to Outline to return. Original cards in the message panel remain unchanged. This release covers tool cards (Bash / Read / Edit / diff / MCP / terminal); other record types will follow.
- Chat panel adds **Agent map**: footer shows the number of running sub-agents in the current session (`N Agents`); click to open the map panel. The panel lists all sub-agents dispatched in this session in parent-child hierarchy (name/description, status, runtime, token usage, model and cost); click a row for details (progress summary, last used tool, error reason); running sub-agents can be stopped from the panel.
- Sub-agent duration, tokens, and progress summary are provided by new extension fields in the Claude adapter (only sent when the client declares the capability); un-upgraded adapters still work, with these fields shown as "—".

### Changed
- Built-in Claude adapter baseline synced to upstream v0.101.0, retaining this project's two customizations: full transcript chain replay and client custom models.

## [1.13.1] - 2026-11-09

### Added
- Chat panel adds shortcut `Alt+T`: restore the last closed session (reverse most-recently-closed order; keeps the session's original directory and additional root directories, reloads history, and focuses).
- User message context menu adds **Rewind to here**: after confirmation, truncates the session to before this question (a new session replaces the current tab) and puts this question's original text back into the input box for editing and resending. File changes are not reverted; noted in the confirmation dialog.

### Fixed
- Fixed message panel sometimes failing to stick to the bottom when content streams quickly with Tail auto-follow enabled: now any content height increase (including Markdown fragment backfill, image decoding, diagram rendering, collapse/expand) pushes the viewport back to the bottom in the same frame; while Tail is on, browser scroll anchoring is also disabled to prevent third-party scroll position changes fighting with stick-to-bottom writes.

## [1.13.0] - 2026-11-09

### Added
- Chat panel adds shortcut `Alt+W`: close the current session tab (existing semantics preserved: discard draft, forget pending-restore tab, double-confirm running sessions, etc.).

### Changed
- Performance optimizations for long sessions and long replies: streaming replies now use incremental transport and rendering, no longer resending and re-parsing the full text as it grows; Markdown only parses the unfinished tail; session list, outline, and nav bar refreshes are computed on demand and coalesced, avoiding full work on every fragment.
- Tool cards for running commands (e.g. Bash) now append only new output instead of rebuilding the whole card on each output; text selection and scroll position inside the card are preserved.
- Opening long historical sessions renders the latest messages first, filling older content on demand, so switching and scrolling are no longer blocked by the whole segment.
- Session tab bar, when overflowing into horizontal scrolling, supports mouse wheel (vertical) to scroll tabs horizontally; horizontal trackpad gestures and boundary behavior stay native.

### Fixed
- Fixed switching tabs while a historical session with long history is still loading: tab highlight switched but the message panel stayed in the old session's loading state; switching now takes effect immediately and no longer steals focus after loading completes.
- Fixed the session tree retrying infinitely when session listing keeps failing, possibly restarting the agent repeatedly; now shows an error item and only re-fetches on retry or explicit refresh.
- Fixed when sidebar and editor area are both open, switching sessions on one side left the other side's session record stale, so its info didn't update and expected notifications were suppressed.
- Fixed sub-agent (Claude Code sub-session) usage, plan, title, mode updates overwriting the parent session; now only tool calls and message fragments are merged into the parent session.
- Fixed canceled or interrupted Task tool calls staying "running" and swallowing the nesting of all subsequent tool calls.
- Fixed thinking block staying "thinking" when a tool is called directly after Thinking, and duration including tool runtime.
- Fixed opening a historical session first closing the currently running session; now it doesn't replace a running one, and the old session is closed only after the new session opens successfully.
- Fixed file reads/writes possibly matching Source Control (SCM) diff view documents, causing the agent to read old versions or corrupt files on write; reads/writes now only target real disk files.
- Fixed the same historical session being replayed twice when opened twice quickly.
- Fixed when the connection is silently closed by the ACP SDK (e.g. single message too large or stream error) while the agent process is still running, UI still showing connected and unable to auto-recover.
- Fixed one stuck session control request (new/load/close/delete) blocking all subsequent session operations for that agent; control requests now have timeouts, and closing a session now closes locally first then best-effort notifies the agent.
- Restoring a historical session preserves its additional root directories (`additionalDirectories`), no longer silently losing them, and persists them to the session history cache.
- Fixed late permission/form requests still popping up after canceling a turn; such requests are now treated as canceled directly.
- Fixed auth error detection misjudging based on message matching, causing the same turn input to be sent twice; now only uses error codes.
- Launching agents on Windows now resolves commands explicitly (no longer via `shell: true`), avoiding `%VAR%` expansion in arguments and PATH inconsistencies between command lookup and the spawning subprocess.
- Fixed agent stderr split by data chunks garbling cross-chunk newlines and multi-byte characters.
- Released terminals no longer accumulate unboundedly (keep the most recent several, close older ones automatically).
- Fixed one permission click without receipt making all subsequent permission buttons in the panel fail and the agent hang; now tracked per request with timeout fallback.
- Fixed sent first message reappearing as a draft after webview reload.
- Fixed frontend local error prompts being silently dropped by the host, leaving the user with no feedback.
- Fixed Enter or Esc during IME composition (e.g. Chinese) incorrectly triggering submit/close.
- Fixed pasting content copied from Excel/Office being treated as an image attachment instead of text; when clipboard contains both, prefer text.
- Fixed default Alt shortcuts on macOS swallowing Option-composed characters (e.g. å, π) in the input box.
- Fixed pasted images/attachments being cleared prematurely when sending fails.

### Security
- Blocks UNC paths (`\\host\share`) and `file://` links with hostnames to avoid tricking clicks into SMB connections leaking NTLM credentials.
- Tightened frontend HTML sanitizer: only allows `data-*` attributes actually used by the renderer; permission/form click delegation only responds to real button elements.

## [1.12.0] - 2026-11-06

### Added
- Chat panel adds shortcuts: `Alt+A` / `Alt+E` jump to first/last message, `Alt+I` focuses input, `Alt+P` / `Alt+N` switch adjacent sessions. Settings panel adds a Shortcuts category to record, disable, and reset keys, with internal conflict warnings; shortcuts only work in the current Chat panel. Jumping to the top turns off the current session's Tail, jumping to the bottom turns it back on; macOS Option dead keys are reserved for text input and can be rebound in settings.
- Custom model settings support drag or keyboard reordering, synced to the model selector; when the model list is modified by another window, a conflict is prompted to avoid silent overwrite.
- Chat settings adds session history display limit; `0` means unlimited; the limit only affects the filtered display count, not deleting history.

### Changed
- Read file cards detect unlabeled code blocks based on the determined file type, supporting syntax highlighting with line numbers for C++, Markdown, etc.; other unknown types still show as plain text.

### Fixed
- Fixed black background blocks appearing line-by-line in code blocks inside Read etc. cards, while preserving code indentation and horizontal scrolling.

## [1.11.0] - 2026-11-05

### Added
- Chat panel supports Mermaid diagrams: `mermaid` code blocks in Markdown render as diagrams after streaming ends (diagram by default, switchable back to source); uses a slim Mermaid loaded on demand, supporting flowchart / sequence / class / state and other common diagrams, falling back to source when parsing fails.
- Markdown code blocks support syntax highlighting (TS / JS / Python / JSON / Bash / C# / Java / Go / Rust / SQL / YAML etc.), with unknown languages and oversized blocks kept as escaped source.
- Session history drawer and address-bar directory drawer add search boxes: filter by title / Session ID / directory, stacking with existing directory filter; the directory drawer's Browse entry remains always reachable.
- Right outline adds two tabs `Messages` / `Cards`: Cards lists all session records (messages, tool cards, thinking, plans, forms, etc.), showing type and tool name, click to locate; selection is remembered separately for Main/Side.
- Mermaid diagrams add panel max height (`min(60vh, 560px)`, scrolling inside the diagram when exceeded), proportional scaling to panel width, and an independent 50%–200% zoom button per diagram (10% steps, click the percentage to reset).
- With Tail on, the bottom of the message panel shows left/right L-shaped corner highlights + center fade gradient (corners kept at both ends, no solid line in the middle); disappears when off; not shown when the message area has no scrollbar, leaving the scrollbar width on the right.

### Changed
- Reset panel preferences also restores the outline tab to `Messages`.
- Directory drawer and session history dropdown max height changed to "remaining height from dropdown top to bottom of Chat panel", no longer fixed at `50vh`; recalculated on window resize.
- Mermaid library copied as a build asset to `dist/media/`, lazy-loaded only when a diagram first appears; CSP remains nonce-only, not opening extension resource origins.

### Fixed
- Fixed Tail auto-follow writes fighting with long-press dragging the message area's native scrollbar and the scrollbar lagging behind the mouse; during drag/middle-click gestures the viewport is no longer written back, and user scrolling is determined by actual displacement.
- Fixed middle-click or downward wheel at the bottom with no actual scrolling canceling Tail when Tail is on; no displacement no longer turns off Tail.

### Security
- Added `THIRD-PARTY-NOTICES.md` recording Mermaid (MIT) and highlight.js (BSD-3-Clause) licenses.

### Verification
- Webview client syntax check, lint / typecheck, and `sh check-docs.sh` pass.
- 183 unit tests (28 files), 395 client logic tests, 725 VS Code host tests pass (host uses 1.144.1; clipboard cases on 1.85 occasionally fail locally, unrelated to this code path).
- Headless Chromium verified Mermaid rendering, nonce external scripts, diagram max height/zoom, and computed CSS values for Tail's two corners/fade.
- Real-machine `npm run dev:host` acceptance items 259–266 not yet executed.

## [1.10.0] - 2026-11-04

### Added
- Added temporary **Side Chat**: type and send `/side` in the main session, or select text in the message area and right-click **Side Chat with Selection**, to ask a side question based on the current context in a separate side panel, while the main session's turn and focus remain independent.
- Side Chat inherits the agent model context from the moment it is opened via ACP `session/fork`; it does not replay visible history or copy the main session UI transcript. Agents that do not support fork get a clear message, and no lossy degraded empty session is created.
- Selections are appended as a Markdown quote to the corresponding Side input box, preserving existing drafts and not sending automatically. A single Side Chat panel supports multiple tabs; each open creates a new independent Side, tabs are distinguished by "source title · Side short id", and the top shows the full source and inheritance time, updating in sync when the parent session is renamed.
- Messages, tools, permissions, forms, and notifications in the main session and Side are isolated per session; background Side requests do not steal the current tab, and clicking a notification locates the corresponding Side. Side does not support recursive Side, regular fork, or creating/switching/resuming sessions. It is not a read-only sandbox: tools, file modifications, and terminal commands still have real side effects.
- After a Side tab is closed, this extension does not save or restore it, and makes a best-effort request for `session/delete`; closing the source session only cleans up its child Sides, and the panel is destroyed only when the last tab is closed. If delete is unsupported or the agent fails to delete, local cleanup still completes, but there is no guarantee that vendor disk transcripts or `session/list` are completely free of remnants.

### Fixed
- The Side Chat source banner appends the main session title after the full main session UUID; when there is no title, the UUID is still kept. Late-arriving titles and parent session renames sync in place without rebuilding the message area.
- Fixed an issue where Tail, Times, auto-expand, and outline toggles for the main session and Side overwrote each other or wrote back repeatedly. The main sidebar and the editor-area main panel continue to share state, while Side independently holds the four session states, defaults, and outline layout; truly global settings such as Markdown and expand type remain shared. Side no longer shows unavailable settings entries.

### Verification
- Webview client syntax check, lint / typecheck, and `sh check-docs.sh` passed; 177 unit tests (27 files) and 701 local VS Code host tests passed.
- Manual acceptance with a real agent / `npm run dev:host` has not been performed yet, including forking during streaming, multiple Sides each inheriting context, background permissions/forms and notification targeting, source-closing and delete capability boundaries, and multi-tab layout and light/dark themes; this round still needs to verify source titles, Main/Side toolbar isolation, main dual-surface sync, global setting sharing, and Side close/reload/Reset.

## [1.9.2] - 2026-11-03

### Fixed
- Fixed an issue where, with Tail off, "Jump to latest" only scrolled to the bottom without resuming tailing; clicking it now still follows new output and does not change the default Tail setting for new sessions. Also fixed Tail remaining attributed to the old session when drafting/closing a session, and reload restoring a mid-position that could overwrite other sessions' preferences.

### Verification
- lint / typecheck passed; 175 unit tests (27 files) passed; 657 local VS Code host tests passed.
- Full Chromium preview passed with no page errors; `sh check-docs.sh` passed.
- Real-device acceptance (`docs/03-acceptance-checklist.md` 257–258) has not been performed yet; refer to GitHub Actions for remote CI results.

## [1.9.1] - 2026-11-03

### Fixed
- Fixed vertical wheel scrolling getting stuck when the mouse hovers over a card's horizontal scrollbar or horizontal-only content; unfocused cards always scroll the message panel, while focused inner areas, pure horizontal/Shift scrolling, diagonal trackpad input, and Tail behavior remain independent. Also added middle-button nested-scroll protection, native scrollbar focus isolation, and a single vertical viewport for auto-expanded diffs.
- Fixed middle-click autoscroll being cut off by inner scroll areas when passing over unfocused long cards; it now keeps scrolling the message panel, while left-click-focused in-card scrolling and normal area scrolling remain unchanged.
- Fixed Tail auto-follow stopping from staying pinned to the bottom after browser layout scrolling or asynchronous height growth from streaming/tool Markdown; it now also keeps following when the input box or permission/form drawer grows taller, preventing the last message from being obscured by the bottom bar.
- When reopening a Claude history session where context compaction has occurred, replay now starts from the first real user prompt before compaction and includes the full history before and after compaction; the summary is shown as a separate "Compacted chat" collapsed entry instead of occupying the first entry or becoming a giant user bubble. Full-chain replay requires the new `claude-agent-acp` (pinned to the fork's `#main`; npm 10.8.2 has a GitFetcher bug with commit pins). Users with an explicit `vac.agents` receive a one-time update notice on activation. The old adapter has pre-read markers and a text-prefix fallback, and history list titles no longer pick up the summary.

### Verification
- lint / typecheck passed; 175 unit tests (27 files) passed; 650 local VS Code host tests passed.
- Full Chromium preview, horizontal wheel ten-step + native scrollbar click + diff viewport probes, and middle-button six-step probes passed with no page errors.
- Manual interaction with a real agent and remote CI results are not included in local verification; see GitHub Actions.

## [1.9.0] - 2026-11-02

### Security
- Terminal commands now launch by executable + argv by default, no longer letting the shell interpret ordinary arguments; Windows batch explicitly rejects shell metacharacters (including parentheses), and complex shell commands must explicitly invoke a shell.
- ACP traffic logs are off by default; when explicitly enabled, only protocol metadata is kept, with prompts, file contents, paths, commands, and credentials redacted. Regular diagnostic logs may still contain paths and agent error messages, so review them before sharing.
- Rejected same-sessionId overwrites across different agents/connections and cross-connection capability calls; install cache directories use safe names + hash, and complex npx options are no longer misparsed.
- Upgraded Vitest, ESLint, Mocha, and related dev dependencies and removed the old test CLI; both full and production dependency audits report zero. Modern test APIs are bundled at build time, preserving compatibility with VS Code 1.85.

### Fixed
- ACP initialize now has a default 60-second timeout (configurable), and unresponsive processes are stopped; handshake and resume are both cancellable, and stale responses will not revive a disconnected connection.
- Agents that support session/resume reconnect with backoff up to three times after an unexpected exit, preserving records, drafts, and focus without resending the prompt; authentication failures stop automatic actions and allow manual reconnection. Explicit disconnect/close with auto-reconnect does not trigger background retries; concurrent manual reconnects share a single session resume, and after a failure an explicit retry can be made again.
- Streaming previews of long replies no longer read the full DOM text per chunk; identical assistant/thinking HTML is not cleaned and rebuilt repeatedly, preserving selection and internal scroll positions.
- Assistant and thinking records support streaming Markdown: completed blocks are kept, and only the mutable tail block is updated; late-arriving prefixes do not truncate new text, and there is no flash back to raw text while waiting for finalization. Quote syntax and oversized bodies safely fall back to full rendering.
- Offscreen assistant/thinking/tool bodies of long records use the browser's native rendering window to reduce painting and layout; record DOM is not unmounted, preserving outline anchors, collapsing, forms, and focus behavior. Session switches save the visible record anchor to avoid reading-position drift caused by offscreen body re-layout; user scrolling and outline jumps still take over immediately. Rebuilding tool/plan/content cards no longer loses record anchors, and tool rebuilds still keep the rendering window.
- Writing files no longer overwrites unsaved editor drafts: dirty documents require saving/discarding first, clean documents update both editor and disk, and save failures report a clear error.
- Disconnect/dispose cancels unfinished handshakes, permissions, and forms; stale dialogs after cancellation no longer block the FIFO, late handshakes/queued RPCs do not revive disconnected connections, and dispose also clears background install tasks.
- Disabling Dashboard stops scanning and watching, and disabling mid-scan cancels it; changing the transcript directory at runtime ends the old task first, then uses the new directory.
- Fixed terminal UTF-8 chunked decoding, hangs on spawn failure, and process/resource reclamation after release; release/disconnect keeps terminal output for viewing, and it is closed only when the extension is disposed.
- Logs rotate at 5MB while running, queued memory is bounded, and extension deactivation waits for flushing; when long sessions evict records, tool details are reclaimed in sync, and oversized tool data is length-limited and safely rendered.

### Changed
- Prompt to reload the window after modifying vac.agents; added vac.connectionTimeoutMs and vac.autoReconnect settings. Vitest config changed to explicit ESM, eliminating native-loader compatibility warnings. Dev/packaging tools require Node.js ≥ 22.13, while the extension still uses VS Code's bundled runtime.
- Agent install cache changed to slug + hash subdirectories; old caches are not migrated/deleted automatically, and the new path reinstalls on first use.

### Added
- Regression tests for file consistency, cancellation/handshake/ownership, terminal and tool reclamation, and more; Windows/Ubuntu × VS Code 1.85.0/stable CI matrix; tests share the bundled ESM-only SDK and are compatible with the minimum host.

## [1.8.5] - 2026-10-30

### Changed
- The count range for "Recently used" in the directory drawer was widened from 3–16 to **0–30** (default remains 8); **0 = hide this group**.
  Clearing the input box in the settings panel falls back to the default of 8 instead of hiding the group.
- The address bar directory button tooltip now shows only the directory path, no longer including SessionId (SessionId remains in the session tab tooltip
  and the right-click Copy Session ID).
- A new session tab created via the session tab right-click "New Session in This Folder" now appears immediately **to the right of the right-clicked tab**
  (previously it always landed at the far right).
- The startup restore prompt renames "Start fresh" to **New session**: clicking it opens a fresh draft page (directory / extra directories /
  mode and model can all be configured first), and a real session is created only on the first message, no longer immediately leaving an empty session in the agent history. Checking
  "Remember my choice" still means not asking again in the future.

### Fixed
- Hovering a file attachment chip in the input box now shows a clickable pointer and background feedback.
- Clicking a file reference tag in a message card now **highlights the corresponding line range**, consistent with input box references: `resource_link` in user bubbles / replays,
  markdown file links in body text, and locations chips on tool cards all use the same `data-line` +
  `data-end-line`; references without line numbers still only open the file.
- After clicking New session in one panel surface, the restore prompt in another open panel surface dismisses in sync, no longer leaving an unclickable card;
  queued restore snapshot writes are also cancelled to avoid writing old snapshots back.

### Removed
- The directory drawer for an already-started session no longer shows the "This session has already started…" note; the groups and
  "Another directory…" remain as before.

## [1.8.4] - 2026-10-29

### Changed
- The directory badge on session tabs now uses **fixed colors**: orange for waiting for answer, blue for turn running, blue-gray for loading history, light green for unread,
  light gray for idle; the letter is always dark (white text on the running blue background).
- Session tab context menu reordered: **Rename at the top, Close at the bottom**; added **Mark as unread** (right after Rename)
  and **Copy working directory** (above Copy Session ID).

## [1.8.3] - 2026-10-29

### Changed
- **Session deletion / closing a running session / renaming** inside the chat panel no longer opens a VS Code native modal or a top-of-window input box,
  but uses a non-modal overlay within the panel: confirmation / input covers only a small area of the panel, no longer blocking the entire IDE or interrupting other sessions.
- **Clear agent runtime cache / Reset panel preferences** under Settings → Advanced now have an in-panel confirmation step
  (previously they executed immediately on click and could not be undone).
- **Log Out / Delete Session / Remove Agent** confirmations triggered from the Command Palette / Agents tree changed from a window-level modal
  to a non-modal warning notification in the bottom-right corner; execution proceeds only after clicking a button, no longer blocking operations in other sessions.
- The **mode selector** in the bottom bar of the input card moved to the far right, next to the context progress (model / Effort remain on the left; the menu opens to the left).
- While a turn is running, **Esc / sidebar title bar Stop / Command Palette Cancel** now first show an in-panel `#stopConfirm`
  confirmation instead of aborting directly; when the panel is not visible, a non-modal notification is used as a fallback (the original Escape keybinding, which bypassed confirmation, has been removed).
- The **referenced file tags** in the input card (the editor current-file chip and added file attachments) now support click-to-jump; with a line range,
  they open the file and highlight the corresponding lines. `×` only removes, and does not open the file as a side effect.
- Cards in the record area **focus only on left mouse button** (right/middle button no longer triggers it); left-clicking the same card again unfocuses it.
  Dragging / selecting text in the card, or clicking controls such as buttons / links / collapse headers / file chips, does not accidentally unfocus it.

### Fixed
- **Tail** was mistakenly turned off (and persisted) on **non-user scrolling** such as streaming content growing/collapsing or browser scroll anchoring:
  now Tail is turned off only by real user scrolling (wheel / dragging the scrollbar / middle-button autoscroll / keyboard paging).
- After Tail is off, **↓ Jump to latest** might never appear while content keeps growing: it is now re-evaluated as content height changes.
- When the pointer is over the inner scroll area of an **unfocused card**, the wheel scrolls the panel but does not turn off Tail: it now behaves consistently with other user scrolling.
- Record area wheel scrolling: the pointer over a card **without a vertical scrollbar** is no longer captured by the card (previously a horizontal scrollbar made
  `scrollHeight` falsely larger, misjudging it as vertically scrollable), and the message panel resumes scrolling.
- **Permission / form requests initiated by a sub-agent** popped up at the top of the IDE window (`Agent Permission Request` QuickPick),
  instead of in the chat panel: the child session id was not registered in SessionManager, and the panel fell back to a native dialog after deciding there was "nowhere to draw".
  The bridge now resolves child session ids to the parent session, so requests land on the parent session's record row and drawer; turn cancellation / child session cancellation
  still matches both the original id and the parent id, ensuring each request is answered exactly once.

## [1.8.2] - 2026-10-28

### Changed
- The **Send** button on the input card is grayed out when there is nothing to send: it is disabled when the input box is empty or contains only whitespace and newlines (and there are no attachments);
  with attachments, empty text can still be sent, and Stop always remains clickable while a turn is in progress.
- The **`/` command palette** in the input bar now closes when clicking a blank area (previously Esc had to be pressed inside the input box); clicking the input box itself does not close it,
  making it easy to keep typing to filter commands.
- The **Effort** selector icon changed to three increasing signal bars (the original gauge icon was only drawn in the lower half of the glyph, appeared small, and did not align with the text);
  selector icons are all scaled up to 14px and centered.

### Fixed
- After changing **Markdown style** in the settings panel (or newer panel settings such as Recently used count or send key),
  clicking the **Tail / Times / auto-expand / outline sidebar** toggles in the address bar would reset the just-changed settings back to defaults.
  The root cause was that both write paths shared the same panel preference record, and the address bar write path rebuilt the record from "known fields",
  silently dropping other fields written by the settings panel. It now inherits the whole record before overriding.

## [1.8.1] - 2026-10-28

### Changed
- **Markdown style** under Settings → Appearance was reworked: **Follow editor** (follow theme) is kept, and the previous
  Compact / Comfortable reading were replaced with **GitHub / Obsidian / Typora / Atom / Minimal / Things**
  six established styles. Each adjusts not only line height and paragraph spacing, but also has its own color palette (links, inline code, quote bars, tables,
  heading rules; Things additionally has colored headings, bold pink text, and underlined links), with separate values for light and dark themes;
  high-contrast themes still fall back to editor colors. Old setting values automatically revert to Follow editor.
- The **Tail** button in the address bar moved to the left of "auto-expand new output" (the two buttons swapped positions).

### Fixed
- Scrollbars inside tool cards / reasoning blocks / code blocks were one size thicker than the message panel scrollbar: now all
  scroll areas in the panel use thin scrollbars with consistent inner and outer widths.

## [1.8.0] - 2026-10-28

### Added
- Added a **Tail** button to the address bar (auto-follow, enabled by default = keeps the original auto-follow): when on, the message panel always follows to the last
  output; **when turned off, it no longer auto-scrolls**. When the wheel / scrollbar drag changes the reading position, or the outline jumps to a record,
  Tail turns off automatically (the panel no longer fights you for position); clicking it again returns to the latest output and resumes following.
- Added a delete button on the right of each row in "Recently used" in the directory picker drawer: clicking it removes that directory from the recent list
  (it returns after creating a new session in that directory again).

### Changed
- The four toggles **Tail / Times / auto-expand / outline sidebar** are now strictly session-level state: toggling in one session affects only
  that session, and only sessions **created** afterward inherit the new value — no more "changed A, switched to B and found B changed too".
- The two address bar icons were swapped and redrawn: **Tail** uses two downward chevrons in the same direction ("always follow to the last line"),
  and "auto-expand new output" uses two **outward-facing** chevrons (a card being expanded) — the two are easy to tell apart at a glance.
- Message panel wheel scrolling is no longer interrupted by scrollbars inside cards: by default it scrolls the whole panel, and only after **clicking into** a card
  does the wheel scroll that card's inner scroll area (the selected scroll area has a focus-colored outline, making it clear "what is being scrolled now").
  **When the pointer is inside a card, only the card scrolls and the panel stays put; only after moving out of the card area does the panel scroll.**
  Horizontal scrolling (Shift+wheel / trackpad horizontal swipe) and Ctrl+wheel zoom are unaffected.

### Fixed
- In "Recently used" in the directory picker drawer, the same directory could appear twice due to drive letter casing differences (`F:/…` and `f:/…`).
  Deduplication now uses directory identity (platform case rules + separators + trailing slash), with the first occurrence's form winning;
  deleting one entry also hides the other forms.
- Cards showed "scrollbar within scrollbar" at the edges: in auto-expanded tool cards, the outer body and outer output area each had their own height limit,
  stacking up to three vertical scrollbars. Now a card keeps only one vertical scrollbar (the outer body is the viewport),
  and inner areas no longer have individual height limits; horizontal scrolling is unaffected.

### Added
- When a streaming card (thinking block / running tool / running sub-agent) grows taller, the card's inner
  scroll area automatically follows to the last line; after you scroll up inside the card yourself, it no longer pulls you back to the bottom. History replay and completed
  cards are unaffected (they still stay at the beginning).

---

## [1.7.0] - 2026-10-28

### Added
- Each setting in the settings panel now shows which layer its value comes from: `All IDEs` (cross-IDE global) / `This IDE` / `Workspace` /
  `Default`. Clicking the pill shows each layer's value and file, and supports opening the corresponding config, removing a layer's override,
  and making the current value "Make this the default for all IDEs".
- Cross-IDE global config layer: `VAC_HOME/config.json` (default `~/.vac/config.json`).
  `vac.customModels` is stored here by default and shared by VS Code / Insiders / VSCodium;
  VS Code user settings and workspace settings still act as higher-priority overrides.

### Changed
- The settings panel now writes to the **currently effective layer** (Workspace > User > Global), instead of always writing to user settings:
  when a workspace override exists, editing no longer produces a false save of "written to user settings, but still showing the old workspace value".

### Fixed
- After editing a custom model's description (or alias) and saving, the model menu on the input card now updates immediately,
  without switching sessions or reloading the window.
- Message cards were stuck on **unrendered raw text** (`**bold**`, tables, etc. shown literally):
  - **On entry** (opening a history session), some records were not rendered, occurring intermittently but frequently;
  - **In an active conversation, the last message card often did not render** (only recovered after closing and reopening the session).

  The root cause was that the "client request → host markdown backfill" round trip would silently break: in a real-device log of a 37-record replay,
  the client had sent a request only for the last record, with no request and no error for the rest; and records still outputting after the turn ended
  (background tasks / late-arriving closing chunks) never saw a finalization event, so the client would never request again. Now
  **the host renders them itself when replay ends, on every snapshot, and after each session is quiet for 600ms**: records missing html are rendered directly before being sent,
  no longer depending on that round trip; this also fixes the similar case of "records stuck on 'typing' forever".
- Fixed session switching recording **another session's** id as the current session on the panel (stale queued messages would overwrite it):
  this caused markdown backfill to land in the wrong session and forced a re-render on the next entry.

---

## [1.6.0] - 2026-10-27

### Added
- Added **New Session in This Folder** to the session tab right-click menu: opens a new session in this session's directory (including extra root directories).
- Added **Duplicate** to the session tab right-click menu: forks a new session at the end of the session, preserving the current session's
  context and message records, and focuses it automatically.
- Settings → Chat adds a **default reasoning effort per agent** (Effort / reasoning effort): automatically applied when creating a new session,
  alongside the default model; it is a dropdown when the agent provides candidates, otherwise an effort id can be entered manually.
- Input card mode / model / Effort selectors and the Agent selector: replaced with recognizable icons, menu items changed to
  **two lines: name + description** (description in small gray), with a check mark on the selected item; the Agent selector changed from a native dropdown to the same set of controls.
- Settings → Chat adds "Recently used directories": configures the maximum number of recently used directories in the directory drawer (3–16, default 8).
- Settings → Appearance adds **Markdown style**: Follow editor (default) / GitHub / Compact / Comfortable reading
  four rendering presets.

### Changed
- Address bar feature button appearance unified: off is gray with no background border; on is accent color + visible background border (Times, auto-expand,
  Sub-agents, and outline buttons are consistent).
- Session tab tooltips changed to a custom-drawn overlay: session id in gray; the directory icon tooltip drops the "Dir:" prefix, and State is gray.

### Fixed
- File references in the input box: **selecting part of text within a single line** in the editor is now recognized as a line selection (shown as `filename:5`),
  no longer degrading to a reference to the whole file; only a cursor position (empty selection) references the whole file.

---

## [1.5.1] - 2026-10-26

### Fixed
- The "constantly blinking thin bar with up/down arrows" in the session tab bar is gone: the ripple animation on running tabs was being counted in the tab strip's
  scrollable area, so every animation cycle produced a vertical scrollbar that took 10px of width and made the entire tab bar jitter. The tab strip now
  no longer scrolls vertically, and the running indicator remains as before.

---

## [1.5.0] - 2026-10-25

### Added
- **Codex command output visible**: codex-acp puts command output in the tool update's `_meta.terminal_output_delta` (without going through the client terminal);
  it is now accumulated and shown in the tool card as console text, with the exit code noted on failure; previously only a non-clickable terminal button remained.
- **API Key authentication**: when an agent offers API Key auth (such as Codex), enter the key directly in VS Code and it is stored in Secret Storage
  and reused automatically on next launch; keys in protocol traffic logs are always redacted.
- Command `VAC: Log Out of Agent` (also in the Agents tree context menu): calls the agent's `logout` and clears the stored key.
- On activation, detect deprecated Codex adapter packages in `vac.agents` and prompt for one-click replacement (with "Don't ask again").
- Tool cards: object-shaped tool results (such as MCP return values) are shown as JSON when there is no other displayable content.
- `scripts/probe-agent-init.mjs`: an agent capability probe that only handshakes (optionally creating an empty session), to see what it declares before integrating a new agent.

### Changed
- Default Codex adapter switched to `@agentclientprotocol/codex-acp` (the old package `@zed-industries/codex-acp` is archived and marked deprecated on npm).
- Boolean session config options (such as toggle options): declare the `session.configOptions.boolean` capability and set values as booleans per protocol (previously strings were sent).
- Claude transcript history completion / replay time and sub-agent nesting are now determined by agent **type**, no longer requiring the agent name to be `Claude Code`;
  the transcript directory follows `CLAUDE_CONFIG_DIR` in that agent's configuration.
- Dashboard transcript directories now recognize the `CLAUDE_CONFIG_DIR` / `CODEX_HOME` environment variables respectively.

### Fixed
- Failure to create a new session (such as the directory being rejected by the agent) no longer kills the entire agent process — other ongoing sessions under the same agent are preserved.
- When authentication expires, opening history sessions (load / resume) and sending messages also authenticate first and then retry, instead of failing directly; concurrent requests show authentication only once.

---

## [1.4.1] - 2026-10-22

### Changed
- Settings sub-panel layout: the Agent configuration JSON input box fills the panel, Save / Cancel are bottom-right (Cancel on the left);
  Custom models adds a description line and table headers (Model id / Alias / Description), Add model is right-aligned right after the list, and Done is bottom-right.
- Custom models / Agent configuration summaries moved to the text column, and the Edit… button aligns with the right edge of controls of other settings.

### Security
- Added the "Privacy and personal information (required check before commit / release)" section to `docs/04-dev-workflow.md`: prohibited items, three check commands,
  real-device fixture collection rules, and post-leak handling procedures; `AGENTS.md` §3 adds the corresponding hard rule.
- Cleaned up residual internal project paths and file names in tests and docs, standardizing them to neutral placeholders.

---

## [1.4.0] - 2026-10-21

### Added
- **Settings panel**: Added a gear button to the right of the session tab bar, opening a panel with grouped navigation on the left and setting rows on the right (General / Chat / Appearance / Advanced). First batch of settings: auto-connect, resume session strategy, default working directory (with a **system directory picker**), defaults and card types for auto-expanding new output, **max height for auto-expanded cards** (tool cards / reasoning blocks, 0 = unlimited), auto-approve permissions (with warning), Times default, outline layout and width, ACP protocol log toggle, and open logs / copy build info / version info. The settings panel and VS Code Settings sync bidirectionally.
- **Second batch of settings panel**: sub-agent tool card grouping, input card width, input box max height, default model per agent, send shortcut (Enter / Ctrl+Enter), **custom model list editor**, **Agent config (JSON) editor**, and two actions: "Open / Clear agent runtime cache" and "Reset panel preferences". The two editors live in **separate sub-panels** (the main panel only shows a summary + Edit…), so many models or a long agent config won't stretch the settings panel. The `description` of a custom model now shows in the model picker menu (subtitle + hover tooltip).
- **First-frame hint**: Displays `Starting VAC… / Loading the chat panel…` between panel open and host response, replacing the previous blank/black screen.
- **Auto-expand new output**: New toggle in the session address bar (left of Times). When enabled, newly arrived reasoning blocks and tool cards (and optionally diffs inside tool cards) auto-expand; card types are checked individually in the settings panel. The toggle is remembered per session (like Times: with a default), and history replay does not expand.
- Session tabs support **middle-click to close**; closing a **running** session first shows a native confirmation prompt (cancel turn → close).
- Session tab context menu adds **Copy Session ID** (draft tabs / pending-restore tabs have no session id and don't show this item).
- "Resume last session" cards and pending-restore tabs label sessions **from other IDE environments** (VS Code / VS Code Insiders / VSCodium / Cursor…). Each environment has its own storage by default, so they normally don't mix; they only mix when sharing `--user-data-dir`. The label doesn't participate in filtering and doesn't hide any session.

### Changed
- **Settings panel adjustments**: moved the auto-expand card height to Appearance; action-row buttons use explicit labels (Open / Clear / Reset…, no longer always Run); the version row in About is now `Version`.
- **Auto-connect no longer waits**: opens the panel and initiates the connection immediately (removed the original 1s delay); pre-connect still starts when the view appears.
- **Fixed settings panel size**: height is fixed at `clamp(320px, 80vh, 640px)`, so it no longer jumps with content when switching groups / changing values; content scrolls inside the panel when overflowing.
- **Moved the tab bar's `+` to the right of the last tab** (consistent with browser tabs); the settings gear is fixed at the far right of the strip.
- **Faster first connection (local runtime cache)**: measured `npx` adapter startup takes 11–17 seconds each time (`npm exec` package resolution/reify, even offline), while the adapter itself is ready in 0.6 seconds. Now the first run still uses npx as before (behavior unchanged); after the connection is stable for 15 seconds, a one-time background `npm install` runs into `globalStorage/agents/<agent>` (about 320MB each), and **every subsequent startup runs `node <entry>` directly**. The cache auto-refreshes after 7 days; falls back to npx automatically if the directory is missing, the spec changes, or installation fails.
- **Connection prewarm**: starts pulling up the agent as soon as the chat view appears (connection only, no session), overlapping the first `npx` cold-start wait with panel rendering instead of queuing behind it. Logs add `prewarm connected in Nms` / `initialized in Nms` / `session ready in Nms` timing phases to help determine whether the slowness is in the handshake or session creation.
- **The mode/model selected on the draft page is applied first, then switches to the new session**, reducing the visible window of "selected model flashes back to built-in model".
- Scroll diagnostics strengthened: added `cov=`/`gap=` (whether the last item is covered by the input card at bottom), `wheel dy=` sampling and `heal-skip:<reason>`, used to locate occasional "scrollbar at bottom but bottom content not fully shown".

### Fixed
- `config_option_update` missing `configOptions` no longer clears the entire options table (which would make the model/mode pickers disappear).
- The four writers of model switching (session response / settings response / agent notification) now each leave a diagnostic line (written only when the value actually changes), used to trace "selected a custom model then it changed back to built-in model".

### Security
- Cleaned up personal/local-machine info in the repo: local usernames, user temp directories, internal drive letters and internal project directories in test fixtures and docs were uniformly replaced with neutral placeholders (`user` / `D:\work\…` / `<another workspace>`); preview scripts and dev docs updated accordingly. The project's own publisher identifier (`zouv`) and MIT copyright remain unchanged.

---

## [1.3.1] - 2026-10-19

### Changed
- **README reorganized as an open-source repository front page**: top changed to a brand area (logo + one-line positioning + badges) and table of contents; added v1.2 / v1.3 user-visible capabilities (`/` command button, steering mid-turn, **Fork from here**, **Delete Session**, sub-agent sub-session cards, editor tab bar entry); added "Roadmap" and "Acknowledgements" sections and `docs/` documentation index; configuration section split out an "Adding a new agent" example.
- Generic context menu item **`Copy` renamed to `Copy selection`**: it always copies the current **selection** and stays disabled when there is no selection; the old name looked like "a Copy that's always grey and you don't know what it does" (context-specific `Copy` — outline row / address bar — has different semantics).
- The VAC button on the right of the editor tab bar now uses the **full-color plugin logo** (blue→purple gradient background + white mark), no longer a black-and-white line drawing.
- **`Times` text in the address bar changed to a clock icon**, hover shows `Show/Hide the wall-clock time of each record`, and uses `aria-pressed` to express toggle state.
- Session history dialog header changed to **directory filter on the left, count row on its right** (`4 of 264 sessions · from the agent + local sources`).
- **Increased distinction of selected session tab**: unselected tabs use darker foreground and 0.7 opacity; selected tab uses same-color background as panel, 1px border, **top 2px accent line** and bold text (background matches sidebar / editor respectively).

### Fixed
- Fixed **last message after opening a history session not rendering markdown**: during replay the client resent the whole pending-render list every frame (real-device log: 200 requests in 3 seconds, each growing from 31→391 entries), the host re-rendered the same batch of records repeatedly, and the last entry at the batch tail never got its turn; now the same text is requested only once until the backfill arrives, records with existing HTML are no longer re-requested at finalize, and the host is now **per-item fault-tolerant** (a single bad item no longer makes the whole batch render and response disappear together).
- Right-click **Copy / Copy message** and code block Copy changed to **dual path**: still defers to host clipboard, while also best-effort writing directly to the local clipboard on click (same text, duplicate harmless); host write failure is no longer silent (`clipboard write failed`), client logs `copy: N char(s)`, so you can distinguish "click didn't run / message didn't arrive / clipboard refused" in one go.
- Fixed **cannot drag-select and copy inside pinned floating card**: when releasing after dragging text the browser still dispatches a click, and the old logic jumped back to the original message immediately; now there is no jump when a non-empty selection exists, ordinary clicks still work as before.
- Fixed **session tab "running" ripple appearing broken**: the `overflow: hidden` added for letters in 228/229 clipped the outer ring animation into the 16px box; busy state changed to `overflow: visible`, so both signals—color (state) + outer ring (working)—are visible again.
- When switching session tabs, **highlight and address bar switch locally first**, then wait for host response; the record area rebuild time still exists, new `[vac] focus: hydrate N entries in Xms` diagnostic helps locate switching latency on large sessions.

---

## [1.3.0] - 2026-10-16

### Added
- Agents tree right-click session adds **Delete Session**: **true deletion**—first cancel/close live session, then send `session/delete` to agent (if adapter declares support), finally clear local cache; with secondary confirmation.
- Chat panel **assistant message** right-click adds **Fork from here**: calls `session/fork` using that message as fork point to derive an independent session; the new session replays its inherited history and auto-focuses. Shows a hint if the adapter doesn't support forking.
- Added **sub-agent sub-session cards**: after declaring the ACP draft `subagents` capability, each sub-agent spawned by Claude Code shows as a card in the parent session (name + working status + **Cancel**); the sub-session's own output remains inline in the parent session record. Sub-sessions **cannot be cancelled when idle**, and the button isn't shown if the agent doesn't declare `capabilities.cancel`.
- Editor **tab bar right side** adds a plugin icon button (plugin logo, hover `Open VAC Chat`): click to open (or focus) the editor's Chat panel; the button hides automatically when the Chat panel is active in the editor.
- Each row of the session **history dialog** adds a **Delete** icon button (alongside Archive, right-aligned): truly deletes that session (agent side + local cache), host first shows secondary confirmation; same action in context menu (keyboard users can reach it).

### Changed
- "Forget Session" renamed to **Delete Session** (command id `vac.forgetSession` unchanged), scope expanded from "local cache sessions only" to **all session rows** (both agent list and local cache can delete).

---

## [1.2.0] - 2026-10-16

### Added
- Input box bottom-left adds `/` command button (same as Claude Code official plugin): click **directly opens slash command list**, doesn't write `/` into input (writes `/command ` only after selecting a command).

### Changed
- Session "Times" timestamp display: when opening an old session (replay) and the transcript's real time is unavailable, the time changes from "current time when opening the session" to **relative timing from 0** (`+M:SS`), and distinguishes "real time" from "fallback time" with **muted gray + italic**, no longer passing current time off as wall-clock.
- History session list: empty-state "Show all folders" changes to **temporarily show all**, no longer permanently disables the "auto-filter by directory" default; only an explicit "All folders" selection in the directory menu remembers that choice.
- Input box default height changed from **one line to two lines** (`rows="2"` + `min-height` two lines).
- When panel has no open session/draft, **hide the bottom input box** (no longer shows a greyed-out box).

### Fixed
- Fixed input box occasionally not auto-resizing with input (recalculate height once when IME composition ends).

---

## [1.1.0] - 2026-10-13

### Added
- When a form option (AskUserQuestion and similar) has **preview content** (Claude options often attach ASCII diagrams), selecting that option **expands inline** a monospace preview below it, collapsing automatically when switching selection.
- Answered form records become a **collapsible receipt card**: header row shows `Answered · N questions`, per question **marks the option you selected** (empty/filled radio circle), free-form answer on its own row, and text/number/boolean fields show their answers too. Previously this card drew every option identically, so you couldn't tell what was answered.

### Changed
- Dashboard panel: "Open chat in editor" changed to an icon button in the **view title bar** (left of ↻, same one as Agents panel), no longer duplicated on the page; also **removed duplicate Refresh button on the page**—refresh already had two entries (↻ in title bar, and auto-rescan every time the panel becomes visible). Both remaining buttons on the page got hover tooltips.

### Fixed
- Session tab directory badge typography: 3 letters changed to "2 top, 1 bottom", 4 letters 2x2 removes middle gap (previously 3 letters crammed on one line with edges touching rounded corners, 4 letters pushed into four corners of square); 4-letter font size raised from 6.5px to 7px. 1 and 2 letters unchanged.
- Hover tooltip on directory badge changed to **two labeled lines**: `Dir: <directory>` and `State: <state>` (states: waiting for user answer / turn running / loading history / new background output / idle). The badge expressed state via color, but color has no name and the tab bar has no legend, so hover couldn't tell you.

---

## [1.0.4] - 2026-10-13

### Changed

- **Default Claude Code adapter source changed**: default `vac.agents` changed from `@agentclientprotocol/claude-agent-acp@latest` to `npx -y github:zouv/claude-agent-acp` (Codex CLI remains `@zed-industries/codex-acp@latest`).
- **Docs de-historicized repo traces**: README removes "Origin" section; references to historical repo in ARCHITECTURE / ROADMAP / CHANGELOG / HANDOFF / `arch/*` / `docs/*` and outdated log path corrected to `~/.vac/vac.log`, historical pitfall entries reworded neutrally while lessons retained.
- **Session tab directory badge more recognizable**: directory abbreviation font size **tiered by letter count** (1 letter 9.1px / 2 letters 7.8px / 3 letters 7px / 4 letters 6.5px, previously all 5.5px), box radius increased from 4px to 6px. Font size capped with `min(em, px)`: the square is fixed 16px, so increasing workspace font size won't cause letters to overflow. Also **hovering the badge shows the full directory path** (previously the tab tooltip only showed session title and id, no directory).

### Fixed

- **Log path in troubleshooting docs was wrong**: multiple places in `docs/` and `arch/` still had outdated paths, while the actual on-disk location is `~/.vac/vac.log` (determined by `VAC_HOME` or `~/.vac`); following the docs would miss it.
- **3-letter directory abbreviations squeezed onto two lines**: when a directory name abbreviates to 3 letters (e.g. `story-myriad-pavilion` → `SMP`), the 3rd letter was squeezed to a second line with asymmetric spacing to the two above. Now 1~3 letters are always single-line centered, only 4 fold into 2×2.
- **Headless preview font-size baseline was wrong** (dev tool): `scripts/preview-records.mjs` preview theme was missing `--vscode-font-size`, causing all `em` font-size resolution baselines on that page to drift (measured enlarged to about 1.79×), so "letters too small" issues couldn't reproduce in preview screenshots and acceptance gave false green. After adding the token, preview matches real device baseline.

---

## [1.0.3] - 2026-10-13

### Added

- **Official icon**: The extension now has its own icon, covering three places—sidebar icon for the activity bar VAC container, plugin logo for Marketplace listing, and tab icon for editor chat tab (previously the tab only had generic placeholder icon). The glyph is "speech bubble + terminal prompt `>_`"; the same geometry produces both monochrome SVG and 128×128 logo PNG, generated by `npm run icon`; to change appearance just edit geometry in the script.

### Changed

- **README rewritten**: reorganized per common open-source project structure (Features → Installation → Quick Start → Configuration → Commands & Keybindings → Data & Privacy → Development → FAQ → Contributing → License), added configuration table, command table, data locations and common questions.

### Fixed

- **The directory filter menu of "Session History" is no longer covered by session rows in the list**: when the menu opens, hover background and right-end archive/rename icons of history rows draw **above** the menu, covering the lower half options (clicking hits the row, not the menu item). Root cause is paint order, not size: each row's outer `.session-row` has `position: relative` (needed as positioning ancestor for hover icons), so it lies in **the same painting step** as `.outline-head` (also `z-index: auto`, where the menu is anchored), and the list follows head in DOM ⇒ rows paint later and cover head; the menu's own `z-index: 20` is trapped by head's sticky stacking context, so raising it doesn't help. Fix lifts the head layer (`z-index: 2`), so the whole subtree (directory chip + menu) paints above all rows.
- **Plugin icon was previously broken**: `resources/icon.png` was washed by line-ending conversion (PNG signature's `0x0D` stripped, header dimensions read as 32768×32776), unusable in Marketplace and tabs. Regenerated, and protected by `.gitattributes` `*.png binary`.

---

## [1.0.2] - 2026-10-12

### Fixed

- **Slash command completion on draft page is no longer empty**: available commands/config options/current mode pushed by agent were previously not persisted as session state (only updated when user actively switched), so new session command lists were always empty. Now core directly consumes these pushes, buffers them if pushed before session creation, and persists after registration.

---

## [1.0.1] - 2026-10-12

First autonomously evolved version: repository rebuild complete.

### Added

- **ACP client core**: launches agent CLI as subprocess and talks via Agent Client Protocol (stdio JSON-RPC); supports parallel connections to multiple agents.
- **Multi-session chat**: each agent can have multiple sessions open simultaneously, each in its own tab; switching tabs doesn't re-fetch history from agent.
- **Dual-view chat**: sidebar view and editor tab coexist, sharing the same record (content isn't lost when closed and reopened).
- **Record area rendering**: tool calls (diff / file read / terminal output / nested sub-task calls / images), markdown, folding, timestamps, outline and pinned bar.
- **In-panel permissions and forms**: `session/request_permission` and ACP forms (AskUserQuestion) render as in-session cards; automatically falls back to QuickPick / InputBox popups when panel is not visible.
- **Session history**: reopen history sessions (supports `session/load` replay, otherwise `session/resume`), and can open across working directories.
- **Default agents**: Claude Code and Codex CLI work out of the box (each via its ACP adapter).
- **Custom models**: `vac.customModels` injected into agent model list via ACP `_meta.extraModels`.
- **Usage Dashboard**: sidebar Dashboard view showing today / 7-day / 30-day token and equivalent cost estimates, 30-day trend, breakdown by model and project, connection status and recent sessions.
- **Mid-turn message steering**: when agent declares `_session/steering`, messages can be appended while a turn is in progress.
- **Build fingerprint**: logs and webview include version / git sha / build time / bundle hash, to tell "which code is this window running".

### Changed

- **Removed merge ledger mechanism**: no longer uses old ledger-style merge flow and external code baseline (historical markers kept in code for provenance only).
- **Build tool**: webpack → esbuild (single file `dist/extension.js`, fingerprint injected at build time).
- **Namespace**: all global identifiers unified under `vac.*` (commands / config keys / view ids / context keys).
- **Underlying refactor**: session index and focus, default directory policy, connection and capability cache, control-plane queuing split into independent modules; control-plane RPC serial, prompt concurrent.
- **Unified render path**: removed old single-session panel and agent-dispatched old/new dual routing; all agents share one panel host.
- **Dependencies**: removed telemetry and remote agent registry client.

### Fixed

- **Escape cancelling turn no longer fails**: `vac.turnInProgress` context key was never set in the past, now driven by turn state events; Escape scope narrowed to chat UI.
- **Terminal output no longer recomputed over the whole text**: changed to incremental byte-counting capped buffer, truncated at UTF-8 boundaries.
- **No leftover child processes**: Unix kills process group, Windows uses `taskkill /T /F`, also kills node behind npx.
- **Log file no longer wiped**: on exceeding limit rotates and keeps previous one, instead of zeroing the scene.
- **Session history writes no longer frequent**: `lastActiveAt` refresh rate-limited on disk writes.
- **Tree refresh storm**: refreshes from session/title/focus changes coalesced to once per 50 ms.
- **Package size**: sourcemap was included in `.vsix` because ignore rule didn't take effect; `.vsix` reduced from 1.13 MB to 392 KB.

### Removed

- Old single-session chat panel, agent-switching panel routing layer and adapters.
- Telemetry reporting (old implementation with same-name no-op API also deleted).
- Remote agent registry browse command and client.

---

[1.25.1]: ./CHANGELOG.md
[1.0.4]: ./CHANGELOG.md
[1.0.3]: ./CHANGELOG.md
[1.0.2]: ./CHANGELOG.md
[1.0.1]: ./CHANGELOG.md
