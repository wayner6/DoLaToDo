# Implementation Plan: English / Simplified Chinese i18n

## Execution Order

### Stage 1: Core i18n Engine & Domain Localization (`packages/core`)
- [ ] Create `packages/core/src/i18n/` (`types.ts`, `locale.ts`, `zh-CN.ts`, `en.ts`, `index.ts`) with full typed dictionaries covering core, desktop, and mobile keys.
- [ ] Export i18n APIs from `packages/core/src/index.ts`.
- [ ] Add `language: LanguageSetting` (`"system" | "en" | "zh-CN"`) to `Settings` & `DEFAULT_SETTINGS` in `packages/core/src/model.ts`, validate in `normalizeDb` (`packages/core/src/store.ts`), and add `displayListName`, `getWeekStartOptions`, `weekStartsOnLabel(pref, locale?)`.
- [ ] Localize `dates.ts`, `recurrence.ts`, `views.ts`, `themes.ts`, `syncClient.ts`, `store.ts`, `widgetSnapshot.ts`, and `graphImport.ts` using optional `locale?: Locale` defaulting to `getActiveLocale()`.

### Stage 2: Desktop Rust Locale Detection & System Tray (`apps/desktop/src-tauri`)
- [ ] Add `detect_os_locale()`, `IS_ZH` atomic state, `get_system_locale`, and `set_tray_language` commands in `apps/desktop/src-tauri/src/lib.rs`.
- [ ] Localize tray menu items (`Open DoLaToDo` / `Quick Add` / `Quit` vs Chinese) both on startup and dynamically via `set_tray_language`.
- [ ] Localize user-facing Rust error strings (`storage.rs`, `sync.rs`, `crypto.rs`, `secret.rs`, `graph.rs`) using the shared `is_zh()` helper.
- [ ] Expose `getSystemLocale` and `setTrayLanguage` in `apps/desktop/src/lib/api.ts`.

### Stage 3: Desktop React UI (`apps/desktop/src`)
- [ ] Add `apps/desktop/src/lib/useI18n.ts` hook and update `apps/desktop/index.html` (`lang="en"`).
- [ ] Wire startup OS locale fetch (`api.getSystemLocale()`), `document.documentElement.lang`, `api.setTrayLanguage(locale)`, and notification strings in `apps/desktop/src/App.tsx`.
- [ ] Localize all desktop components:
  - `Sidebar.tsx`, `GroupRow.tsx`
  - `MainPane.tsx`, `QuickAdd.tsx`, `TaskRow.tsx`, `SectionHeader.tsx`, `SuggestionPanel.tsx`, `ViewMenu.tsx`
  - `TaskDetail.tsx`, `TaskContextMenu.tsx`, `DateTimePicker.tsx` (switch `react-day-picker` `enUS`/`zhCN`), `RepeatDialog.tsx`
  - `SettingsPage.tsx` (add **Language / 语言** selector), `SyncDialog.tsx`, `MigrationWizard.tsx`, `ConfirmDialog.tsx`, `Modal.tsx`, `ToggleSwitch.tsx`

### Stage 4: Mobile App Localization (`apps/mobile`)
- [ ] Add `apps/mobile/src/hooks/useI18n.ts` and sync active locale on startup/settings change in `apps/mobile/app/_layout.tsx`.
- [ ] Add `apps/mobile/app/settings/language.tsx` nested Page Sheet screen and register in `apps/mobile/app/settings/_layout.tsx` & `apps/mobile/app/settings/index.tsx`.
- [ ] Localize all mobile screens & adapters:
  - `app/index.tsx`, `app/list/[id].tsx`, `app/task/[id].tsx`, `app/search.tsx`, `app/sync.tsx`
  - `app/settings/{index,profile,week-start,auto-purge}.tsx`
  - `src/components/{ActionSheet,TaskActionSheet,ViewMenuSheet,MoveToListSheet,DatePickerSheet,ReminderPickerSheet,RepeatPickerSheet,TimeWheelPicker,SwipeableTaskCard,NotesSheetModal,DraggableListSection}.tsx` (hide lunar subtitles in `en`)
  - `src/adapter/{mobileAdapter,mobileWebdav,mobileCrypto}.ts`

### Stage 5: Tests, Audit & Full Verification
- [ ] Add `tests/i18n.test.ts` testing locale resolution (`system` + `zh*` / `en*` / `C` / `POSIX` / overrides), dictionary key parity (`en` === `zh-CN`), and localized core formatters.
- [ ] Update existing tests that assert Chinese strings to explicitly pin `setActiveLocale("zh-CN")` in `beforeEach` (so Ubuntu GitHub Actions CI passes regardless of runner `LANG`).
- [ ] Run automated static scan for leftover untranslated Chinese UI literals across `apps/desktop/src` and `apps/mobile` (excluding `zh-CN.ts` and comments).
- [ ] Run full validation commands below.

---

## Validation Commands

```powershell
# 1. All TypeScript checks
$env:PATH = "C:\Users\zhanglei\AppData\Local\Volta\tools\image\node\20.19.5;" + $env:PATH
node_modules/.bin/tsc.cmd --noEmit -p packages/core/tsconfig.json
node_modules/.bin/tsc.cmd --noEmit -p apps/desktop/tsconfig.json
node_modules/.bin/tsc.cmd --noEmit -p tsconfig.json
apps/mobile/node_modules/.bin/tsc.cmd --noEmit -p apps/mobile/tsconfig.json

# 2. Unit tests (run with BypassSandbox on Windows; also verify under LANG=en_US.UTF-8)
node node_modules/vitest/vitest.mjs run

# 3. Desktop production build (BypassSandbox on Windows)
npm run build

# 4. Rust backend check
cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml
```

---

## Risky Files & Rollback Points

- **High-impact shared files**: `packages/core/src/model.ts`, `packages/core/src/dates.ts`, `packages/core/src/views.ts`, `packages/core/src/recurrence.ts` — keep `locale` parameter optional so existing callers and tests don't break silently.
- **CI Ubuntu locale hazard**: GitHub Actions Ubuntu runs under `en_US.UTF-8`. Existing tests in `tests/grouping.test.ts`, `tests/recurrence.test.ts`, `tests/settings-preferences.test.ts` assert Chinese strings — explicitly set `setActiveLocale("zh-CN")` in those test files and verify `vitest` passes under both `en` and `zh-CN` defaults.
- **Rollback points**: Commit logically after Stage 1+2+3 (Core + Desktop + Rust) or after all 5 stages pass full verification so reverting is atomic and safe.
