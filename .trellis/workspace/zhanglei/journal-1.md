# Journal - zhanglei (Part 1)

> AI development session journal
> Started: 2026-11-24

---



## Session 1: UI alignment: context menus, emoji icons, Fluent title, responsive polish
<!-- trellis-session: v=2 fp=8fe919022607141b -->

**Date**: 2026-11-26
**Task**: UI alignment: context menus, emoji icons, Fluent title, responsive polish
**Branch**: `master`

### Summary

Continued the Microsoft To Do UI alignment task: unified frosted empty-state box size/opacity and Microsoft hint copy; added group press/release spring feedback and whole-section right-click for empty groups; portaled group/list context menus to document.body to fix fixed-position drift under transformed ancestors; custom-list right-click menu with rename, move-to-group flyout and delete; inline new-list now commits on blur as well as Enter; leading emoji in custom list names renders as the list icon (new lib/emoji.ts + tests); content title resized to Fluent Title2 28/36. All checks (npm test 53, tsc, build) pass; commits pushed to origin/master.

### Git Commits

| Hash | Message |
|------|---------|
| `b4f23f7` | style: size the content title to Fluent Title2 |
| `a09cc10` | feat: add list context menus and emoji list icons |
| `562e9d2` | feat: add responsive sidebar and polish empty states |

### Status

[OK] **Completed**


## Session 2: View grouping: planned date buckets, per-list groups, theme accents
<!-- trellis-session: v=2 fp=58e0f1a7b8a89f17 -->

**Date**: 2026-11-26
**Task**: View grouping: planned date buckets, per-list groups, theme accents
**Branch**: `master`

### Summary

Implemented Microsoft To Do-style view grouping: planned date buckets (overdue/today/tomorrow/next 5 days/later) with completed tasks kept inline; All and Completed grouped by list with persisted per-view collapse state; completed sections for My Day and Important; deleting a list now moves its tasks to the default list; importance stars are always visible and stars/checkboxes use the theme accent color. Added SectionHeader plus grouping, delete-list and collapse tests. npm test 75, tsc and build pass.

### Git Commits

| Hash | Message |
|------|---------|
| `0430ccf` | feat: group tasks by view and theme row accents |
| `4e4f468` | docs(spec): document view grouping and theme accents |

### Status

[OK] **Completed**


## Session 3: Task detail panel and recurrence UX polish
<!-- trellis-session: v=2 fp=6dcf551041341657 -->

**Date**: 2026-11-27
**Task**: Task detail panel and recurrence UX polish
**Branch**: `master`

### Summary

Rebuilt TaskDetail into card sections with theme-accented reminder/due/repeat rows and an overdue-recurrence catch-up banner; added DateTimePicker (react-day-picker) and RepeatDialog with portaled popovers; preserved monthly/yearly anchor days, defaulted missing due date to today, and extended recurrence tests. Added Trellis Antigravity adapter and updated frontend specs.

### Git Commits

| Hash | Message |
|------|---------|
| `3c41d57` | feat: polish task detail panel and recurrence UX |
| `29b2aad` | chore(trellis): add Antigravity adapter |
| `ba3dc06` | docs(spec): document task detail panel and recurrence UX |

### Status

[OK] **Completed**


## Session 4: Settings page redesign: full-window layout, preferences, Fluent polish
<!-- trellis-session: v=2 fp=8a8d1fa5ce40a6f3 -->

**Date**: 2026-11-27
**Task**: Settings page redesign: full-window layout, preferences, Fluent polish
**Branch**: `master`

### Summary

Replaced SettingsDialog with a full-window Microsoft To Do-style SettingsPage (sticky back bar, profile header with shared useAvatar hook, Fluent pill switches, vertical theme radios, borderless Fluent action rows for Sync & Data, grouped About card with theme-colored Star banner). Added local preferences: addTasksOnTop, moveStarredToTop, playCompletionSound (Web Audio chime), confirmBeforeDelete (ConfirmDialog), weekStartsOn (DateTimePicker), smartListVisibility, autoHideEmptySmartLists, showDueTodayInMyDay; fixed stuck dataDir loading state. Updated frontend specs and added 7 unit tests (84/84 pass, tsc and build green).

### Git Commits

| Hash | Message |
|------|---------|
| `27087cf` | feat: redesign settings as a full-window page with general and smart-list preferences |
| `d44fee1` | docs(spec): document full-window settings page and preferences |
| `fd25886` | style(settings): unify sync and data section as borderless Fluent action rows |

### Status

[OK] **Completed**


## Session 5: Polish sync and migration modals, fix WebDAV 409 and auth retry
<!-- trellis-session: v=2 fp=df09f19433018f16 -->

**Date**: 2026-11-27
**Task**: Polish sync and migration modals, fix WebDAV 409 and auth retry
**Branch**: `master`

### Summary

Extracted shared ToggleSwitch; redesigned SyncDialog (provider presets, two-column credentials, Fluent encryption switch, unified green/error status bar) and MigrationWizard (4-step indicator, Fluent collapsible Entra guide, centered device code card, select-all preview, 3-column stats); fixed .btn svg icon sizing; fixed Jianguoyun HTTP 409 by probing base folder via resolveTestUrl and creating parent dirs in doSync; added automatic network-error retry in Graph device-code polling. 11 test files / 86 tests, tsc and vite build pass.

### Git Commits

| Hash | Message |
|------|---------|
| `c6e3300` | feat: polish sync and migration modals, fix WebDAV 409 and auth retry |
| `e96d00a` | docs(spec): document shared ToggleSwitch component |

### Status

[OK] **Completed**


## Session 6: Customizable profile modal and native context menu guard
<!-- trellis-session: v=2 fp=b0306cff2994a4d3 -->

**Date**: 2026-11-27
**Task**: Customizable profile modal and native context menu guard
**Branch**: `master`

### Summary

Replaced hardcoded local user/data strings with customizable profileName and profileSubtitle resolved via profileDisplay (fallback to DoLaToDo and configured WebDAV user); built a centered-avatar Edit Profile modal in SettingsPage; fixed input focus double-ring and Escape modal guard in App; disabled default WebView2 browser context menu outside editable inputs and text selections. 87/87 tests, tsc and vite build pass.

### Git Commits

| Hash | Message |
|------|---------|
| `a67a604` | feat: add customizable profile modal and disable native browser context menu |
| `2e5c221` | docs(spec): document profile modal and global contextmenu guard |

### Status

[OK] **Completed**


## Session 7: Task row right-click context menu and shortcuts
<!-- trellis-session: v=2 fp=c1054e70af6411cf -->

**Date**: 2026-11-27
**Task**: Task row right-click context menu and shortcuts
**Branch**: `master`

### Summary

Added portaled TaskContextMenu matching Microsoft To Do proportions (264px width, 38px rows, muted 18px icons, state-specific circle/star-off/calendar/list-move icons, full-bleed separators) with My Day, importance, complete, due-date presets + portaled DateTimePicker, auto-flipping move-to-list flyout, and confirm-aware delete. Wired Ctrl+T, Ctrl+D, and Delete shortcuts for selected tasks in App.tsx. 87/87 tests, tsc and vite build pass.

### Git Commits

| Hash | Message |
|------|---------|
| `30ddea3` | feat: add Microsoft To Do-style task context menu and keyboard shortcuts |
| `d26105a` | docs(spec): document task context menu and keyboard shortcuts |

### Status

[OK] **Completed**


## Session 8: TaskDetail polish, inline input focus, and planned/completed alignment
<!-- trellis-session: v=2 fp=345a2ab7c05afa81 -->

**Date**: 2026-11-27
**Task**: TaskDetail polish, inline input focus, and planned/completed alignment
**Branch**: `master`

### Summary

Aligned TaskDetail layout, step menu, and dynamic 添加步骤/下一步 UX with Microsoft To Do; removed double blue focus borders across inline/form inputs; hid Completed sidebar count badge and excluded completed tasks from Planned date buckets.

### Main Changes

- TaskDetail: top-right close bar, circular step checks aligned with title checkbox, portaled ⋮ step menu (complete/promote/delete), dynamic 添加步骤/下一步 input with hover pill, active My Day + muted past reminders, centered footer
- CSS: unified single-layer Fluent focus styles across inline rename, step, tag, date-picker, and settings inputs
- Sidebar & Views: hid Completed count badge and filtered completed tasks out of Planned date buckets so 已逾期 matches sidebar count

### Git Commits

| Hash | Message |
|------|---------|
| `ba9be11` | feat: align task detail panel, inline inputs, and planned/completed views |
| `48462b0` | docs(spec): update TaskDetail, focus ring, and planned/completed guidelines |
| `cf0feb2` | chore(task): archive 11-27-task-detail-polish |

### Testing

- [OK] tsc --noEmit (0 errors), vitest run (11 files / 87 tests passed), npm run build (succeeded)

### Status

[OK] **Completed**


## Session 9: Task list alignment and flyout submenu viewport clamping
<!-- trellis-session: v=2 fp=8b876bb41faad5e8 -->

**Date**: 2026-11-27
**Task**: Task list alignment and flyout submenu viewport clamping
**Branch**: `master`

### Summary

Aligned TaskRow 2-line card layout, middle-dot metadata, overdue recurring amber bottom bar, section pills, and 40px page margins with Microsoft To Do; fixed bottom viewport clipping on task and sidebar flyout submenus.

### Main Changes

- TaskRow & dates.ts: crisp 52px 2-line cards, clean empty checkbox for incomplete tasks, middle-dot metadata order (My Day, emoji list name, 第 X 步，共 Y 步, compact dueDateLabel + repeat icon, reminder date, attachments, NoteIcon instead of note preview), amber bottom bar on overdue recurring tasks
- MainPane & CSS: unified 40px horizontal column across header/list/QuickAdd and tightened 30px translucent section pills
- TaskContextMenu & Sidebar: useLayoutEffect viewport clamping so move-to-list and move-to-group submenus shift upward when near the bottom edge

### Git Commits

| Hash | Message |
|------|---------|
| `088651e` | feat: align task row layout with Microsoft To Do and clamp flyout submenus |
| `754b688` | docs(spec): update TaskRow layout and unified 40px list column guidelines |
| `d33066f` | chore(task): archive 11-27-task-list-submenu-polish |

### Testing

- [OK] tsc --noEmit (0 errors), vitest run (11 files / 87 tests passed), npm run build (succeeded)

### Status

[OK] **Completed**


## Session 10: Suggestion panel polish and seamless return from TaskDetail
<!-- trellis-session: v=2 fp=b86b87d5ed3b84fb -->

**Date**: 2026-11-27
**Task**: Suggestion panel polish and seamless return from TaskDetail
**Branch**: `master`

### Summary

Removed count badge from SuggestionPanel header, aligned suggestion row step/date formatting, and made closing a TaskDetail opened from Suggestions return seamlessly to Suggestions with zero layout shift.

### Main Changes

- SuggestionPanel: removed N 项 header count badge and aligned step/date metadata formatting with TaskRow
- MainPane & CSS: unified SuggestionPanel width with --detail-w (375px), swapped Detail <-> Suggestions synchronously in the same render frame, and skipped slideIn animation when returning from Detail

### Git Commits

| Hash | Message |
|------|---------|
| `1b815b8` | fix: refine suggestion panel header and seamless return from task detail |

### Testing

- [OK] tsc --noEmit (0 errors), vitest run (11 files / 87 tests passed), npm run build (succeeded)

### Status

[OK] **Completed**


## Session 11: Dark mode theme adaptation and 14 CC0 photographic wallpapers
<!-- trellis-session: v=2 fp=69e7919b82da9516 -->

**Date**: 2026-11-27
**Task**: Dark mode theme adaptation and 14 CC0 photographic wallpapers
**Branch**: `master`

### Summary

Adapted dark mode for photo themes (dark frosted pills/QuickAdd, neutral slate #94a1ac accent, dark --on-accent checkmarks, neutral selected row) and pure color themes (Microsoft To Do dark canvas + accent foreground); fixed ghost checkmarks in TaskDetail; added notes-only label; upgraded 8 SVG presets to 14 curated CC0 photographic wallpapers.

### Main Changes

- Dark mode photo themes: dark frosted section pills and QuickAdd on .main.on-photo, neutral slate #94a1ac accent with --on-accent #1f1f1f checkmarks, neutral #3b3a39 selected card, and theme-accent TaskDetail rows
- Dark mode color themes (.main.on-color): keep calm #1f1f1f canvas and render color theme as foreground accent on title, subtitle, empty state, QuickAdd trigger, and welcome controls; dark empty-paper illustration
- TaskDetail & TaskRow: fixed unchecked ghost checkmarks on .detail-checkbox/.step-check in dark mode; rendered 备注 label when notes is the only TaskRow metadata item
- Wallpapers: replaced 8 SVG backgrounds with 14 visually verified 1600x960 CC0 photographs (2.81 MB total, keeping all 8 original preset IDs plus 6 new scenic themes)

### Git Commits

| Hash | Message |
|------|---------|
| `037a82a` | feat: adapt dark mode themes and upgrade to 14 CC0 photographic wallpapers |
| `b05e4d2` | docs(spec): document dark-mode color themes, slate photo accent, and notes label |
| `00a9c42` | chore(task): archive 11-27-dark-mode-and-wallpapers |

### Testing

- [OK] tsc --noEmit (0 errors), vitest run (11 files / 87 tests passed), npm run build (succeeded)

### Status

[OK] **Completed**


## Session 12: v0.1.0 release prep, multi-platform CI/CD, bilingual docs, and full-bleed icons
<!-- trellis-session: v=2 fp=3857de9dabbba3e7 -->

**Date**: 2026-11-27
**Task**: v0.1.0 release prep, multi-platform CI/CD, bilingual docs, and full-bleed icons
**Branch**: `master`

### Summary

Prepared v0.1.0 release infrastructure: Vite __APP_VERSION__ injection, bump-version script, cross-platform NSIS/macOS/Linux bundle config and attachment_reveal, GitHub Actions CI & Release CD, issue templates, bilingual README + CHANGELOG, SettingsPage direct changelog/bug/feature links, and tightened 96% fill app icons.

### Main Changes

- Release engineering: vite.config.ts __APP_VERSION__ injection, scripts/bump-version.mjs, tauri.conf.json targets=all + SimpChinese NSIS installer, macOS/Linux attachment_reveal in storage.rs
- CI/CD & community: .github/workflows/ci.yml (frontend + 3-OS cargo check), .github/workflows/release.yml (Windows NSIS + portable zip, macOS arm64/x64 DMG, Linux AppImage/DEB + SHA256SUMS), and Chinese bug/feature issue templates
- Docs & Settings: bilingual README.md / README.zh-CN.md, CHANGELOG.md, and SettingsPage About links (CHANGELOG, bug report, feature request) + cross-platform system theme label
- Icons: cropped excessive transparent padding from 79% to 96% width fill and regenerated public/logo.png + all src-tauri/icons assets via tauri icon

### Git Commits

| Hash | Message |
|------|---------|
| `b2a060d` | chore(release): prepare v0.1.0 CI/CD, bilingual docs, cross-platform config, and full-bleed app icons |
| `7925327` | chore(task): archive 11-27-v010-release-prep |

### Testing

- [OK] tsc --noEmit (0 errors), vitest run (11 files / 87 tests passed), npm run build (succeeded), cargo check (0 warnings)

### Status

[OK] **Completed**


## Session 13: Mobile local notifications & app badge (Step 2.3) and desktop badge polish
<!-- trellis-session: v=2 fp=3493a2085bd188f9 -->

**Date**: 2026-11-29
**Task**: Mobile local notifications & app badge (Step 2.3) and desktop badge polish
**Branch**: `master`

### Summary

Implemented Step 2.3: core reminder planning (60-cap) and app badge modes; mobile expo-notifications scheduler with idempotent reconcile, Android channel, permission UX, and tap-to-open deep link plus /settings/badge; desktop reminder toasts with list/due context and a DPI-aware taskbar badge rendered with Segoe UI via fontdue. Verified with 106 Vitest tests, mobile/desktop tsc, and a packaged NSIS build where the reminder toast and badge were confirmed on Windows. Documented the dev-mode AUMID toast limitation and badge rendering rules in .trellis/spec/frontend/notifications.md.

### Git Commits

| Hash | Message |
|------|---------|
| `c4a5bd3` | feat(notifications): add local reminders and app badge across mobile and desktop |
| `cc9090a` | docs(spec): document notification and app badge contracts |

### Status

[OK] **Completed**


## Session 14: Background presets switched from photos to vector SVG artwork
<!-- trellis-session: v=2 fp=966a5408318cf3c1 -->

**Date**: 2026-11-30
**Task**: Background presets switched from photos to vector SVG artwork
**Branch**: `master`

### Summary

Replaced the 14 photographic theme presets with the user-generated SVG artwork. Desktop now serves /backgrounds/<id>.svg directly; mobile consumes committed 2400x1500 WebP exports generated by scripts/gen-backgrounds.mjs (sharp). Added light/dark tone metadata per preset, an on-art-light header treatment so light artwork stays readable in dark mode, and a tone-aware mobile scrim. Added tests/backgrounds.test.ts, visually QA'd all 14 presets in light and dark modes, validated an Expo export bundle, and deleted the legacy jpg/webp assets. Checks: 109 Vitest tests, desktop tsc/build, mobile typecheck.

### Git Commits

| Hash | Message |
|------|---------|
| `265ca9f` | feat(backgrounds): replace photo presets with vector SVG artwork |
| `7e0543c` | docs(spec): document the background assets pipeline |

### Status

[OK] **Completed**


## Session 15: Portrait background presets for mobile
<!-- trellis-session: v=2 fp=12f9ddb41b0e8bcd -->

**Date**: 2026-11-30
**Task**: Portrait background presets for mobile
**Branch**: `master`

### Summary

Added the 14 portrait 1080x1920 SVG backgrounds under packages/assets/backgrounds/mobile and regenerated the mobile WebP exports at 1800x3200 from those sources; desktop keeps the landscape SVGs. Extended tests to validate both source variants and export dimensions, updated the background pipeline spec for the dual-source layout, produced a portrait contact sheet confirming key subjects (dawn sun, night moon, city skyline) are visible, and validated the Expo bundle. Checks: 110 Vitest tests, desktop tsc, mobile typecheck, expo export.

### Git Commits

| Hash | Message |
|------|---------|
| `fad8f51` | feat(backgrounds): use portrait presets on mobile |
| `dd1a65c` | docs(spec): document the dual-source background pipeline |

### Status

[OK] **Completed**


## Session 16: Group drag sorting on desktop and mobile
<!-- trellis-session: v=2 fp=bbe256d02b324797 -->

**Date**: 2026-11-30
**Task**: Group drag sorting on desktop and mobile
**Branch**: `master`

### Summary

Added drag-to-reorder for task groups. Core gained moveGroupId plus a reorderGroups store action (sequential order + touch, LWW-safe). Desktop wraps group sections in a dnd-kit SortableContext so the whole block moves with its child lists, and shows the ungroup drop zone only while dragging a grouped list. Mobile adds a long-press group drag with a floating header card, block-level shifting that opens a light-blue drop slot (matching list drag), and a GroupIcon matching the desktop glyph. Added move/order/merge tests (117 total), desktop tsc/build and mobile typecheck pass; desktop drag was verified end-to-end and mobile was confirmed on device.

### Git Commits

| Hash | Message |
|------|---------|
| `f448427` | feat(groups): add drag sorting on desktop and mobile |
| `0b39690` | docs(spec): document group drag sorting and reorderGroups |
| `4180ba8` | fix(sidebar): align group drag feedback with list drag |

### Status

[OK] **Completed**


## Session 17: Mobile Development Build migration (Phase 3.1)
<!-- trellis-session: v=2 fp=c3ed99a8546bd2a6 -->

**Date**: 2026-12-01
**Task**: Mobile Development Build migration (Phase 3.1)
**Branch**: `master`

### Summary

Moved the Expo app to a Development Build pipeline without a paid Apple account or Mac. Added expo-dev-client, CNG prebuild, and manual GitHub Actions workflows for Android debug/release APKs and unsigned iOS dev/release IPAs; documented free-account signing (SideStore/Sideloadly, 7 days). Verified the iOS dev client on device through Expo's HTTPS tunnel, then removed the FRP helper and the temporary ATS override. Added generated app icon/adaptive/splash assets (opaque 1024 icon, blue check) and a mobile-builds spec. 117 tests pass; mobile typecheck clean.

### Git Commits

| Hash | Message |
|------|---------|
| `6ebb7f2` | feat(mobile): add dev client and native build workflow |
| `abc6b73` | fix(ci): pick the app scheme and allow platform-scoped mobile builds |
| `f98a19d` | docs(mobile): add dev client build and free-signing guide |
| `6526b0c` | feat(mobile): dev-client Metro over FRP and dev HTTP exceptions |
| `3c48359` | fix(mobile): cover web content in the dev ATS exception |
| `c54e829` | feat(mobile): add standalone release build workflow |
| `375aaaf` | feat(mobile): add app icon and splash assets |
| `3bfcd87` | refactor(mobile): drop FRP helper and dev ATS exception |
| `b768acb` | docs(spec): document mobile dev and release builds |

### Status

[OK] **Completed**


## Session 18: Mobile background sync (Phase 3.2)
<!-- trellis-session: v=2 fp=6ce63ff712200b1e -->

**Date**: 2026-12-01
**Task**: Mobile background sync (Phase 3.2)
**Branch**: `master`

### Summary

Added automatic WebDAV background sync via expo-background-task. The headless task initializes the store, skips when WebDAV is missing or a sync is running, and calls syncNow; registration follows the WebDAV settings. Fixed headless cold-start definition with an apps/mobile/index.js entry and made syncNow re-entrancy safe. iOS registration was verified on device (status available, registered true); iOS execution is opportunistic, Android uses WorkManager (~15 min). Removed the unreliable dev-only test trigger. Rebuilt the iOS dev client and release IPAs with UIBackgroundModes/processing and the background task identifier; 118 tests and mobile typecheck pass.

### Git Commits

| Hash | Message |
|------|---------|
| `ecf6e98` | feat(mobile): sync in the background via expo-background-task |
| `a8a218f` | fix(mobile): define the background task at bundle load and guard syncNow |
| `5b56af0` | test(mobile): add a dev-only background sync trigger |
| `bc9839d` | test(mobile): report background task status in the dev trigger |
| `5beacbe` | docs(mobile): clarify the iOS background test trigger limitation |
| `dd79624` | chore(mobile): remove the dev-only background sync trigger |
| `07e35cc` | docs(spec): document the background sync contract |

### Status

[OK] **Completed**


## Session 19: Optimize monorepo directory structure, asset isolation, and tooling
<!-- trellis-session: v=2 fp=fa1ad4b0e122b90c -->

**Date**: 2026-12-01
**Task**: Optimize monorepo directory structure, asset isolation, and tooling
**Branch**: `master`

### Summary

Completed full monorepo structure optimization (Option C): cleaned mobile stray dependency and workspaces/package naming, added agent-bridge to CI and bump script, isolated desktop background assets via Vite whitelist plugin and removed unused Tauri mobile icons, grouped packages/core/src into domain/store/sync/theme/i18n, aligned apps/desktop/src layering and component grouping with mobile, extracted tsconfig.base.json, unified package tests under Vitest projects, and synced .trellis/spec/frontend docs.

### Git Commits

| Hash | Message |
|------|---------|
| `d140ffa` | chore(repo): clean workspace hygiene, CI coverage, and desktop asset isolation |
| `cb81f2a` | refactor(core): organize packages/core/src into domain subdirectories |
| `9327e89` | refactor(desktop): align apps/desktop/src layering and component grouping |
| `50f07ef` | refactor(tooling): extract tsconfig base, unify Vitest projects, and sync Trellis specs |

### Status

[OK] **Completed**


## Session 20: Replace app logo and icons with final SVG artwork
<!-- trellis-session: v=2 fp=c684207ed78f24bc -->

**Date**: 2026-12-01
**Task**: Replace app logo and icons with final SVG artwork
**Branch**: `master`

### Summary

Saved master vector logo to packages/assets/logo.svg and regenerated packages/assets/logo.png (256x256), desktop Tauri icon set (1024x1024 master, removed android/ios folders), and mobile Expo icon/adaptive-icon/splash-icon using the exact original SVG and reference optical placement; synced directory-structure.md and verified tests, Vite build, and Rust check.

### Git Commits

| Hash | Message |
|------|---------|
| `658bf9c` | chore(assets): replace app logo and desktop/mobile icons with final SVG artwork |

### Status

[OK] **Completed**


## Session 21: Add in-app AI Agent integration guide on desktop and mobile
<!-- trellis-session: v=2 fp=a6a8a681c32fc26a -->

**Date**: 2026-12-02
**Task**: Add in-app AI Agent integration guide on desktop and mobile
**Branch**: `master`

### Summary

Added shared agentBridgeGuide pure logic and tests in packages/core, bilingual zh-CN/en copy, AgentBridgeDialog and Settings entry on desktop, /settings/agent-bridge sub-screen with Share.share export on mobile, and README overview links.

### Git Commits

| Hash | Message |
|------|---------|
| `f0f68ad` | feat(settings): add in-app AI Agent integration guide on desktop and mobile |

### Status

[OK] **Completed**


## Session 22: v0.3.0 里程碑收尾：全量验证与任务归档
<!-- trellis-session: v=2 fp=098532e64060f44e -->

**Date**: 2026-12-09
**Task**: v0.3.0 里程碑收尾：全量验证与任务归档
**Branch**: `master`

### Summary

对统一时间点/时间段调度及 v0.3.0 六个功能任务做收尾：运行完整 verify（tsc/Vitest/前端构建/agent-bridge/Rust），归档 7 个已完成任务并把里程碑推进为 in_progress，提交 .trellis 任务产物。

### Main Changes

- 归档 12-07-tomorrow-myday-rollover、12-07-cn-workday-recurrence、12-07-markdown-notes、12-08-calendar-view、12-08-desktop-widget、12-08-inapp-updater、12-09-task-schedule-span 并提交任务产物

### Git Commits

| Hash | Message |
|------|---------|
| `a63acea` | feat(schedule): unify point and span task scheduling with detail panel redesign |
| `5e70bed` | feat(schedule): polish span duration labels, all-day reminder mapping, and repeat basis |

### Testing

- [OK] npm run verify 通过（Rust 23 项单测全绿，exit 0）

### Status

[OK] **Completed**

### Next Steps

- 执行 npm run bump 0.3.0 并更新 CHANGELOG，随后 check:release / verify 并打 v0.3.0 tag


## Session 23: Desktop 侧栏收起为图标栏 + 日历任务胶囊样式收紧
<!-- trellis-session: v=2 fp=dbb72f8d8e934215 -->

**Date**: 2026-12-09
**Task**: Desktop 侧栏收起为图标栏 + 日历任务胶囊样式收紧
**Branch**: `master`

### Summary

新增桌面端侧栏收起为 44px 图标栏能力（设置持久化、Ctrl/Cmd+B、窄屏保持抽屉），并收紧日历任务 pill/跨天条/时间块圆角、移除强调竖条；补充设置归一化单测并通过全量 verify。

### Main Changes

- 新增 settings.sidebarCollapsed 与 normalizeDb 归一化；侧栏 supports collapse/expand，SidebarRail 复用智能视图图标与计数
- 日历 pill/+N 徽标/跨天条圆角 5→3px，时间块 6→4px；移除跨天条与时间块的 3px 强调左边框

### Git Commits

| Hash | Message |
|------|---------|
| `354ed41` | style(calendar): tighten task pill radius and remove accent side bars |
| `01046bd` | feat(desktop): collapse sidebar to a 44px icon rail |

### Testing

- [OK] npm run verify 通过（含 tsc、Vitest、desktop build、agent-bridge、Rust 单测）

### Status

[OK] **Completed**

### Next Steps

- 在桌面端手动回归：收起/展开、图标栏导航、Ctrl+B、重启恢复、窄屏抽屉


## Session 24: 日历重复任务标记与任务状态样式统一
<!-- trellis-session: v=2 fp=4e0ea0ec3d6034a7 -->

**Date**: 2026-12-09
**Task**: 日历重复任务标记与任务状态样式统一
**Branch**: `master`

### Summary

为桌面日历补上重复任务标记：新增核心判定 isRecurringOverdueOnDate，月视图胶囊/跨天条与周视图时间块显示循环图标，重复逾期加 2px 金色底边；同时统一日历任务状态颜色到视图主题色、对齐月视图跨天条与胶囊宽度、收紧圆角并加深逾期强调。

### Main Changes

- 新增 core isRecurringOverdueOnDate + 单测；CalendarView 三个任务元素接入重复图标与 recurring-overdue 样式
- 统一日历任务状态颜色（主题强调色）、月视图跨天条/胶囊宽度对齐、pill/span 圆角 5→3px、时间块 6→4px、逾期底色与标题加深

### Git Commits

| Hash | Message |
|------|---------|
| `b19f0b5` | feat(calendar): add recurrence markers and refine task state styling |

### Testing

- [OK] npm run verify 通过（tsc、Vitest、desktop build、agent-bridge、Rust 单测）；schedule 23 项单测通过

### Status

[OK] **Completed**

### Next Steps

- 桌面端手动回归：月/周视图重复图标与金色条、浅色/深色、标题截断


## Session 25: 移动端日历：月视图任务卡与周视图时间轴
<!-- trellis-session: v=2 fp=48e45b88aa392cea -->

**Date**: 2026-12-09
**Task**: 移动端日历：月视图任务卡与周视图时间轴
**Branch**: `master`

### Summary

重写移动端 CalendarPanel：月视图用任务卡替代圆点（时间+标题、自适应 2-3 条、+N、状态色与重复图标），周视图升级为 7 天表头 + 全天跨天条 + 24 小时可滚动时间轴（时间块、勾选、当前时间线、初始滚动 08:00），复用 core 日历算法并保留选中日任务列表。

### Main Changes

- 月视图任务卡与溢出 +N；周视图时间轴/全天区/时间块/当前时间线；重复图标与逾期/完成状态统一
- 修复今日列硬编码蓝色、周视图重进时当前时间线滞后、移除无用导入

### Git Commits

| Hash | Message |
|------|---------|
| `9fa9742` | feat(mobile): add calendar month chips and week timeline |

### Testing

- [OK] npm run verify 通过（含 mobile:typecheck、tsc、Vitest、desktop build、Rust 单测）

### Status

[OK] **Completed**

### Next Steps

- 真机/模拟器手动回归：375/430 宽度、浅色/深色、月视图溢出与周视图滚动


## Session 26: 移动端沉浸式日历：单行头部与下钻
<!-- trellis-session: v=2 fp=4108baaf734cbfa1 -->

**Date**: 2026-12-09
**Task**: 移动端沉浸式日历：单行头部与下钻
**Branch**: `master`

### Summary

将移动端日历改为沉浸式：单行头部（返回/周期/月周/加号）、月视图点日期下钻周视图（今天滚当前时间，其他 08:00）、周视图点击空白小时格新建并预填时间、移除底部快捷添加栏与月视图当日列表，月网格按可用高度均分。

### Main Changes

- QuickAddBar 支持 defaultDueTime 与 hideClosedBar；CalendarPanel 单行头部、下钻、空白格新建、月选择器今天；屏幕层隐藏标准头部

### Git Commits

| Hash | Message |
|------|---------|
| `bf889e7` | feat(mobile): make calendar immersive with drill-down and top add |

### Testing

- [OK] npm run verify 通过（含 mobile:typecheck、tsc、Vitest、desktop build、Rust 单测）

### Status

[OK] **Completed**

### Next Steps

- MuMu 真机回归沉浸式头部、下钻、空白格新建与返回


## Session 27: 待办 / 日程语义分离（Task.kind）
<!-- trellis-session: v=2 fp=bacf801e5d04daec -->

**Date**: 2026-12-09
**Task**: 待办 / 日程语义分离（Task.kind）
**Branch**: `master`

### Summary

为统一 Task 模型引入 kind（todo|event）：日程不再有完成/逾期语义，计划内/已完成/统计/建议正确排除；桌面与移动端隐藏勾选与重复控件、使用中性/过去灰色样式；清单快速添加新增类型切换，日历空白格/加号默认日程；Agent Bridge 支持 kind。

### Main Changes

- core: TaskKind + normalize/createTask 默认；isEventTask 与逾期短路；views 计划内/已完成/统计/建议事件感知；store.toggleComplete 对 event 短路
- desktop/mobile: 任务行与卡片用日历图标替代勾选、隐藏星标/重复；日历胶囊/条/时间块隐藏勾选并中性化；详情类型切换；QuickAddBar 待办/日程切换
- agent-bridge: CreateTaskInput/TaskPatch kind、CLI --kind、MCP kind 字段与单测；i18n 与前端 spec 同步

### Git Commits

| Hash | Message |
|------|---------|
| `88e3f2c` | feat(tasks): distinguish todo and event semantics |

### Testing

- [OK] npm run verify 通过（exit 0）；schedule/grouping/mutations 67 项单测通过；MuMu 真机验证月/周视图事件无勾选、过去活动灰色、详情类型切换

### Status

[OK] **Completed**

### Next Steps

- 后续可选：日程重复（recurring events）、独立「日程」智能列表、日程考勤状态


## Session 28: 待办仅日期 / 日程时间段：调度形态绑定类型
<!-- trellis-session: v=2 fp=8441bee4f77aff6f -->

**Date**: 2026-12-10
**Task**: 待办仅日期 / 日程时间段：调度形态绑定类型
**Branch**: `master`

### Summary

将调度形态与条目类型绑定：待办只有截止日期（可选时间），日程必须有开始日期并支持全天或时间段；删除桌面/移动端的日期-时间段模式切换，类型只在快速添加的待办/日程开关中选择；normalizeDb 按 startDate 推导 kind，createTask/addTask/updateTask 与 Agent Bridge 全链路维护不变量。

### Main Changes

- core: resolveTaskKind + normalizeTaskSchedule({kind})；normalizeDb 由 startDate 推导；store 写入按 kind 清洗；事件不再保留重复/步骤
- desktop/mobile: 移除模式切换，调度编辑器按类型显示；QuickAdd 增加待办/日程开关；事件清空/删除入口修正
- agent-bridge: 创建接受 kind 并校验/补全 startDate；更新不再接受 kind

### Git Commits

| Hash | Message |
|------|---------|
| `5f4beac` | feat(tasks): bind scheduling shape to todo and event type |

### Testing

- [OK] npm run verify 通过（exit 0）；399 项测试通过；MuMu 真机验证待办仅截止日期、日程仅全天/起止、快速添加日程生成 startDate

### Status

[OK] **Completed**

### Next Steps

- 可选后续：日程重复、同步路径 normalize 加固


## Session 29: 微软风格视图分家、Outlook 化日历重整与 Fluent 详情规范统一

**Date**: 2026-12-10
**Task**: 微软风格视图分家、Outlook 化日历重整与 Fluent 详情规范统一
**Branch**: `master`

### Summary

按 Microsoft To Do + Outlook 日历设计哲学收紧待办与日程的视图边界，并统一桌面端日历、详情面板与右键/长按菜单的 Fluent 视觉与交互规范。

### Main Changes

- core: 普通清单 / 全部 / 重要 / 计划内 / 已完成及侧栏计数彻底排除日程；修复过去日程泄漏进「我的一天」逾期与跨天日程归桶问题；`groupTasksByCalendarDate` 新增 `includeTodos` 选项
- desktop: 非日历视图 QuickAdd 移除类型开关回归纯待办，日程仅在日历视图创建；「我的一天 / 明天」顶部新增可折叠的「今日日程 / 明日日程」分区；日历视图采用 Outlook 风格统一 `4px` 圆角白卡 + 顶栏内嵌 + `筛选 ▾` 下拉菜单（默认仅日程）+ Fluent 实底色板；`TaskDetail` 高亮色固定为系统 Fluent 蓝、全天改为标准 Switch、过去日程降噪；`TaskContextMenu` 对日程隐藏待办专属项
- mobile: `QuickAddBar`、`CalendarPanel`、`TaskActionSheet` 同步对齐日程创建边界、默认纯日程日历与长按菜单过滤

### Git Commits

| Hash | Message |
|------|---------|
| `6a49f6c` | feat(calendar): separate todo lists from calendar events and polish Fluent UI |

### Testing

- [OK] `npm run verify` 全量通过（exit 0）：core / desktop / agent-bridge / mobile 类型检查通过，Vitest 40 个文件 399 条测试全过，桌面端与 agent-bridge 构建通过，Rust check 与 23 条 Rust 单测通过

### Status

[OK] **Completed**

### Next Steps

- 准备 `v0.3.0` 发版收口（更新版本号、CHANGELOG 与 release-check）


## Session 30: 桌面设置页 Fluent 重构 + 移动端模型审计与 Outlook 风格日历重做

**Date**: 2026-12-11
**Task**: 桌面设置页 Fluent 重构 + 移动端模型审计与 Outlook 风格日历重做
**Branch**: `master`

### Summary

先按 Windows 11 / Fluent 2 规范重构桌面端设置页为双栏卡片布局，随后全面审查并修复移动端与 Core 的数据/同步边界问题，并按 Outlook Mobile / iOS Calendar 规范彻底重做移动端日历与就近锚定交互，同步沉淀至 `.trellis/spec/frontend/component-guidelines.md`。

### Main Changes

- desktop: `SettingsPage.tsx` 与 `styles.css` 重构为左侧 6 分类导航 + 右侧统一 `4px` `.settings-card-list` 双栏布局，修复小组件层级标签文案，清理自明开关下方的冗余小字说明，还原俏皮 Star 提示文案
- core: `computeAppBadgeCount` 与 `buildMyDayWidgetSnapshot` 彻底排除日程防止过去日程泄漏为逾期或待办，补充回归单测；`store.ts` 保护 `toggleImportance` / `setMyDay` 拒绝日程写入
- mobile: 首页清单计数统一走 `listCounts(db)`；「我的一天 / 明天」顶部拆分可折叠「今日日程 / 明日日程」；详情页日程全天改为 Switch、过去日程降噪、重复逾期跳至当前同步修正提醒；右滑/QuickAdd/SchedulePickerSheet 全链路对齐待办与日程边界；消除静默 `.catch(() => {})` 并修复 Android `expo-notifications` 自定义铃声报错
- mobile calendar: 废弃硬缩桌面 7 列网格与双 `<` 冲突，重做为可展开/收起的紧凑月历 + 周条 + 下方选中日完整日程卡；月/周切换统一收口为日历底部居中 `⌃ / ⌄` 手柄（支持点击与上下滑动）；筛选与年月选择改为顶栏就近锚定悬浮 Popover，零布局跳动、零跨屏移动

### Git Commits

| Hash | Message |
|------|---------|
| `54b2f53` | feat(settings): redesign desktop settings with Fluent 2-column card layout |
| `2d79092` | feat(mobile): align mobile todo/event model and redesign Outlook-style calendar |

### Testing

- [OK] `npm run verify` 全量通过（exit 0）：core / desktop / agent-bridge / mobile typecheck，Vitest 40 文件 399 测试，desktop & agent-bridge build，Rust check & 23 单测
- [OK] MuMu Android 模拟器（`127.0.0.1:16384`）实机截屏验证：首页计数、月/周底部手柄展开收起、顶栏就近锚定筛选与年月浮层、Fluent 实底日程卡与圆角选中态均正常且零报错

### Status

[OK] **Completed**

### Next Steps

- 准备 `v0.3.0` 发版收口（`npm run bump 0.3.0`、`cargo check`、`CHANGELOG.md`、`npm run check:release` 与 `npm run verify -- --coverage`）


## Session 31: 移动端全量功能对齐（PC 除微软迁移外全齐平）与日程/提醒 Fluent 2 体验精修

**Date**: 2026-12-11
**Task**: 移动端全量功能对齐与日期/时间/提醒交互精修
**Branch**: `master`

### Summary

对照 PC 端完成全量功能审查（排除微软待办迁移），一次性补齐移动端所有 P0 缺失与 P1 数据隐患/交互缺口，并按微软 Fluent 2 / Outlook Mobile 规范拆清「日期与时间」全屏编辑器与「提醒」独立抽屉。

### Main Changes

- P0 补齐：任务详情新增标签卡片（`#tag` 胶囊 + `×` 删除 + 回车/逗号新增 + 高频已有标签一键点选）；设置页接入本地 JSON/CSV 导出导入与「复制版本信息」；`ViewMenuSheet` 新增自定义背景图片上传与删除并保留列表 `theme.emoji`
- P1 数据安全与交互：`RepeatPickerSheet` 新增可选结束日期并保留 `endDate`/`anchorDay`/`anchorMonth`/`totalOccurrences`；`DraggableStepList` 支持步骤行内直接改名；`DraggableTaskList` 区分长按拖动与原地松手触发 `TaskActionSheet`；`TaskActionSheet` 新增删除截止日期、搜索页补齐添加到明天；`SwipeableTaskCard` 修复已完成过期标红并补齐今日高亮/无日期重复/多附件计数/纯备注标签；首页展示副标题与 `loadWarning` 恢复横幅；日历周条补齐农历/节假日角标、Agenda 重要星标与逾期重复底条、筛选菜单直达更改主题
- 日期/时间与提醒精修：`SchedulePickerSheet` 升级为全屏 Fluent 2 表单（月历与年月滚轮同高 `292dp` 零抖动、新增「今天」快捷按钮、全宽细线固定 `50dp` 行高、`全天 → 开始/结束 → 时间滚轮`、`4px`/`6px` 圆角）；`WheelPicker` 开启 `nestedScrollEnabled` 修复 Android 嵌套滚轮无法滑动；`ReminderPickerSheet` 独立承接有日期任务/日程的预设多选与自定义时间钻取，`BottomSheetOverlay` 修复底部悬空

### Git Commits

| Hash | Message |
|------|---------|
| `b6b8b5f` | feat(mobile): achieve desktop feature parity and Fluent schedule/reminder UX |

### Testing

- [OK] `npm run verify` 全量通过（exit 0）：core / desktop / agent-bridge / mobile typecheck，Vitest 40 文件 399 测试，desktop & agent-bridge build，Rust check & 23 单测
- [OK] MuMu Android 模拟器实机截屏验证：标签胶囊与快捷点选、设置页导出导入与白色 Switch、自定义壁纸与日历周条农历、全屏日期与时间（`今天 < >`、0px 切换抖动、全天/开始/结束等高、时间滚轮实测滑动）、独立提醒抽屉均正常生效

### Status

[OK] **Completed**

### Next Steps

- 准备 `v0.3.0` 发版收口（`npm run bump 0.3.0`、`cargo check`、`CHANGELOG.md`、`npm run check:release` 与 `npm run verify -- --coverage`）


## Session 32: 移动端四档抽屉规范统一、提醒与 PC 对齐、我的一天对称分组与丝滑日切换

**Date**: 2026-12-12
**Task**: 移动端交互与视觉细节全量打磨（抽屉规范 / 标签搜索 / 提醒对齐 / 我的一天对称分组 / 今天明天切换动画）
**Branch**: `master`

### Summary

围绕 MuMu 实机体验逐项精修移动端抽屉高度规范、标签搜索抽屉、移动清单半屏化、提醒抽屉与 PC 逻辑对齐、我的一天对称分组头以及「今天 ↔ 明天」原地切换动画，并通过全量 `npm run verify` 门禁。

### Main Changes

- 标签与四档抽屉规范（Apple HIG + Material 3 + Fluent 2 Mobile）：将任务详情已有标签建议收敛到末尾 `⌄` 触发的 50% 半屏搜索选择抽屉（支持搜索过滤与一键新建 `#tag`）；`MoveToListSheet` 从全屏 Modal 改为 50% 半屏 `BottomSheetOverlay`；`ActionSheet` / `ViewMenuSheet` / `DatePickerSheet` / `ReminderPickerSheet` / `RepeatPickerSheet` 去除人工死白留空回归内容自适应；`BottomSheetOverlay` 开关自动 `Keyboard.dismiss()` 消除遮罩背后光标残留，并沉淀至 `.trellis/spec/frontend/component-guidelines.md`
- 提醒抽屉与 PC 100% 对齐：`ReminderPickerSheet` 复用 `presetReminderKeys` + `savedCustomReminders`（展示所有非预设提醒并修复全天/具体时间切换后隐身 Bug），自定义行采用 `Bell` + `✓` + `×` 分组呈现，勾选/新增/删除即时落盘避免点遮罩丢改动
- 「我的一天 / 明天」双端对称分组与原地切换动画：PC（`MainPane`）与移动端（`app/list/[id]`）统一保留原生 To Do 白卡片风格，并在存在日程与待办时对称展示可折叠 `今日日程 / 今日任务`（`明日日程 / 明日任务`）分组头；移动端 `[今天 | 明天]` 从 `router.replace` 改为页内 `activeDayTab` 状态 + 200ms 滑动白色滑块与 180ms 列表轻柔淡入平推，彻底消除页面跳闪

### Git Commits

| Hash | Message |
|------|---------|
| `d89d2e5` | style(mobile): center Today button between month nav chevrons |
| `400de42` | feat(mobile): move tag suggestions to scrollable picker sheet |
| `4bee52b` | feat(mobile): add search and quick-create to tag picker sheet |
| `95df325` | style(mobile): enforce 336dp minHeight floor on tag picker sheet |
| `4f7bb49` | fix(mobile): standardize bottom sheet pixel heights, scroll, and zero-jitter wheel slots |
| `876ff8c` | fix(mobile): dismiss keyboard and background input focus when opening sheets |
| `9521863` | fix(mobile): align bottom sheets to 4-tier HIG/M3/Fluent detent standard |
| `e649c17` | fix(mobile): convert MoveToListSheet from full-screen modal to 50% bottom sheet |
| `1847079` | feat: redesign My Day/Tomorrow events as compact DayEventsCard and align mobile reminders |
| `be45dba` | feat: restore native To Do event cards with symmetric Today's events / Today's tasks headers |
| `05ff262` | fix(mobile): switch Today/Tomorrow tab in-place with smooth sliding pill and list transition |

### Testing

- [OK] `npm run verify` 全量通过（exit 0）：release consistency、core / desktop / agent-bridge / mobile typecheck、Vitest 40 文件 399 测试、desktop & agent-bridge build、Rust check & 23 单测
- [OK] MuMu Android 模拟器逐项实机截屏确认：50% 标签/移动至半屏抽屉、自适应添加文件操作菜单、无残留光标、我的一天对称分组及今天/明天原地滑动切换

### Status

[OK] **Completed**

### Next Steps

- 桌面 ↔ 移动端 WebDAV 双向同步联调与 iOS 冒烟验证
- 准备 `v0.3.0` 发版收口（`npm run bump 0.3.0`、`cargo check`、`CHANGELOG.md`、`npm run check:release` 与 `npm run verify -- --coverage`）


## Session 33: 移动端空态插画、Issue #24 修复、日程两步选区间与双端 Fluent 2 完成音效/分级震动

**Date**: 2026-12-13
**Task**: 移动端空态规范化 + GitHub #24 Android 键盘与滑动修复 + 日程两步日期选择 + Fluent 2 完成音效与分级触觉反馈
**Branch**: `master`

### Summary

补齐移动端微软 Fluent 2 两级空态矢量插画，彻底修复 GitHub Issue #24 反馈的 Android 15+ 键盘遮挡与列表斜滑误触问题，重构日程日期选取为直观的无平移两步区间选法，并完成双端高保真钢片琴完成音效（桌面 Web Audio + 移动端 `expo-audio`）与移动端分级触觉震动。

### Main Changes

- 移动端空态规范（[EmptyStateView.tsx](apps/mobile/src/components/EmptyStateView.tsx)）：新增 7 套 Fluent 2 扁平双色漂浮 Spot 矢量插画（去圆形底盘），覆盖所有空列表页（彩底/壁纸套半透明磨砂卡）与日历局部日程区（月视图 50dp 紧凑 / 周视图 66dp 居中）
- GitHub Issue #24 全量修复：全端 `KeyboardAvoidingView` 统一 `behavior="padding"` 兼容 Android 15+ Edge-to-Edge；`QuickAddBar` 打开选择器前主动 `blur()` + `Keyboard.dismiss()` 并锁定 `editable` 杜绝国产输入法置顶遮挡；`SwipeableTaskCard` 提高横向激活门槛至 `28px` / `52px`，切换 RNGH `FlatList`、关闭 Android `removeClippedSubviews`、上调 `DraggableTaskList` 长按门槛至 `380ms` + `failOffsetX/Y`
- 日程日期选择体验（`SchedulePickerSheet`）：去除首次点击自动平移旧跨度的反直觉行为，改为纯粹两步选法（第一下定单日起点、第二下定结束形成区间，更早日期自动重设起点），并加装 3px Fluent 蓝条明确指示当前编辑行
- 双端完成音效与分级震动（归档任务 `12-13-sound-and-haptics`）：`packages/core` 扩展 `playStepCompletionSound`、`onFeedback` 与 `Settings.hapticsEnabled`；桌面 `sound.ts` 升级为钢片琴物理建模主任务/子步骤双音并支持连点叠加；`scripts/generate-sounds.mjs` 离线生成同配方 `complete.wav` / `step-complete.wav`，移动端接入 `expo-audio`（尊重静音键 + `mixWithOthers` + 旧包优雅降级）与 `Success`/`Selection`/`Light` 分级 `Haptics`，双端设置页补齐开启试听与独立震动开关

### Git Commits

| Hash | Message |
|------|---------|
| `ced4bf2` | feat(mobile): add Fluent 2 SVG spot empty states for calendar and task lists |
| `f565e77` | style(mobile): remove circular backdrop bubble behind empty-state spot illustrations |
| `5e85437` | fix(mobile): resolve Android IME overlap and swipe-vs-scroll gesture conflicts (#24) |
| `605ceb8` | fix(mobile): use explicit Start/End row focus without ping-pong jumping in SchedulePickerSheet |
| `d2d2f80` | fix(mobile): make event date picking pure two-tap range without auto-shifting old span |
| `927aed4` | feat: add Fluent 2 completion chimes and mobile tiered haptic feedback |

### Testing

- [OK] `npm run verify -- --coverage` 全量通过（exit 0）：release consistency、4 个 TypeScript 检查、Vitest 42 文件 405 测试（行覆盖率 87.7%）、desktop & agent-bridge build、Rust check & 23 单测
- [OK] 重新 `expo prebuild` + Gradle 编译带 `expo-audio` 的新版 Android 调试包并实装 MuMu 验证（含设置页开关、空态插画、#24 斜滑防误触、两步日程选区）；同步拉起 Tauri 桌面端联测音效

### Status

[OK] **Completed**

### Next Steps

- 桌面 ↔ 移动端 WebDAV 双向同步联调与 iOS 冒烟验证
- 推进 `v0.3.0` 发版流程（`npm run bump 0.3.0`、`cargo check`、`CHANGELOG.md`、`npm run check:release -- --tag v0.3.0`、归档 `12-07-v030-milestone` 并打 tag）


## Session 34: 补齐 Codex 的 Trellis 项目配置
<!-- trellis-session: v=2 fp=5b40e848157e7965 -->

**Date**: 2026-12-13
**Task**: 补齐 Codex 的 Trellis 项目配置
**Branch**: `master`

### Summary

新增 12 个技能、3 个子代理和 Hooks，保留 Claude Code 与 Antigravity 平台配置。

### Main Changes

- 合并 Codex 模板清单，保留原有项目规范。

### Git Commits

| Hash | Message |
|------|---------|
| `fb11661` | chore(trellis): add Codex skills, agents and hooks alongside existing platforms |

### Testing

- [OK] 三平台识别、54 个模板校验值、TOML 与 JSON 解析、Python 脚本编译、任务上下文校验通过。

### Status

[OK] **Completed**

### Next Steps

- 在 Codex /hooks 中核对授权并验证新会话自动注入。
