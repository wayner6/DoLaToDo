# Directory Structure

> How code is organized across the DoLaToDo monorepo (shared core + Tauri desktop + Expo mobile + AI agent bridge).

---

## Directory Layout

```text
MacroHardTodo/
├── tsconfig.base.json                      Shared strict TS compiler defaults
├── tsconfig.json                           Root aggregate typecheck (core + desktop + root tests)
├── vitest.config.ts                        Vitest projects orchestrating core, desktop, assets & agent-bridge
├── packages/
│   ├── core/                               @macrohard-todo/core — 100% pure TypeScript shared domain kernel
│   │   ├── src/
│   │   │   ├── index.ts                    Single public barrel export (no deep imports from apps)
│   │   │   ├── domain/                     model, views, search, recurrence, dates, emoji, notifications
│   │   │   ├── store/                      store (createTodoStore + normalizeDb), adapter, widgetSnapshot
│   │   │   ├── sync/                       syncClient, merge, cryptoSpec, graphImport
│   │   │   ├── theme/                      themes (preset metadata, accent/gradient parsing, resolution)
│   │   │   ├── logging/                    logger (structured logger, redaction, level parsing, pluggable sinks)
│   │   │   └── i18n/                       index, locale, types, en, zh-CN
│   │   └── tests/                          Pure core unit & integration tests (Vitest project: core)
│   └── assets/                             Shared static assets (not an npm workspace package)
│       ├── logo.svg                        Master vector logo source (not bundled into desktop dist)
│       ├── logo.png                        Shared by README, desktop (/logo.png) and mobile
│       └── backgrounds/
│           ├── desktop/*.svg               14 landscape SVGs (1920x1200) — desktop only
│           ├── mobile/*.svg                14 portrait SVGs (1080x1920) — source for gen-backgrounds.mjs
│           └── exports/*.webp              14 portrait WebPs (1800x3200) — mobile only
├── apps/
│   ├── desktop/                            @macrohard-todo/desktop — Tauri v2 + React 18 + Vite
│   │   ├── index.html
│   │   ├── vite.config.ts                  publicDir: false + whitelist plugin for logo.png & backgrounds/desktop/*.svg
│   │   ├── tsconfig.json                   extends ../../tsconfig.base.json
│   │   ├── src/
│   │   │   ├── App.tsx                     app shell, theme/reminder/sync effects, dialog switching
│   │   │   ├── main.tsx                    React root
│   │   │   ├── styles.css                  single stylesheet + design tokens
│   │   │   ├── adapter/                    api.ts (Tauri invoke wrappers), tauriAdapter.ts (PlatformAdapter), logger.ts (WebView -> Rust log bridge)
│   │   │   ├── hooks/                      useAvatar.ts, useI18n.ts
│   │   │   ├── store/                      useStore.ts (createTodoStore(tauriAdapter))
│   │   │   ├── sync/                       syncClient.ts (doSyncWith bound to tauriAdapter)
│   │   │   ├── theme/                      themes.ts (resolveThemeBackgroundWith bound to api)
│   │   │   ├── utils/                      sound.ts (Web Audio completion chime)
│   │   │   └── components/
│   │   │       ├── layout/                 Sidebar, MainPane, GroupRow, SectionHeader, ViewMenu, SuggestionPanel
│   │   │       ├── task/                   TaskRow, TaskDetail, QuickAdd, TaskContextMenu
│   │   │       ├── dialogs/                Modal, ConfirmDialog, RepeatDialog, SyncDialog, MigrationWizard
│   │   │       ├── settings/               SettingsPage
│   │   │       └── ui/                     DateTimePicker, ToggleSwitch, icons
│   │   ├── tests/                          Desktop store tests (Vitest project: desktop)
│   │   └── src-tauri/
│   │       ├── src/{lib,logging,storage,sync,graph,secret,crypto}.rs
│   │       ├── capabilities/default.json
│   │       ├── icons/                      Desktop icons only (android/ & ios/ removed)
│   │       └── tauri.conf.json
│   ├── mobile/                             @macrohard-todo/mobile — Expo SDK 58 + React 19 (standalone node_modules)
│   │   ├── app.config.ts                   Android + iOS bundle IDs, scheme, App Group entitlements
│   │   ├── metro.config.js                 watches packages/{core,assets}; blockLists repo root node_modules
│   │   ├── app/                            Expo Router screens (index, list/[id], task/[id], search, settings, sync)
│   │   └── src/
│   │       ├── adapter/                    mobileAdapter.ts, mobileWebdav.ts, mobileCrypto.ts
│   │       ├── components/                 Mobile sheets, draggable lists, cards
│   │       ├── hooks/                      useAvatar.ts, useI18n.ts
│   │       ├── notifications/              scheduler.ts
│   │       ├── store/                      useMobileStore.ts (createTodoStore(mobileAdapter))
│   │       ├── sync/                       backgroundSync.ts
│   │       ├── theme/                      backgrounds.ts, colors.ts
│   │       └── utils/                      lunar.ts
│   └── agent-bridge/                       macrohard-todo-mcp — CLI (todo) & MCP server (macrohard-todo-mcp / todo-mcp)
│       ├── scripts/build.mjs               esbuild bundle to dist/{cli,mcp}.js
│       ├── src/                            agent, cli, mcp, transport, remote, mutations, reminder, config, errors, logger
│       ├── tests/                          Agent bridge tests (Vitest project: agent-bridge)
│       └── vitest.config.ts
├── tests/                                  Cross-package contract tests (`backgrounds.test.ts`, `crypto-golden.test.ts`, `release-check.test.ts`, `fixtures/`; Vitest project: assets)
├── scripts/                                bump-version.mjs, check-release.mjs, verify.mjs, coverage-summary.mjs, gen-backgrounds.mjs, gen-mobile-icons.mjs
├── website/                                Bilingual landing page & browser interactive demo (GitHub Pages)
├── docs/                                   User-facing bilingual guides (ai-setup, mcp-setup, ios-sideload) & screenshots
└── .trellis/                               Trellis workflow, spec, tasks
```

---

## Module Organization & Dependency Isolation

- **Workspace boundary (CRITICAL)**: Root `package.json` workspaces explicitly lists `["packages/core", "apps/desktop", "apps/agent-bridge"]` (React 18.3.1 for desktop; `packages/assets` is intentionally excluded because it is not an npm package). `apps/mobile` manages its own `node_modules` and `package-lock.json` (Expo SDK 58 + React 19.3.0) and links `@macrohard-todo/core` via `"file:../../packages/core"`. Never hoist `apps/mobile` into root workspaces — it would cause React 18/19 and Metro/expo-router hoisting conflicts and bloat desktop CI.
- **Metro isolation**: `apps/mobile/metro.config.js` watches `packages/core` and `packages/assets` and uses `resolver.blockList` to exclude repo-root `node_modules` (do not use `disableHierarchicalLookup = true`, which breaks nested `@expo/metro-runtime` lookup inside `expo-router`).
- **Expo SDK 58 conventions**: Do not add a redundant `babel.config.js` referencing `babel-preset-expo` (Expo 58 bundles it inside `expo/node_modules` and auto-loads it). Use `expo-file-system/legacy` for `documentDirectory` / `readAsStringAsync` APIs.
- **Domain types & pure logic**: Live only in `packages/core/src/{domain,store,sync,theme,i18n}/`. No React, no Tauri `invoke`, no `window`/`localStorage` access (verified in CI by `npx tsc --noEmit -p packages/core/tsconfig.json`). All consumers import strictly from `@macrohard-todo/core` (`src/index.ts`), never deep subpaths.
- **Platform adapters**: All platform I/O (disk, secrets, WebDAV, crypto, sound/haptics, widget snapshot persistence) flows through `PlatformAdapter` (`apps/desktop/src/adapter/tauriAdapter.ts` vs `apps/mobile/src/adapter/mobileAdapter.ts`).
- **Desktop Tauri commands**: Declared in `apps/desktop/src-tauri/src/*.rs`, wrapped once in `apps/desktop/src/adapter/api.ts`. Components call `api` or `useStore`, never `invoke` directly.
- **Desktop asset allowlist**: `apps/desktop/vite.config.ts` sets `publicDir: false` and serves/copies only `packages/assets/logo.png` and `packages/assets/backgrounds/desktop/*.svg`, keeping mobile SVGs and WebP exports out of `apps/desktop/dist/`.

---

## Naming Conventions

- Components: `PascalCase.tsx`, named export (`export function TaskRow`); only `App` and Expo Router route screens use default exports.
- Core & app helper modules: `camelCase.ts`, named exports.
- Stores: `useStore` (desktop), `useMobileStore` (mobile), both created by `createTodoStore(adapter)`.
- Test directories: plural `tests/` inside each owning package (`packages/core/tests/`, `apps/desktop/tests/`, `apps/agent-bridge/tests/`) plus root `tests/` for cross-package asset checks.
- Desktop CSS: kebab-case classes in `apps/desktop/src/styles.css`.
- Data IDs: `uid("task"|"list"|"step"|"dev")` from `@macrohard-todo/core`.
