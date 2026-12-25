# PRD: English / Simplified Chinese i18n with System Locale Detection

- **Task**: `11-29-i18n-en-zh`
- **Priority**: P1
- **External Trigger**: [AppImage/appimage.github.io#12797](https://github.com/AppImage/appimage.github.io/pull/12797) (AppImageHub catalog inclusion requires English default outside Chinese locales)

---

## 1. Goal & User Value

Make DoLaToDo fully usable in both **English (`en`)** and **Simplified Chinese (`zh-CN`)** across the entire monorepo (`packages/core`, `apps/desktop`, and `apps/mobile`). Outside Chinese OS locales (including Linux `LANG=en_US.UTF-8` / `LANG=C` used in AppImageHub CI), the app launches in idiomatic English by default; under Chinese locales, it continues launching in Simplified Chinese by default; users on both desktop and mobile can switch languages immediately in Settings.

---

## 2. Confirmed Repository Facts

- **Packages affected**:
  - `packages/core/src/`: 13 files contain Chinese user-facing labels/formatters (`model.ts`, `dates.ts`, `recurrence.ts`, `views.ts`, `store.ts`, `syncClient.ts`, `widgetSnapshot.ts`, `themes.ts`, `graphImport.ts`, `cryptoSpec.ts`).
  - `apps/desktop/src/`: 21 React/TS files + `index.html` (`lang="zh-CN"`) + `DateTimePicker.tsx` (hardcoded `react-day-picker/locale/zh-CN`).
  - `apps/desktop/src-tauri/src/`: `lib.rs` (hardcoded Chinese tray menu items `打开主界面` / `快速添加` / `退出`) + backend error strings in `storage.rs`, `sync.rs`, `crypto.rs`, `secret.rs`, `graph.rs`.
  - `apps/mobile/`: 26 screen/component/adapter files including lunar calendar subtitles (`src/utils/lunar.ts`) and custom wheel pickers.
- **Default list storage**: `DEFAULT_LIST_ID = "list_default"` is created with `name: "任务"` in `packages/core/src/model.ts`.
- **Settings persistence**: `Settings` in `packages/core/src/model.ts` is local-only (`settings` is not overwritten by remote WebDAV `mergeDB`, so per-device language preference fits naturally into `Settings`).

---

## 3. Requirements

### R1. Locale Resolution & Settings Contract (`packages/core`)
- Add `language: "system" | "en" | "zh-CN"` to `Settings` (default `"system"`), validated and normalized in `normalizeDb` without breaking legacy `todo-data.json`.
- Locale resolution rule:
  - Explicit `"en"` → `"en"`; explicit `"zh-CN"` → `"zh-CN"`.
  - `"system"` → inspect detected OS/runtime locale string (case-insensitive): if it starts with `zh` (`zh`, `zh-CN`, `zh-Hans`, `zh_CN.UTF-8`, `zh-TW`, `zh-HK`, etc.), resolve to `"zh-CN"`; otherwise **always fall back to `"en"`** (including `C`, `POSIX`, `en_US.UTF-8`, empty, or unknown).
- Provide a zero-dependency, compile-time type-safe shared translation engine in `packages/core/src/i18n/` (`en` and `zh-CN` dictionaries, `t(locale, key, params?)`, and helper hook/selector pattern) so missing keys fail TypeScript compilation.
- Make all core display formatters locale-aware (`dueDateLabel`, `dueLabel`, `dayLabel`, `reminderLabel`, `describeRecurrence`, `WEEKDAY_NAMES`, `SORT_OPTIONS`, `WEEK_START_OPTIONS`, `weekStartsOnLabel`, `plannedRangeTitle`, `sectionsForView`, `headerInfo`, `myDaySuggestionGroups`, `THEME_COLORS` / `THEME_PRESETS` names, `defaultListDisplayName`, `syncClient` messages, `widgetSnapshot`). Keep existing single-argument call sites backward-compatible via optional `locale?: Locale` (defaulting to the active core locale).

### R2. Built-In Default List & User Data Integrity
- Never mutate user-created task titles, notes, group names, or custom list names when switching language.
- For the fixed built-in default list (`id === DEFAULT_LIST_ID`), display `"Tasks"` in `en` and `"任务"` in `zh-CN` whenever its stored name is the default (`"任务"` or `"Tasks"`).
- Default profile fallback display name remains `"DoLaToDo"`.

### R3. Desktop App Localization (`apps/desktop`, React + Rust)
- **Reliable OS locale detection on Linux/Windows/macOS**:
  - Add Tauri command `get_system_locale()` in `apps/desktop/src-tauri/src/lib.rs` that reads `LC_ALL` → `LC_MESSAGES` → `LANG` (Unix/Linux) or `sys-locale` / OS locale fallback, returning `Option<String>` so Linux AppImage under `LANG=en_US.UTF-8` or `LANG=C` deterministically resolves to `"en"` regardless of WebKitGTK's `navigator.language`.
  - Update `document.documentElement.lang` dynamically to `"en"` or `"zh-CN"`.
- **Rust system tray localization**:
  - Initialize tray menu labels (`Open DoLaToDo` / `Quick Add` / `Quit` vs `打开主界面` / `快速添加` / `退出`) using detected system locale at startup.
  - Add Tauri command `set_tray_language(locale: String)` invoked by desktop frontend whenever resolved locale changes so tray menu updates live without restart.
- **Full React UI localization**:
  - Translate every screen, sidebar, view header, suggestion panel, task row, task detail, context menu, quick add, view menu, repeat dialog, confirm dialog, sync dialog, migration wizard, notification title/body, and settings page.
  - Switch `DateTimePicker` (`react-day-picker`) locale dynamically between `enUS` and `zhCN`.
  - Add a **Language / 语言** setting (`Follow system` / `English` / `简体中文`) in `SettingsPage`, taking effect immediately.
- **No leftover Chinese on English first launch**: Under `LANG=en_US.UTF-8` or `LANG=C`, zero Chinese characters may appear on main window, menus, dialogs, or tray.

### R4. Mobile App Localization (`apps/mobile`, Expo / React Native)
- Detect device locale via `Intl.DateTimeFormat().resolvedOptions().locale` (and `Platform`/Expo locale if available) when `settings.language === "system"`.
- Localize all mobile routes and components (`index`, `list/[id]`, `task/[id]`, `search`, `sync`, `settings/{index,profile,week-start,auto-purge}`, `ActionSheet`, `TaskActionSheet`, `ViewMenuSheet`, `MoveToListSheet`, `DatePickerSheet`, `ReminderPickerSheet`, `RepeatPickerSheet`, `TimeWheelPicker`, `SwipeableTaskCard`, `NotesSheetModal`, `DraggableListSection`, `mobileAdapter` / `mobileWebdav` / `mobileCrypto`).
- Add **Language / 语言** nested Page Sheet sub-screen (`apps/mobile/app/settings/language.tsx`, matching `week-start.tsx` & `auto-purge.tsx`) inside Settings.
- Lunar day subtitles in `DatePickerSheet` and `ReminderPickerSheet` render only when active locale is `"zh-CN"` (hidden in `"en"` for clean international calendar display).

### R5. Tests & Verification
- Add Vitest tests verifying:
  1. `resolveLocale` across `"system"`, `"en"`, `"zh-CN"`, `zh_CN.UTF-8`, `zh-Hans`, `en_US.UTF-8`, `C`, `POSIX`, `ja-JP`, empty/undefined.
  2. Exact key parity between `en` and `zh-CN` dictionaries (and non-empty string values).
  3. Localized output of `dueDateLabel`, `dueLabel`, `describeRecurrence`, `sectionsForView`, `weekStartsOnLabel`, and `buildMyDayWidgetSnapshot` in both `en` and `zh-CN`.
- Existing 92 unit tests remain green without regressions.

---

## 4. Out of Scope

- Languages beyond `en` and `zh-CN` (architecture stays extensible for future locales).
- Machine-translating user-entered content (task titles, notes, tags, custom lists/groups).
- Changing WebDAV wire format or MHT1 encryption format.
- Translating Rust low-level internal error strings that are not surfaced on normal UI paths unless easily localized; prioritize all visible UI, tray, dialogs, and user-facing sync/storage messages.

---

## 5. Acceptance Criteria

- [ ] `settings.language` (`"system" | "en" | "zh-CN"`, default `"system"`) is persisted, normalized safely for existing DB files, and synchronized cleanly via core locale state.
- [ ] Under `LANG=en_US.UTF-8` or `LANG=C`, Desktop starts in **English** with zero untranslated Chinese visible across main pane, sidebar, task detail, context menus, dialogs, settings, date picker, and system tray.
- [ ] Under `zh-CN` / `zh_CN.UTF-8`, Desktop and Mobile start in **Simplified Chinese** matching existing copy.
- [ ] Switching language in Settings (Desktop dropdown/radio and Mobile nested Page Sheet) updates all visible UI immediately without restart and persists across app restarts.
- [ ] Mobile calendar pickers display lunar day labels only in `zh-CN` and show English weekday/month/year wheel labels in `en`.
- [ ] All checks pass: `tsc --noEmit` (`core`, `desktop`, `root`, `mobile`), `vitest run` (existing + new i18n tests), desktop `vite build`, and `cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml`.
