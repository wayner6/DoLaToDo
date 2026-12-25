# Add In-App AI Agent Integration Guide UI

## Goal

在 DoLaToDo 桌面端、移动端设置页及仓库首页中补全「AI Agent 接入（MCP / CLI）」引导入口与配置助手，完全遵循现有 UI 视觉与交互规范，让用户一眼看清 WebDAV 前置就绪状态、一键跳去配置同步、一键复制/分享脱敏后的接入配置片段，并直达完整文档。

## Confirmed Facts & Constraints

- **桌面端现有 UI 模式**：
  - `apps/desktop/src/components/settings/SettingsPage.tsx:580-642` 的「同步与数据」分组使用 `.settings-action-list` + `.settings-action-row.clickable`（16px Lucide 图标 + 名称 + 右侧 `.settings-action-status` + `ChevronRightIcon`）。
  - 弹窗通过 `packages/core/src/store/store.ts` 的 `DialogKind`（当前为 `"sync" | "migration" | null`）挂载在 `apps/desktop/src/App.tsx:415-416`，复用 `Modal`、`SyncDialog` 的 `.segmented`/`.segmented-item` 分段切换、`.status-line.{success,warn,error}` 状态条、`.btn`/`.btn.primary` 底部栏，以及 `@tauri-apps/plugin-opener` 的 `openUrl(...)`。
- **移动端现有 UI 模式**：
  - `apps/mobile/app/settings/index.tsx:439-475` 的「同步与数据」使用 `.groupCard` + `Pressable` 行；设置子页位于 `apps/mobile/app/settings/*.tsx` 并在 `_layout.tsx` 注册。
  - `apps/mobile/package.json` 不含 `expo-clipboard`（避免新增原生依赖重打 dev client），移动端导出配置使用 React Native 内置 `Share.share`，打开外链使用 `Linking.openURL`。
- **项目规范硬约束**：
  - `.trellis/spec/frontend/quality-guidelines.md:41`：禁止在设置项/开关/列表下方堆砌脚注提示段落，设置入口行保持简洁自解释。
  - `.trellis/spec/frontend/quality-guidelines.md:27-28`：桌面端全部样式写入 `apps/desktop/src/styles.css` 并使用 design tokens（浅色/深色模式对比度均协调）；全部新增文案必须在 `packages/core/src/i18n/zh-CN.ts` 与 `en.ts` 双语补全。
- **AI Bridge 安全与技术前提（`docs/ai-agent-bridge.md`）**：
  - 必须已配置 WebDAV 同步（`webdavUrl` + `webdavUser`）且未启用旧版端到端加密（`!webdavEncrypt`）。
  - 严禁读取、展示或复制真实 WebDAV 密码，密码位置始终使用 `<YOUR_WEBDAV_APP_PASSWORD>` 占位符。

## Requirements

1. **共享纯逻辑层 (`packages/core`)**：
   - 在 `packages/core/src/sync/agentBridgeGuide.ts` 提供跨端复用的纯函数（经 `index.ts` 导出）：
     - `getAgentBridgeReadiness(settings)`：判定 `missing_webdav` / `encrypted_unsupported` / `ready` 并返回规范化的 `dataUrl` 与 `user`。
     - `buildAgentMcpSnippet(settings)`：生成脱敏的 MCP 客户端 JSON 配置片段（自动带出已配置的 WebDAV URL 与用户名，密码固定占位符）。
     - `buildAgentEnvSnippet(settings)`：生成脱敏的 CLI / 云端 Agent 环境变量片段。
     - `AGENT_BRIDGE_DOCS_URL` 常量。
   - 在 `packages/core/src/store/store.ts` 将 `DialogKind` 扩展为 `"sync" | "migration" | "agent" | null`。
   - 在 `packages/core/src/i18n/zh-CN.ts` 与 `en.ts` 补齐全部中英文文案。
   - 在 `packages/core/tests/agent-bridge-guide.test.ts` 添加单元测试覆盖 3 种就绪状态与脱敏配置生成。

2. **桌面端入口与引导弹窗 (`apps/desktop`)**：
   - 在 `apps/desktop/src/components/ui/icons.tsx` 导出 `Bot as BotIcon`（Lucide 线性图标）。
   - 在 `SettingsPage.tsx` →「同步与数据」分组中新增「AI Agent 接入」点击行（置于「WebDAV 多端同步」之后、「从微软 To Do 迁移」之前），右侧显示精简状态（`已就绪` / `需先启用同步` / `暂不支持加密同步`）+ 右箭头，无多余脚注段落。
   - 新增 `apps/desktop/src/components/dialogs/AgentBridgeDialog.tsx` 并在 `App.tsx` 挂载：
     - 顶部状态条（复用 `.status-line.success` / `.status-line.warn` / `.status-line.error`）；未配置 WebDAV 或已开启加密时，提供一键按钮直接切换到 `openDialog("sync")`；
     - 2 个分段切换（复用 `.segmented` / `.segmented-item`）：**MCP 客户端** / **CLI · 环境变量**；
     - 简洁只读等宽代码卡片展示对应脱敏配置片段 + 一键复制按钮（`navigator.clipboard.writeText` + 2 秒「已复制」状态反馈）；
     - 底部操作栏：左侧「查看完整文档」打开 `docs/ai-agent-bridge.md`（经 `openUrl`，浏览器环境降级 `window.open`），右侧「复制配置」/「配置 WebDAV」与「完成」按钮；
     - 样式全部定义在 `apps/desktop/src/styles.css` 中，仅用现有 design tokens，适配浅色与深色主题。

3. **移动端入口与引导子页 (`apps/mobile`)**：
   - 在 `apps/mobile/app/settings/index.tsx` →「同步与数据」卡片中新增「AI Agent 接入」行（使用 `Bot` 图标 + 简短状态 + `ChevronRight`），点击跳转 `/settings/agent-bridge`。
   - 新增 `apps/mobile/app/settings/agent-bridge.tsx` 并在 `apps/mobile/app/settings/_layout.tsx` 注册：
     - 复用 `auto-purge.tsx` 的顶部导航栏与分组卡片风格；
     - 展示前置状态卡片（未配置或加密时可直接点击前往 `/sync`）；
     - 2 个分段切换（`MCP 客户端` / `CLI · 环境变量`）+ 等宽代码预览卡片；
     - 提供「分享配置」按钮（调用 React Native 内置 `Share.share` 导出脱敏片段）与「查看完整文档」行（调用 `Linking.openURL`）。

4. **README 首页补齐**：
   - 在 `README.md` 与 `README.zh-CN.md` 的特性列表与文档索引中补充 AI Agent 桥接（CLI / MCP）简介并链接至 `docs/ai-agent-bridge.md`。

## Out of Scope

- 不在 App 内运行或管理 `agent-bridge` 进程，不改动 `apps/agent-bridge` 任何协议或代码。
- 不提供第 3 个 HTTP MCP 分页（进阶远程部署在完整文档中查阅）。
- 不读取或展示真实 WebDAV 密码，不向移动端新增原生依赖。

## Acceptance Criteria

- [ ] `packages/core` 导出 `getAgentBridgeReadiness`、`buildAgentMcpSnippet`、`buildAgentEnvSnippet`、`AGENT_BRIDGE_DOCS_URL`，且 `packages/core/tests/agent-bridge-guide.test.ts` 通过，明确验证真实密码不会出现且 3 种状态判定准确。
- [ ] 桌面端「设置 → 同步与数据」展示「AI Agent 接入」入口行（无违规脚注段落），点击弹出 `AgentBridgeDialog`；支持 2 分段切换、一键复制、未就绪时一键跳转 WebDAV 同步弹窗、打开完整文档，浅色/深色模式下样式协调一致。
- [ ] 移动端「设置 → 同步与数据」展示「AI Agent 接入」入口行，点击进入 `/settings/agent-bridge`；支持状态展示、跳转 `/sync`、2 分段切换、系统分享导出配置、打开完整文档，且不增加任何原生依赖。
- [ ] `zh-CN.ts` 与 `en.ts` 双语文案完整一致，无硬编码中文泄漏。
- [ ] `README.md` 与 `README.zh-CN.md` 已补充 AI Agent 桥接简介与文档链接。
- [ ] 全量检查通过：`npm test`、`npx tsc --noEmit -p packages/core/tsconfig.json`、`npx tsc --noEmit`、`npm run mobile:typecheck`、`npm run agent:typecheck`、`npm run build`。
