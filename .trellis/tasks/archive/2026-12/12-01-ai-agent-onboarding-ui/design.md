# Technical Design: In-App AI Agent Integration Guide UI

## 1. Shared Core Module (`packages/core/src/sync/agentBridgeGuide.ts`)

将状态判定与脱敏配置模板生成收敛到 `packages/core`，避免桌面端与移动端重复拼装：

```ts
export const AGENT_BRIDGE_DOCS_URL =
  "https://github.com/wayner6/DoLaToDo/blob/master/docs/ai-agent-bridge.md";

export const AGENT_PASSWORD_PLACEHOLDER = "<YOUR_WEBDAV_APP_PASSWORD>";
export const AGENT_MCP_PATH_PLACEHOLDER =
  "/path/to/DoLaToDo/apps/agent-bridge/dist/mcp.js";

export type AgentBridgeStatus =
  | "missing_webdav"
  | "encrypted_unsupported"
  | "ready";

export interface AgentBridgeReadiness {
  status: AgentBridgeStatus;
  webdavUrl: string;
  dataUrl: string;
  webdavUser: string;
}

export function getAgentBridgeReadiness(settings: Settings): AgentBridgeReadiness;
export function buildAgentMcpSnippet(settings: Settings): string;
export function buildAgentEnvSnippet(settings: Settings): string;
```

- **判定规则**：
  - `!settings.webdavUrl?.trim() || !settings.webdavUser?.trim()` → `missing_webdav`
  - `Boolean(settings.webdavEncrypt)` → `encrypted_unsupported`
  - 否则 → `ready`，并通过 `resolveDataUrl(webdavUrl)` 计算远端 `data.json` 地址。
- **脱敏原则**：函数入参仅为 `Settings`（不含密钥库访问），天然无法接触真实密码，密码位始终输出 `AGENT_PASSWORD_PLACEHOLDER`。

## 2. Store & i18n Contract

- `packages/core/src/store/store.ts`：
  - `export type DialogKind = "sync" | "migration" | "agent" | null;`
- `packages/core/src/i18n/zh-CN.ts` & `en.ts`：
  - 新增 `agentGuide.*` 命名空间文案（入口标题、3 种简短状态标签、弹窗标题、状态提示、2 个分段标签、配置区标签、复制/已复制/分享/配置 WebDAV/查看完整文档等按钮文案）。

## 3. Desktop UI Design (`apps/desktop`)

1. **Settings Row**（`apps/desktop/src/components/settings/SettingsPage.tsx`）：
   - 位于「同步与数据」`.settings-action-list` 内，紧跟「WebDAV 多端同步」行。
   - 复用完全相同的 `.settings-action-row.clickable` 结构：
     - 左侧 `<BotIcon size={16} strokeWidth={1.5} />` + `t("agentGuide.title")`
     - 右侧 `.settings-action-status`（`ready` 显示「已就绪」，`missing_webdav` 显示「需先启用同步」，`encrypted_unsupported` 带 `.error` 显示「不支持加密同步」）+ `<ChevronRightIcon />`
     - 遵守 `quality-guidelines.md:41`，不加行下解释段落。
2. **Dialog**（`apps/desktop/src/components/dialogs/AgentBridgeDialog.tsx`）：
   - 复用 `Modal`（`title={t("agentGuide.title")}`，宽度使用默认 `.modal` 或 `.modal.wide` 保证 JSON 代码行尽量不折行）。
   - 结构自上而下，与 `SyncDialog` 保持同一视觉节奏：
     1. **前置状态条**：复用 `.status-line.success` / `.status-line.warn` / `.status-line.error`；未就绪时在状态条右侧提供紧凑 `.settings-chip-btn.primary` 按钮「去配置 WebDAV」（调用 `openDialog("sync")`）。
     2. **2 分段切换**：复用 `.segmented` + `.segmented-item`（`role="tablist"`）：`MCP 客户端` / `CLI · 环境变量`。
     3. **只读配置卡片**（新增轻量 CSS `.agent-code-card` / `.agent-code-head` / `.agent-code-pre` 于 `apps/desktop/src/styles.css`，纯 design tokens：`var(--bg-subtle)` / `var(--border)` / `var(--text)` / `var(--font-mono)`）：顶部显示简短标签（如 `mcpServers JSON` 或 `Shell Environment`）+ 复制按钮（`CopyIcon` / `CheckIcon`），下方 `<pre><code>` 展示脱敏配置（支持横向滚动与选中复制）。
     4. **精简安全与同步提示**：复用 `.dialog-meta-bar` 单行提示密码占位替换说明（不堆砌大段文字）。
     5. **Modal Footer**：左侧「查看完整文档」次按钮（`<OpenIcon size={14} />`，`openUrl(AGENT_BRIDGE_DOCS_URL)`），中间 `.spacer`，右侧「复制配置」主按钮（就绪或查看时一键复制）与「完成」按钮。

## 4. Mobile UI Design (`apps/mobile`)

1. **Settings Row**（`apps/mobile/app/settings/index.tsx`）：
   - 在第 6 组「同步与数据」`.groupCard` 内新增第二行（紧跟 WebDAV 同步行，WebDAV 行补底部分隔线，本行 `borderBottomWidth: 0`）：
     - `<Bot size={18} color={palette.textSecondary} />` + `t("agentGuide.title")` + 右侧精简状态文字 + `<ChevronRight />`，点击 `router.push("/settings/agent-bridge" as Href)`。
2. **Sub-screen**（`apps/mobile/app/settings/agent-bridge.tsx`，在 `_layout.tsx` 注册 `<Stack.Screen name="agent-bridge" />`）：
   - 复用 `auto-purge.tsx` 的顶部栏（左 `<ChevronLeft />` 返回、居中标题、右「完成」按钮）与 `palette.bgGrouped` + `palette.card` 卡片风格。
   - 内容卡片：
     1. 状态卡片（显示就绪 / 未配置 / 加密不支持；未就绪时附「配置 WebDAV 同步」跳转行 `router.push("/sync")`）。
     2. 2 分段切换（与移动端主题选择分段风格一致：`palette.bgGrouped` 容器 + 选中态 `palette.card`）。
     3. 等宽代码预览卡片（`selectable` 文本 + 横向滚动），下方主按钮「分享配置」（调用 `Share.share({ message: snippet })`）与外链行「查看完整文档」（`Linking.openURL(AGENT_BRIDGE_DOCS_URL)`）。

## 5. README Updates

- `README.md` 与 `README.zh-CN.md` 在功能概览中增加一条简洁的 **AI Agent Bridge (CLI / MCP)** 介绍，并指向 [docs/ai-agent-bridge.md](docs/ai-agent-bridge.md)。

## 6. Compatibility & Rollback

- 不修改 `DB` Schema、持久化字段或同步协议，零数据迁移风险。
- 移动端零新增原生依赖，无需重新 prebuild。
- 单任务独立提交，随时可安全回滚。
