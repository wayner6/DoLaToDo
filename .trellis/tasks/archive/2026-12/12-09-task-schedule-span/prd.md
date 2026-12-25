# PRD: Unified Point & Span Task Scheduling (日期 / 时间段统一日程模型)

## 1. Goal & User Value

Unify DoLaToDo's task scheduling model so a single task seamlessly supports both:
- **Date Mode (点状 / Deadline)**: Tasks with a single due date/time (e.g., "Submit report by Friday", "Pay credit card on the 15th").
- **Time-block / Span Mode (段状 / Time-block & Multi-day)**: Scheduled events, hourly time-blocks, and multi-day affairs with explicit start and end boundaries (e.g., "10:00–12:00 Architecture Review", "Sep 6 – Sep 7 Beijing Business Trip").

This establishes a clean, TickTick-grade foundation for task editing, reminders, recurrence, My Day/Planned views, Calendar (all-day span banners & time-blocks), AI Agent Bridge, and the upcoming cross-platform Widget redesign.

---

## 2. Requirements

### R1. Unified Data Model (Zero Strong-Type Split, Backward Compatible)
- **R1.1**: Represent both modes with one unified set of optional fields on `Task`:
  - `startDate` (`YYYY-MM-DD`, absent = Point/Date mode; present = Span/Time-block mode)
  - `startTime` (`HH:mm`, active only when `isAllDay = false` in Span mode)
  - `dueDate` (`YYYY-MM-DD`, deadline in Point mode; end date in Span mode)
  - `dueTime` (`HH:mm`, active only when `isAllDay = false`)
  - `isAllDay` (`boolean`, controls day-level vs minute-level precision and calendar placement; defaults to `!startTime && !dueTime` for legacy tasks)
  - `reminders` (`TaskReminder[]`, supporting day-relative, minute-relative, and absolute reminders; automatically synchronizes earliest pending timestamp to legacy `reminderAt` for backward compatibility)
  - `recurrence` (preserves structured `RecurrenceRule` including `cn_workday`, adds `basis?: "schedule" | "completion"`, plus pure RFC 5545 `RRULE` conversion helpers)
- **R1.2**: Pure date strings (`YYYY-MM-DD`) and local wall-clock times (`HH:mm`) prevent cross-timezone date drift on all-day tasks during WebDAV sync.
- **R1.3**: 100% backward compatible with existing `todo-data.json`, WebDAV entity LWW `mergeDB`, and legacy clients.

### R2. Mode Switching, All-Day Toggle & Validation Rules
- **R2.1 (All-Day Toggle Linkage)**:
  - **All-Day ON (`isAllDay = true`)**: Hide `HH:mm` pickers, retain only `YYYY/MM/DD`; calendar renders in top all-day banner strip (spanning across days); reminder presets switch to day-based options ("On the day 09:00", "1 day before 09:00", "Custom date + time").
  - **All-Day OFF (`isAllDay = false`)**: Show `YYYY/MM/DD HH:mm` pickers; calendar renders as timed blocks; reminder presets switch to minute-offset options ("On time (0m)", "5 min before", "15 min before", "30 min before", "1 hour before").
- **R2.2 (Tab Mode Switch Linkage)**:
  - **Date → Time-block**: Auto-populate `startDate` from existing `dueDate` (or today if empty); auto-advance `dueDate`/`dueTime` by default duration (same day when all-day; `+1 hour` when timed, rolling `dueDate` to next day if crossing midnight).
  - **Time-block → Date**: Clear `startDate`/`startTime`; preserve original `startDate` (and `startTime` if timed) as the new `dueDate` (and `dueTime`) so multi-day tasks collapse intuitively to their start day.
- **R2.3 (Boundary Auto-Correction)**:
  - In Time-block mode, always enforce `end >= start`. If the user sets start later than end, automatically shift end forward (preserving prior span duration or defaulting to same day / `+1 hour`) instead of blocking with an error.
- **R2.4 (Clear Action)**:
  - Clicking "Clear" in the unified schedule panel resets `startDate`, `startTime`, `dueDate`, `dueTime`, `reminders`, `reminderAt`, and `recurrence` to empty and restores `isAllDay` to default (`true`).

### R3. Reminder Anchors & Span-Preserving Recurrence
- **R3.1 (Reminder Anchors)**:
  - Date (Point) mode anchors relative reminders to `dueDate` (+ `dueTime`).
  - Time-block (Span) mode anchors relative reminders to `startDate` (+ `startTime`).
  - Notification planner evaluates all active entries in `reminders[]` (falling back to `reminderAt` for legacy tasks).
- **R3.2 (Span-Preserving Recurrence & Basis)**:
  - Point mode advances `dueDate` by recurrence rule.
  - Span mode preserves exact duration (`spanDays = dueDate - startDate`, plus `startTime`/`dueTime`), advances `startDate` by rule, and computes `newDueDate = newStartDate + spanDays`.
  - Support `basis: "schedule"` (default: strictly advance from scheduled anchor regardless of late completion) and `basis: "completion"` (optional: advance from actual completion date, still preserving span duration).
  - Regenerated instances preserve relative `reminders[]` offsets and recalculate `reminderAt` against the new anchor.

### R4. Smart Views, Task Rows & Cross-Day Progress
- **R4.1 (My Day / Tomorrow / Planned Inclusion)**:
  - Any span task satisfying `startDate <= today <= dueDate` automatically appears in **My Day** (when `showDueTodayInMyDay` is enabled), and displays cross-day progress (e.g., `第 2/3 天` / `Day 2/3`) when spanning multiple days.
  - Overdue status is determined by `dueDate < today` (or today past `dueTime` when timed); an in-progress multi-day task is **not** overdue.
  - Planned view sorts/buckets active span tasks cleanly (in-progress tasks bucketed in Today; future span tasks bucketed by `startDate`).
- **R4.2 (Task Row Display — Desktop & Mobile)**:
  - Show formatted schedule labels: point date (`明天 14:00`), same-day time-block (`今天 09:00–11:00`), multi-day all-day (`9/6 – 9/7 · 第 1/2 天`), multi-day timed (`9/6 09:00 – 9/7 18:00`).

### R5. Unified Schedule Picker UI (Desktop & Mobile)
- **R5.1**: Provide a unified TickTick-style schedule panel with **「日期 | 时间段」 (Date | Duration)** tabs, quick date chips, calendar range/single selection, start/end pickers, **All-Day switch**, dynamic **Reminders** selector (supporting multiple reminders), **Repeat** selector (including schedule vs completion basis), and **Clear** button.
- **R5.2**: Integrate into Desktop `TaskDetail` (replacing fragmented separate Due/Reminder/Repeat menus while keeping 1-click access) and Mobile `task/[id].tsx` (upgrading `DatePickerSheet` into a unified `SchedulePickerSheet`).

### R6. Calendar View Upgrade (Desktop & Mobile)
- **R6.1 (Month View)**:
  - Multi-day / all-day span tasks render as continuous horizontal span bars across the week row (with rounded start/end caps and continuation edges when wrapping weeks).
  - Timed tasks render below span bars with start–end time prefix (`09:00`).
  - Dragging a span task to another date on Desktop shifts both `startDate` and `dueDate` together while preserving span duration.
- **R6.2 (Week View)**:
  - Desktop Week view splits into a top **All-Day Banner Row** (rendering all-day & multi-day span bars horizontally across columns) and a scrollable **Hourly Time-Block Grid** (rendering timed tasks positioned by `startTime` and height-scaled by `startTime → dueTime`, with point-timed tasks rendered as compact 30m/slot blocks).
  - Mobile Week/Month agenda displays span tasks on every covered day (`startDate <= selectedDate <= dueDate`) with `第 N/M 天` progress and time-block badges.

### R7. AI Agent Bridge & Testing
- **R7.1**: Extend `apps/agent-bridge` CLI & MCP task create/update/list schemas to accept and return `startDate`, `startTime`, `isAllDay`, `reminders`, and `recurrence.basis` while maintaining full backward compatibility with existing flags (`--due`, `--remind`, `--remind-in`).
- **R7.2**: Full Vitest unit/regression coverage in `packages/core/tests/` (and `apps/agent-bridge/tests/`) for all schedule rules, boundaries, recurrence, reminders, views, and calendar layout algorithms; `npm run verify -- --coverage` must pass cleanly.

---

## 3. Acceptance Criteria

1. Legacy `todo-data.json` tasks load without migration errors; existing `dueDate`/`dueTime`/`reminderAt`/`recurrence` behave identically to before.
2. Switching Date → Time-block auto-populates start & end (same day for all-day; `+1h` for timed); switching Time-block → Date collapses cleanly to `startDate` and clears `startDate`/`startTime`.
3. Toggling All-Day dynamically switches time inputs (`YYYY/MM/DD` vs `YYYY/MM/DD HH:mm`) and reminder option sets (day-based vs minute-offset).
4. Setting start after end automatically shifts end forward preserving span (no blocking validation error).
5. Clicking Clear resets all schedule/reminder/recurrence fields and restores `isAllDay = true`.
6. Completing a 2-day monthly span task (e.g., Sep 6–Sep 7) generates Oct 6–Oct 7 with reminders anchored to the new `startDate`; `basis: "completion"` advances from actual completion date while preserving span.
7. A multi-day span task (`startDate <= today <= dueDate`) appears in My Day with `第 N/M 天` progress and is not marked overdue while in progress.
8. Desktop & Mobile unified schedule pickers allow configuring both Date and Time-block modes cleanly; Calendar renders multi-day span bars in Month view and All-Day banners + Hourly Time-Blocks in Desktop Week view.
9. `apps/agent-bridge` reads and mutates span tasks cleanly without clobbering `settings`/`deviceId`/`lastSyncAt`.
10. `npm run verify -- --coverage` (core, desktop, mobile typecheck, agent-bridge, Rust check/test) passes with zero errors.

---

## 4. Out of Scope (Deferred)

- Third-party external calendar sync (iCal / CalDAV / Google / Outlook subscriptions).
- Resizing time-block duration by dragging bottom edge in hourly grid (click-to-edit in unified panel is in scope; drag-to-move date/hour on Desktop is supported).
- Cross-platform Widget visual redesign (handled next in `12-08-desktop-widget` once this task lands so widgets consume the new unified schedule model directly).
