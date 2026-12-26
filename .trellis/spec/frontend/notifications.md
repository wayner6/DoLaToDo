# Notifications & App Badge

> Contracts for task reminders and app-icon badges across core, mobile (Expo), and desktop (Tauri).

---

## Core — `packages/core/src/notifications.ts`

Pure logic only; no platform APIs. Every behavior change needs a Vitest case in `tests/notifications.test.ts`.

- `selectPendingReminders(db, { now, maxCount, locale })`
  - returns `[]` when `settings.reminderEnabled` is `false`
  - only active (not deleted, not completed) tasks with a finite `reminderAt > now`
  - sorted by `reminderAt`, then `createdAt`, then `id`
  - capped at `MAX_SCHEDULED_REMINDERS = 60` (iOS allows 64 scheduled notifications; keep 4 slots of headroom)
  - notification identifier is deterministic: `task:<taskId>`
- `computeAppBadgeCount(db)` modes
  - `off` → `0`
  - `all` → all incomplete tasks
  - `overdue_and_today` → incomplete tasks with `dueDate <= today`
- `settings.appBadgeMode` is device-local. `normalizeDb` must fall back to `"all"` for invalid values.

---

## Mobile — `apps/mobile`

- `src/notifications/scheduler.ts` owns scheduling, permissions, the Android channel, and badge sync.
- Reconcile is **idempotent**: compare existing `task:*` notifications by `data.reminderAt`, `content.title`, and `content.body`; cancel changed/removed ones, schedule the rest.
- Trigger reconciliation from `mobileAdapter.onDbSaved` (debounced 250 ms, serialized), app foreground resume, language change, and permission grant.
- Android channel id is `reminders`; recreate it when the locale changes.
- Tapping a reminder routes to `/task/<taskId>` for both cold and warm starts, and must verify the task still exists before navigating.
- Permission UX: request when enabling reminders, setting a reminder, or selecting a non-`off` badge mode; if denied, offer a deep link to OS settings.

---

## Desktop — `apps/desktop`

- Reminder check runs every 30 s **while the app is running**; reminders older than 10 minutes are skipped. Toast content: title = task title, body = `listName · dueLabel`.
- Badge sync runs on DB changes and every 60 s, calling `set_app_badge(count)`.

### ⚠️ Windows dev mode: toasts do not appear

`tauri-plugin-notification` deliberately does **not** set the AppUserModelID when the exe lives under `target/debug` or `target/release` (`desktop.rs` in the plugin). Windows silently drops notifications that have no registered AUMID. Do not spend time debugging toast rendering in `tauri dev` — verify with an installed NSIS/MSI build (`npm run tauri build` + install).

### Windows taskbar overlay badge

- `ITaskbarList3::SetOverlayIcon` renders a **16 DIP** icon. Render at `16 × scale_factor` physical pixels (`badge_overlay_size`) so Windows does not rescale and blur it.
- Use 4× supersampling and fade the red circle to transparent. Never use a white RGB fringe — it becomes a visible white halo.
- Render digits with the system Segoe UI Semibold via `fontdue` (fallback: 5×7 bitmap). Auto-fit 1–3 characters; use `99+` above 99.
- Non-Windows platforms use `window.set_badge_count`.

---

## Verification

- `npx vitest run` (notifications plan selection, 60-cap, badge modes, i18n, normalization)
- `npm --prefix apps/mobile run typecheck`
- desktop `tsc --noEmit` and `cargo check`
- Real toast: `npm run tauri build`, install, then set a reminder 1 minute ahead
