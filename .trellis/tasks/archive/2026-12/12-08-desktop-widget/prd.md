# Issue #10: Desktop Floating Widget Window

## Goal & User Value

Provide an optional, lightweight floating desktop widget window on PC (Windows / macOS / Linux) so users can view their "My Day" or any chosen list right on the desktop, check off tasks, quick-add new tasks, and jump to the main window without constantly switching back and forth.

## Confirmed Facts (Repository Evidence)

- Desktop uses Tauri 2 (`apps/desktop/src-tauri/Cargo.toml`) with single window `"main"`, system tray (`main-tray`), and `CloseRequested` hiding `"main"` to tray rather than quitting (`lib.rs:671-678`).
- `capabilities/default.json` currently scopes permissions to `windows: ["main"]`.
- `DB.settings` (`packages/core/src/domain/model.ts`) stores device-local preferences (never overwritten by WebDAV `mergeDB`).
- `apps/desktop/src/main.tsx` mounts `<App />`; `tauri.conf.json` uses Vite SPA (`dist/index.html` / `http://localhost:1420`).

## Requirements

### R1. Local Widget Preferences (`packages/core`)
- **R1.1**: Add optional `DesktopWidgetSettings` under `DB.settings.desktopWidget` (local-only, backward-compatible via `normalizeDb`):
  - `enabled: boolean` (default `false`)
  - `viewKey: string` (default `"smart:myday"`; supports `"smart:myday"`, `"smart:tomorrow"`, `"smart:important"`, `"smart:planned"`, or `"list:<id>"`)
  - `pinMode: "normal" | "top" | "bottom"` (default `"normal"`, supporting always-on-top and pin-to-desktop / always-on-bottom)
  - `locked: boolean` (default `false`; disables dragging and resizing to prevent accidental moves while keeping checkboxes/quick-add usable)
  - `opacity: number` (default `0.9`, clamped `0.4`–`1.0`)
  - `x?: number`, `y?: number`, `width?: number`, `height?: number` (persisted window bounds, default `320×440`)
- **R1.2**: Add pure helper `normalizeDesktopWidgetSettings(raw)` in `packages/core/src/domain/model.ts` (and validate bounds/opacity/pinMode in `normalizeDb`).

### R2. Tauri Multi-Window Lifecycle & Single-Writer Sync (`apps/desktop/src-tauri` + `apps/desktop`)
- **R2.1 (Rust Multi-Window Commands)**:
  - `open_widget_window(options)`: creates (or shows) frameless, translucent, `skip_taskbar(true)` window labeled `"widget"` loading `index.html?window=widget`, applying restored size/position (sanitized), `always_on_top`, `always_on_bottom`, and `resizable(!locked)`.
  - `close_widget_window()`: closes `"widget"` cleanly.
  - `set_widget_window_options(options)`: live-updates `always_on_top`, `always_on_bottom`, and `resizable(!locked)`.
  - `show_main_window()`: brings `"main"` window to front cleanly (re-applying taskbar badge DPI logic via `show_main`).
- **R2.2 (Window Event Scoping)**:
  - Scope tray-hide-on-close and taskbar-badge `ScaleFactorChanged` strictly to `window.label() == "main"`.
  - For `"widget"`: emit `widget:bounds` on `Moved`/`Resized` so `main` persists bounds; on `CloseRequested` / `Destroyed`, emit `widget:closed` so `settings.desktopWidget.enabled` stays synchronized.
  - Add `"桌面小组件" / "Desktop Widget"` toggle entry to the system tray menu (localized via `set_tray_language`).
  - Update `capabilities/default.json` to authorize `windows: ["main", "widget"]` and `core:window:allow-start-dragging`.
- **R2.3 (Conflict-Free Single-Writer State Sync)**:
  - `"main"` remains the **sole disk writer** for `todo-data.json`.
  - `"main"` broadcasts `widget:state` (current `db` + resolved theme + locale) to `"widget"` whenever `db` changes or `"widget"` emits `widget:request-state`.
  - `"widget"` emits typed `widget:action` events (`toggleComplete`, `toggleImportance`, `addTask`, `updatePrefs`, `openMain`, `closeWidget`) which `"main"` executes through the real Zustand store (preserving atomic saves, recurring task generation, taskbar badge updates, and WebDAV sync).

### R3. Desktop Widget UI & Settings Entry (`apps/desktop`)
- **R3.1**: In `apps/desktop/src/main.tsx`, detect `?window=widget` and mount `<DesktopWidget />` (setting `data-window="widget"` on `document.documentElement` for transparent window chrome).
- **R3.2 (`DesktopWidget.tsx`)**:
  - Frosted/translucent card container adapting to app light/dark theme (`data-theme`) and user `opacity` setting.
  - Draggable header bar (`data-tauri-drag-region` when unlocked) with:
    - List/view selector dropdown (`我的一天`, `明天`, `重要`, `计划内`, + custom lists)
    - Pin-layer cycle button (`普通` → `置顶` → `贴靠桌面`)
    - Lock/Unlock toggle button (disables drag & resize)
    - Opacity quick-adjust popover or slider
    - Open Main Window button + Close widget button
  - Scrollable task list (active tasks for chosen view) with instant checkbox completion, due-date badge, star toggle, and click-to-open task in main window.
  - Compact bottom QuickAdd input adding tasks directly into the currently viewed list/smart view.
- **R3.3 (Settings & Auto-Restore)**:
  - Add「桌面小组件」toggle (plus pin mode & opacity controls) in `SettingsPage.tsx` (General section).
  - On app startup (`App.tsx`), if `settings.desktopWidget.enabled === true`, automatically open the widget window.

### R4. Internationalization & Tests
- **R4.1**: Add complete `zh-CN` and `en` i18n keys (`widget.*`, `settings.desktopWidget`, etc.).
- **R4.2**: Add Vitest tests in `packages/core/tests/desktop-widget.test.ts` validating `normalizeDesktopWidgetSettings`, bounds/opacity clamping, `normalizeDb` backward compatibility, and Rust unit tests in `lib.rs` validating widget window geometry clamping & tray labels!

## Acceptance Criteria

1. Enabling Desktop Widget in Settings or System Tray opens a frameless translucent floating widget window off the taskbar (`skip_taskbar`) without blocking or crashing the main window.
2. Checking off a task or quick-adding a task in the widget immediately updates the main window, persists to `todo-data.json` without concurrent write conflicts, and updates the taskbar badge; edits in the main window immediately reflect in the widget.
3. Cycling pin mode (`normal` / `top` / `bottom`), toggling Lock (prevents move/resize), adjusting opacity, and moving/resizing the widget persist across restarts.
4. Clicking "Open main window" (or clicking a task) brings the main window forward cleanly; closing the widget updates Settings cleanly without quitting the app.
5. `npm run verify -- --coverage` (including `cargo check` and `cargo test`) passes cleanly.

## Out of Scope

- Windows acrylic/mica OS-specific DWM blur DLL hacks (pure translucent frosted webview with adjustable opacity works reliably across Windows 10/11, macOS, and Linux without GPU driver flicker).

---

# 优化迭代 v2（对照滴答清单桌面小组件）

## 背景

对照 [滴答清单桌面小组件](https://help.dida365.com/articles/6950366960659988480)，其核心不是"一个悬浮窗"，而是"组件家族 + 尺寸档位 + 组件内配置"。v1 已交付单窗口的列表/迷你月历、层级、锁定、透明度、快速添加与主窗口实时同步。v2 补齐外观、尺寸、列表信息层级、组件形态与窗口行为。

## R5. 外观与尺寸适配（P0）

- **R5.1 尺寸预设**：`sizePreset: "compact" | "standard" | "large" | "custom"`。
  - compact `280×260`、standard `320×440`、large `400×620`；用户手动缩放后记为 `custom`。
  - 内容密度随实际宽度自适应：`< 300px` 隐藏星标与日期徽标、压缩内边距；`>= 360px` 显示完整信息。
- **R5.2 组件独立主题**：`themeMode: "follow" | "light" | "dark" | "night"`。
  - `follow` 跟随主应用 resolvedTheme；`light`/`dark` 强制；`night` 按本地时间 19:00–07:00 自动深色。
  - 全透明/低不透明度时保持文字可读（现有 text-shadow 规则延续）。
- **R5.3 组件内设置面板**：齿轮按钮或右键呼出，替代常驻工具栏。面板包含：显示模式、尺寸档位、主题、透明度、层级、锁定、显示已完成、鼠标穿透、打开主窗口、关闭小组件。

## R6. 列表体验增强（P0）

- **R6.1 分组**：平铺视图（我的的一天/明天/重要/自定义清单）按「逾期 / 今天 / 明天 / 更晚 / 无日期」分桶；`planned` / `all` 复用 `sectionsForView`。
- **R6.2 已完成折叠区**：底部「已完成 N」可折叠，复用 `completedTasksForView`，默认折叠。
- **R6.3 头部信息**：显示当前视图标题、今日日期与待办数量；分组标题右侧显示计数徽标。

## R7. 新增组件形态（P1）

- **R7.1 今日时间轴（timeline）**：今日任务按 `dueTime` 升序，无时间任务归入「全天」；显示时间标签与完成勾选。
- **R7.2 近 30 天完成统计（stats）**：按 `completedAt` 聚合近 30 天每日完成数，渲染迷你柱状图 + 今日/总计/日均。
- **R7.3 快速添加窄条（quickadd）**：仅保留标题与输入框，默认 compact 尺寸，回车加入「我的一天」。

## R8. 窗口行为打磨（P1）

- **R8.1 多显示器位置校正**：打开时把保存的 x/y 夹取到当前可见显示器工作区内；位置完全失效时回到主屏居中。
- **R8.2 边缘吸附**：拖动结束（Moved）时距屏幕工作区边缘 ≤ 12px 自动吸附。
- **R8.3 全局快捷键**：`Ctrl+Alt+W` 显示/隐藏桌面小组件（注册失败仅记录日志）。
- **R8.4 鼠标穿透（壁纸模式）**：`clickThrough` 设置 + 托盘菜单勾选项；开启后窗口 `set_ignore_cursor_events(true)`，需从托盘菜单关闭。

## R9. 移动端桌面小组件（P1，分平台推进）

- **R9.1 数据桥**：移动端把「今日任务 / 我的一天 / 完成统计」快照写入平台共享存储（Android `SharedPreferences` / iOS App Group），JS 侧沿用 `widgetSnapshot.ts` 的纯函数生成快照，原生组件只读渲染。
- **R9.2 Android**：首个交付「我的一天」任务组件（可缩放的 2×2 / 4×2，展示前 5 条今日任务，点击行通过 `dolatodo://task/<id>` 打开任务详情）；后续可扩展快速添加 / 完成统计组件。
- **R9.3 iOS**：WidgetKit（小/中/大），App Group 共享快照；需 macOS + Xcode 构建，Windows 环境只能写代码不能验证。
- **R9.4 环境约束**：当前开发机无 Android SDK、无 `ios/` 原生工程，移动端实现后需在具备环境的机器上构建与真机验收。
- **R9.5 Android 任务类补齐（P0）**：
  - 「添加任务」组件（4×1）：点击打开指定清单的快速添加条，支持长按配置目标清单。
  - 「近 30 天完成统计」组件（4×2）：展示总计/今天/日均与每日柱状图。
  - 每实例长按配置：主题（跟随系统/浅色/深色）、目标清单、是否显示清单与日期；配置按 `appWidgetId` 持久化。

## v2 Acceptance Criteria

1. 设置面板可切换 4 种显示模式、3 档尺寸、4 种主题；切换后立即生效并在重启后保持。
2. 列表模式显示逾期/今天/明天分组与计数，已完成区可展开/折叠。
3. 时间轴、统计、快速添加三种形态可正常渲染与交互。
4. 副屏拔除后小组件仍出现在可见屏幕内；拖动靠近边缘自动吸附；`Ctrl+Alt+W` 可显隐。
5. 鼠标穿透开启后窗口不拦截点击，可从托盘菜单恢复交互。
6. `npm run verify -- --coverage`（含 `cargo test`）通过；新增模型与 Rust 几何辅助函数有单测。
7. 移动端快照生成有单测；Android/iOS 原生工程在具备环境的机器上可构建（本机仅代码与快照验证）。
