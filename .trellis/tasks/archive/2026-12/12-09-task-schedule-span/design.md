# Technical Design: Unified Point & Span Task Scheduling

## 1. Data Model & Contracts (`packages/core/src/domain/model.ts`)

### 1.1 Extended `Task` & `TaskReminder` Types

```ts
export type TaskReminder =
  | { kind: "offset"; minutes: number }            // e.g. 0 (on time), -5, -15, -30, -60
  | { kind: "dayOffset"; days: number; time: string } // e.g. { days: 0, time: "09:00" }, { days: -1, time: "09:00" }
  | { kind: "absolute"; at: number };              // custom epoch ms

export type RecurrenceBasis = "schedule" | "completion";

export interface RecurrenceRule {
  freq: RecurrenceFreq;
  interval: number;
  byWeekday?: number[];
  anchorDay?: number;
  anchorMonth?: number;
  endDate?: string;
  totalOccurrences?: number;
  occurrenceIndex?: number;
  /** Default "schedule". "completion" advances next occurrence from actual completion date. */
  basis?: RecurrenceBasis;
}

export interface Task {
  // ...existing fields...
  startDate?: string;          // YYYY-MM-DD. Absent => Date (point) mode; present => Time-block (span) mode
  startTime?: string;          // HH:mm. Active when !isAllDay && startDate is set
  dueDate?: string;            // YYYY-MM-DD. Deadline (point) or End date (span)
  dueTime?: string;            // HH:mm. Active when !isAllDay
  isAllDay?: boolean;          // Undefined legacy tasks derive as (!startTime && !dueTime)
  reminders?: TaskReminder[];  // Multi-reminder source of truth
  reminderAt?: number;         // Synchronized earliest pending/resolved ms timestamp for legacy compatibility
  recurrence?: RecurrenceRule;
}
```

### 1.2 Why Pure `YYYY-MM-DD` + `HH:mm` Instead of Raw Timestamps?
- Satisfies spec constraint 4.2: all-day tasks (`2025-09-06` to `2025-09-07`) never shift by ±1 day when synced across devices in different timezones.
- 100% compatible with existing `dueDate` / `dueTime` storage, `agent-bridge`, and `mergeDB` (entity-level LWW needs zero merge changes; `fingerprint()` automatically covers all task properties).
- `reminderAt` remains synchronized whenever schedule/reminders change so older clients or single-reminder consumers never lose notifications.

---

## 2. Core Schedule Engine (`packages/core/src/domain/schedule.ts`)

Create a dedicated, side-effect-free module exported from `@dolatodo/core` with complete unit test coverage:

### 2.1 Mode & Precision Derivation
- `export type ScheduleMode = "date" | "span";`
- `getTaskScheduleMode(task): ScheduleMode` → `task.startDate ? "span" : "date"`.
- `isTaskAllDay(task): boolean` → `task.isAllDay ?? (!task.startTime && !task.dueTime)`.
- `getTaskSpanDays(task): number` → `0` if point task or missing dates; else `Math.max(0, daysBetweenISO(startDate, dueDate))` (inclusive days = `spanDays + 1`).
- `getSpanDayProgress(task, dateISO): { current: number; total: number } | null` → returns `{ current, total }` when `startDate && dueDate && dueDate > startDate && startDate <= dateISO && dateISO <= dueDate`.

### 2.2 Normalization & Boundary Auto-Correction
- `normalizeTaskSchedule(input: TaskSchedulePatch, prev?: TaskScheduleSnapshot): TaskSchedulePatch`
  - Enforces `isAllDay = true` clears `startTime` & `dueTime`.
  - Enforces `dueDate >= startDate` in span mode:
    - If `startDate` moved past `dueDate`: shift `dueDate = addDaysISO(startDate, prevSpanDays)` (preserving original day span).
    - If `startDate === dueDate` and `!isAllDay` and `startTime >= dueTime`: shift `dueTime = startTime + prevMinutes (or +60m)`, rolling `dueDate` to `+1 day` if crossing `24:00`.
    - If user moves `dueDate` earlier than `startDate`: pull `startDate = dueDate` (or clamp `dueDate = startDate` when editing end directly — specifically, moving start pushes end forward; moving end before start clamps end to start / `start + 1h` so start never silently jumps backward unexpectedly).
  - Recomputes `reminderAt` from `resolveTaskReminderTimestamps(normalized)`.

### 2.3 Mode Switching & All-Day Toggle Helpers
- `switchScheduleMode(cur: TaskSchedule, target: ScheduleMode, today = todayISO()): TaskSchedule`
  - `"date" → "span"`:
    - `startDate = cur.dueDate ?? today`
    - If all-day: `dueDate = startDate`, `startTime = undefined`, `dueTime = undefined`.
    - If timed: `startTime = cur.dueTime ?? nextHourHHmm()`, `end = addMinutesToDateTime(startDate, startTime, 60)` → sets `dueDate = end.iso`, `dueTime = end.time`.
  - `"span" → "date"`:
    - `dueDate = cur.startDate ?? cur.dueDate ?? today`
    - `dueTime = cur.isAllDay ? undefined : (cur.startTime ?? cur.dueTime)`
    - `startDate = undefined`, `startTime = undefined`.
- `toggleScheduleAllDay(cur: TaskSchedule, nextAllDay: boolean): TaskSchedule`
  - `false → true`: clear `startTime`/`dueTime`; map any `"offset"` reminders to `{ kind: "dayOffset", days: 0, time: "09:00" }` (deduped).
  - `true → false`: populate default times (`09:00` in date mode; `09:00`–`10:00` in span mode); map any `"dayOffset"` reminders with `days === 0` to `{ kind: "offset", minutes: 0 }` and `days < 0` to appropriate minute offset or keep clean default `{ kind: "offset", minutes: 0 }`.
- `clearTaskSchedule(): TaskSchedulePatch` → `{ startDate: undefined, startTime: undefined, dueDate: undefined, dueTime: undefined, isAllDay: true, reminders: undefined, reminderAt: undefined, recurrence: undefined }`.

### 2.4 Reminder Resolution & Anchors
- `getReminderAnchor(task): { date: string; time?: string } | null`
  - Span mode (`task.startDate`): `{ date: task.startDate, time: isAllDay ? undefined : task.startTime }`.
  - Date mode (`!task.startDate`): `task.dueDate ? { date: task.dueDate, time: isAllDay ? undefined : task.dueTime } : null`.
- `resolveReminderTimestamp(reminder: TaskReminder, task): number | null`
  - `"absolute"` → `reminder.at`.
  - `"dayOffset"` → `localTimestamp(addDaysISO(anchor.date, reminder.days), reminder.time)`.
  - `"offset"` → `localTimestamp(anchor.date, anchor.time ?? "09:00") + reminder.minutes * 60_000`.
- `resolveTaskReminderTimestamps(task): number[]` → sorted unique valid timestamps; falls back to `[task.reminderAt]` when `reminders` is absent.
- `primaryReminderAt(task, now?): number | undefined` → earliest future timestamp (or earliest overall if all past) written to `task.reminderAt`.

### 2.5 Recurrence Upgrade (`packages/core/src/domain/recurrence.ts`)
- `nextDateForTask(task, completedDateISO?: string)`:
  - Anchor date:
    - If `task.recurrence.basis === "completion"`: `completedDateISO ?? todayISO()`.
    - Else (`"schedule"` default): `task.startDate ?? task.dueDate ?? todayISO()`.
  - Calls `nextOccurrence(anchor, rule)`.
- `buildNextTask(deviceId, task, nextAnchorISO)`:
  - **Point task** (`!task.startDate`): `dueDate = nextAnchorISO`, preserves `dueTime`, `isAllDay`.
  - **Span task** (`task.startDate`):
    - `spanDays = task.dueDate ? Math.max(0, daysBetweenISO(task.startDate, task.dueDate)) : 0`.
    - `startDate = nextAnchorISO`, `dueDate = addDaysISO(nextAnchorISO, spanDays)`, preserves `startTime`, `dueTime`, `isAllDay`.
  - **Reminders**: preserves relative `reminders[]` (`offset` / `dayOffset`); shifts any `"absolute"` reminder by day delta from old anchor; recomputes `reminderAt` from new anchor!
  - `occurrenceKey = "${seriesId}:${nextAnchorISO}"`.
- **RRULE Interop Helpers** (`toRRule(rule): string | null`, `fromRRule(str): RecurrenceRule | null`):
  - Pure RFC 5545 serialization/parsing for `DAILY`/`WEEKLY`/`MONTHLY`/`YEARLY` (`INTERVAL`, `BYDAY`, `UNTIL`, `COUNT`); `cn_workday` maps cleanly to `X-MHT-FREQ=CN_WORKDAY` or returns `null` in strict mode.

### 2.6 Views, Notifications & Formatting
- **`views.ts`**:
  - `isTaskActiveOnDate(task, iso)`:
    - Span task (`startDate && dueDate`): `startDate <= iso && iso <= dueDate`.
    - Point task: `dueDate === iso`.
  - `isTaskOverdueOnDate(task, today, now?)`:
    - `dueDate < today`, or (`dueDate === today && !isAllDay && dueTime && isOverdue(dueDate, dueTime)`). Never overdue while `startDate <= today < dueDate`.
  - `isTaskInMyDay(task, today, options)`:
    - `task.myDay === today`
    - OR (`includeDueToday && isTaskActiveOnDate(task, today)`) — ensures multi-day tasks stay visible on every active day!
    - OR (`includeOverdue && !task.completed && isTaskOverdueOnDate(task, today)`).
  - `isTaskInTomorrow(task, tomorrow, includeDueTomorrow)`:
    - `task.myDay === tomorrow || (includeDueTomorrow && isTaskActiveOnDate(task, tomorrow))`.
  - `plannedBucketKey(task, today)`:
    - If overdue → `"overdue"`.
    - If active today (`isTaskActiveOnDate(task, today)`) → `"today"`.
    - Else bucket by `task.startDate ?? effectiveDate(task)` (so upcoming multi-day events appear under their start bucket rather than hiding until end day!).
- **`notifications.ts`**:
  - `selectPendingReminders` iterates every resolved timestamp in `resolveTaskReminderTimestamps(task)` (notification id `task:${task.id}:${idx}` when multiple reminders exist, keeping `task:${task.id}` for single/legacy reminder) so multi-reminder tasks trigger every configured alert within the 60-slot iOS cap.
- **`dates.ts`**:
  - `formatTaskScheduleLabel(task, locale, today?)` → unified compact formatter:
    - Point all-day: `明天` / `9月6日`
    - Point timed: `今天 14:00`
    - Same-day span timed: `今天 09:00–11:00`
    - Multi-day all-day: `9/6 – 9/7` (+ optional `第 1/2 天` badge)
    - Multi-day timed: `9/6 09:00 – 9/7 18:00`

### 2.7 Calendar Layout Engine (`packages/core/src/domain/calendar.ts`)
Add pure, tested calendar span/time-block layout helpers shared by Desktop & Mobile:
- `groupTasksByCalendarDate(db, options)`:
  - Expands any span task (`startDate`..`dueDate`) into every covered date cell (clamped safely to max 366 days per task to guard malformed data), preserving stable sorting (all-day spans first, then timed by `startTime ?? dueTime`, then importance & order).
- `buildWeekSpanLanes(tasks, weekDates: string[]): CalendarSpanSegment[]`:
  - Computes non-overlapping horizontal lane assignments (`lane: 0, 1, 2...`, `startCol: 0..6`, `spanCols: 1..7`, `continuesBefore: boolean`, `continuesAfter: boolean`) for all-day / multi-day span tasks in a 7-day week row! Used identically by Desktop Month View (per week row) and Desktop Week View (top All-Day Banner strip).
- `buildDayTimeBlocks(tasks, dateISO): CalendarTimeBlock[]`:
  - For non-all-day tasks on a day, computes `{ task, startMinutes, endMinutes, column, totalColumns }` with greedy overlap column packing so simultaneous meetings sit side by side cleanly (point timed tasks default to 30m visual block height).

---

## 3. UI Architecture

### 3.1 Desktop (`apps/desktop`)
1. **New `SchedulePopover.tsx`** (`apps/desktop/src/components/ui/SchedulePopover.tsx`):
   - Portaled popover anchored to TaskDetail's unified Schedule row (and usable from TaskContextMenu / QuickAdd).
   - Structure matching the user's TickTick-style spec:
     - Top segmented Tab: **日期 (Date)** | **时间段 (Time-block)**
     - Quick preset chips in Date mode (`今天 / 明天 / 下周`)
     - Calendar grid (single-day select in Date mode; start–end range highlight in Time-block mode)
     - Time-block mode: **开始** (`YYYY/MM/DD` + optional `HH:mm`) & **结束** (`YYYY/MM/DD` + optional `HH:mm`) rows
     - Date mode: optional **时间** (`HH:mm`) when All-Day is OFF
     - **全天** toggle switch (`ToggleSwitch`)
     - **提醒** row (opens dynamic sub-menu based on `isAllDay`, supports selecting multiple presets or custom time, displays selected chips)
     - **重复** row (opens repeat selector with presets + custom `RepeatDialog` upgraded with **按计划 / 按完成日期** basis toggle)
     - Footer: **清除** (left danger/muted text) + **取消 / 确定** (right primary action)
2. **`TaskDetail.tsx`**:
   - Keeps familiar visual rhythm while consolidating schedule editing into a crisp **日程 / 时间** summary card (clicking opens `SchedulePopover` at the relevant tab/section, plus quick clear `×`), showing active mode, date/range, all-day/time, reminders summary, and recurrence description + basis.
3. **`TaskRow.tsx`**:
   - Uses `formatTaskScheduleLabel(task, locale)` and renders a subtle accent pill for `第 N/M 天` when active on a multi-day span.
4. **`CalendarView.tsx`**:
   - **Month View**: renders each week row with an upper **span-bar overlay layer** (`buildWeekSpanLanes` for multi-day/all-day span bars) and per-day cells below for single-day items. Dragging a span task to another cell shifts `startDate` & `dueDate` together by `dayDelta`!
   - **Week View**:
     - Sticky 7-column day header + **All-Day Banner Strip** (using `buildWeekSpanLanes` for multi-day & all-day tasks).
     - Scrollable **24-hour Time-Block Grid** (`00:00–24:00`, auto-scrolled to `08:00` or current time with live red current-time indicator line) rendering `buildDayTimeBlocks` with side-by-side overlap layout. Dragging a time-block onto another day/hour updates `startDate`/`startTime`/`dueDate`/`dueTime` preserving duration!

### 3.2 Mobile (`apps/mobile`)
1. **New `SchedulePickerSheet.tsx`** (replaces/upgrades `DatePickerSheet.tsx` + `ReminderPickerSheet.tsx` integration):
   - Bottom sheet with **「日期 | 时间段」** segmented tabs, calendar range/single selection, start/end date & time wheel triggers, **全天** switch, dynamic **提醒** multi-select presets, **重复** trigger (upgrading `RepeatPickerSheet.tsx` with `basis: "schedule" | "completion"`), and **清除** button.
2. **`app/task/[id].tsx` & `SwipeableTaskCard.tsx`**:
   - Unified schedule display & `SchedulePickerSheet` integration; task cards show formatted time-block & `第 N/M 天` progress pill.
3. **`CalendarPanel.tsx`**:
   - Month & Week grids display span indicators across every covered day; tapping any covered date shows the span task in the Agenda with its range & `第 N/M 天` badge.

### 3.3 Agent Bridge (`apps/agent-bridge`)
- Extend `mutations.ts` (`createTask` / `updateTask`), `cli.ts` (`--start`, `--start-time`, `--all-day`, `--repeat-basis`), and `mcp-tools.ts` (`startDate`, `startTime`, `isAllDay`, `reminders`, `recurrenceBasis`) using `@dolatodo/core`'s `normalizeTaskSchedule` and `buildNextTask`.
- Preserves existing `settings`, `deviceId`, `lastSyncAt`, and single-reminder `--remind` / `--remind-in` flags.

---

## 4. Compatibility & Rollback

- **Schema version**: stays `schemaVersion: 1` (all new fields on `Task` and `RecurrenceRule` are optional).
- **Old documents**: `normalizeDb` validates optional fields (`startDate`, `startTime`, `isAllDay`, `reminders`, `recurrence.basis`) and leaves untouched legacy tasks 100% intact.
- **Sync**: `mergeDB` uses entity-level LWW on `Task` (`updatedAt` / `updatedBy`) — automatically syncs all new fields across Desktop, Mobile, and Agent Bridge without conflict.
- **Rollback**: Each phase is self-contained and committed incrementally (Core → Desktop Picker/Views → Mobile Picker/Views → Calendar Span/Time-Blocks → Agent Bridge); reverting any UI phase never breaks stored data.
