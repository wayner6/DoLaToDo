# Implementation Plan: Unified Point & Span Task Scheduling

## Execution Phases

### Phase 1: Core Data Model, Schedule Engine, Recurrence & Views (`packages/core`)
- [x] **1.1 Data Model & Normalization** (`packages/core/src/domain/model.ts`, `store/store.ts`):
  - Add `TaskReminder`, `RecurrenceBasis`, and optional `startDate`, `startTime`, `isAllDay`, `reminders` on `Task` and `basis` on `RecurrenceRule`.
  - Update `createTask`, `addTask` input signature, `updateTask` (schedule normalization hook), and `normalizeDb` sanitization.
- [x] **1.2 Unified Schedule Engine** (`packages/core/src/domain/schedule.ts`, exported in `index.ts`):
  - Implement `getTaskScheduleMode`, `isTaskAllDay`, `getTaskSpanDays`, `getSpanDayProgress`, `normalizeTaskSchedule`, `switchScheduleMode`, `toggleScheduleAllDay`, `clearTaskSchedule`, `getReminderAnchor`, `resolveTaskReminderTimestamps`, `primaryReminderAt`.
- [x] **1.3 Recurrence & RRULE Helpers** (`packages/core/src/domain/recurrence.ts`):
  - Support span duration preservation in `buildNextTask`, `basis: "schedule" | "completion"` in `nextDateForTask` + `store.ts` (`toggleComplete`), relative reminder recalculation, and `toRRule`/`fromRRule` interop helpers.
- [x] **1.4 Views, Dates, Notifications & Calendar Layout** (`dates.ts`, `views.ts`, `notifications.ts`, `calendar.ts`, `widgetSnapshot.ts`):
  - Implement `formatTaskScheduleLabel`, `isTaskActiveOnDate`, `isTaskOverdueOnDate`, My Day / Tomorrow / Planned span inclusion & `第 N/M 天` progress.
  - Multi-reminder scheduling in `selectPendingReminders`.
  - Span expansion in `groupTasksByCalendarDate`, horizontal lane packer `buildWeekSpanLanes`, and hourly overlap packer `buildDayTimeBlocks`.
- [x] **1.5 Bilingual i18n & Unit Tests** (`packages/core/src/i18n/{zh-CN,en}.ts`, `packages/core/tests/schedule.test.ts` + updates to `recurrence.test.ts`, `calendar.test.ts`, `notifications.test.ts`, `views.test.ts`):
  - Add all bilingual keys for Date/Time-block tabs, All-Day, dynamic reminder presets, repeat basis, and cross-day progress.
  - Write thorough unit tests covering every rule and edge case (midnight rollover, Feb 29/month-end span recurrence, completion-basis recurrence, multi-reminder anchors, multi-day My Day inclusion, lane & overlap packing).
  - **Gate 1**: `npx tsc --noEmit -p packages/core/tsconfig.json` and `npm run test:coverage` green.

---

### Phase 2: Desktop Unified Schedule Panel & Task Views (`apps/desktop`)
- [x] **2.1 Unified `SchedulePopover`** (`apps/desktop/src/components/ui/SchedulePopover.tsx`, `styles.css`):
  - Build Date | Time-block dual-tab popover with range calendar picker, start/end inputs, All-Day switch, dynamic multi-reminder selector, Repeat selector, and Clear button.
- [x] **2.2 Upgrade `RepeatDialog`, `TaskDetail`, `TaskRow` & `TaskContextMenu`**:
  - Add `basis` (`按计划重复` / `按完成日期重复`) toggle to `RepeatDialog.tsx`.
  - Wire `SchedulePopover` into `TaskDetail.tsx` with clear schedule summary card.
  - Render time-block range & `第 N/M 天` progress badge in `TaskRow.tsx`.
  - **Gate 2**: `npx tsc --noEmit` + `npm test` green.

---

### Phase 3: Desktop Calendar Span Banners & Hourly Time-Block Grid (`apps/desktop`)
- [x] **3.1 Month View Span Bars** (`apps/desktop/src/components/calendar/CalendarView.tsx`, `styles.css`):
  - Render multi-day & all-day span tasks as continuous horizontal bars across each week row via `buildWeekSpanLanes`.
  - Dragging a span task onto another day shifts both `startDate` and `dueDate` preserving duration.
- [x] **3.2 Week View All-Day Strip + Hourly Time-Block Grid**:
  - Split Week View into sticky day header + All-Day horizontal span banner row + scrollable 24h time-block grid (`buildDayTimeBlocks`) with live current-time line and drag-to-reschedule (day & hour).
  - **Gate 3**: Desktop build (`npm run build --workspace=@dolatodo/desktop`) + manual UI visual QA via dev server.

---

### Phase 4: Mobile Unified Schedule Picker, Task Cards & Calendar (`apps/mobile`)
- [x] **4.1 Unified `SchedulePickerSheet` & `RepeatPickerSheet` Upgrade**:
  - Create `apps/mobile/src/components/SchedulePickerSheet.tsx` with Date | Time-block tabs, All-Day switch, dynamic reminders, repeat basis, and Clear action.
  - Wire into `apps/mobile/app/task/[id].tsx` and update `RepeatPickerSheet.tsx`.
- [x] **4.2 Mobile Task Card & Calendar Updates**:
  - Update `SwipeableTaskCard.tsx` and `CalendarPanel.tsx` to display time-block ranges, cross-day `第 N/M 天` badges, and span coverage across calendar days.
  - **Gate 4**: `npm run mobile:typecheck` green.

---

### Phase 5: Agent Bridge Compatibility & Full Verification (`apps/agent-bridge` + Monorepo)
- [x] **5.1 Agent Bridge Support** (`apps/agent-bridge/src/{mutations,cli,cli-args,mcp-tools}.ts`, `tests/`):
  - Support `startDate`, `startTime`, `isAllDay`, `reminders`, `recurrenceBasis` in CLI & MCP tools, reusing core normalization and span-preserving `buildNextTask`.
  - Add unit/integration tests verifying LWW preservation and span recurrence via bridge.
- [x] **5.2 Full-Scope Quality Gate & Spec Update**:
  - Run `npm run verify -- --coverage` (all Vitest workspaces, coverage thresholds, desktop tsc/build, mobile typecheck, agent-bridge typecheck/test/build, Rust cargo check/test).
  - Update `.trellis/spec/frontend/` with the new unified schedule model contract.

---

## Validation Commands

```bash
npm run verify -- --coverage
npm run agent:typecheck
npm run agent:test
npm run mobile:typecheck
```

## Rollback Points

- Each phase leaves the repository compiling and all tests green.
- If Desktop Hourly Week Grid requires iteration, Month View span bars + Unified Schedule Picker remain independently functional and shippable.
