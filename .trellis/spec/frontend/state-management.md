# State Management

> How state is managed in this project.

---

## Overview

A single Zustand store factory (`packages/core/src/store.ts` → `createTodoStore(adapter)`) owns the whole application document across both desktop (`apps/desktop/src/store/useStore.ts`) and mobile (`apps/mobile/src/store/useMobileStore.ts`). The persisted unit is one JSON document (`DB`) written via `PlatformAdapter.saveDb`; the same document is the sync unit for WebDAV.

After every successful `saveDb`, the store invokes the optional `adapter.onDbSaved?.(db)` hook (used on mobile to write a lightweight `widget-snapshot.json` via `buildTodoWidgetSnapshot(db)` for home-screen widgets).

```ts
type DB = {
  schemaVersion: 1;
  deviceId: string;
  lists: TaskList[];
  groups: TaskGroup[];
  tasks: Task[];
  shared: Record<string, { value: unknown; updatedAt: number; updatedBy: string }>;
  settings: Settings; // local only, not synced
};
```

---

## State Categories

| Category | Where | Synced |
|---|---|---|
| Lists, tasks, steps, attachments | `db.lists` / `db.tasks` | Yes (entity LWW merge) |
| List groups | `db.groups`, referenced by `TaskList.groupId` | Yes (entity LWW merge + tombstones) |
| Cross-device preferences (profile, smart-view themes) | `db.shared[key]` | Yes (per-key LWW) |
| Device/UI preferences (theme mode, purge days, WebDAV config, per-view sort, collapsed groups/sections, sidebar width/collapsed, avatar, task ordering/sound/confirm/week-start/smart-list preferences) | `db.settings` | No |
| Transient UI (search open, suggestion panel, editors, dialogs, full-window `settingsOpen`, delete `confirm`) | component `useState` / store UI fields | No |
| Current view / selected task / query | store (`view`, `selectedTaskId`, `query`) | No |

---

## Mutation Contract

Every persisted change goes through `commit`:

```ts
const commit = (fn: (db: DB) => DB, immediate = false) => {
  const next = fn(get().db);
  set({ db: next });
  schedule(next, immediate); // 300 ms debounce → save_db
};
```

- Never mutate objects in place. Return new arrays/objects (`map`, spreads).
- Every entity write must bump `updatedAt`/`updatedBy` via `touch(deviceId)`. This drives sync merge, not wall-clock ordering.
- Deletes are **soft deletes** (`deletedAt`), kept as tombstones for 60 days by `mergeDB`.
- Groups follow the same entity rules as lists. `deleteGroup` tombstones the group and clears `groupId` on its lists **in the same commit** so other devices never lose the lists.
- `reorganizeLists(entries)` is the single entry point for sidebar drag-and-drop: it assigns sequential `order` values and `groupId` across the flattened section order in one commit.
- `reorderGroups(orderedIds)` is the single entry point for group reordering: it assigns sequential `order` values with `touch` in one commit, ignores unknown ids, and leaves unlisted groups untouched. Desktop dnd-kit and mobile long-press drag both call it.
- Repeated tasks: on completion, `buildNextTask` creates the next instance; duplicates are deduped by `occurrenceKey` in `merge.ts`. `recurrence.basis` is `"schedule" | "completion"`.
- One task type: every item is a todo. There is no `kind`, `startDate` or `myDay`, and no conversion code for documents written before these were removed.
- Scheduling (`packages/core/src/domain/schedule.ts`): a todo has a due date (`dueDate`, optional `dueTime`) and, separately, an optional single-day `timeblock` for its planned hours. All-day dates are pure `YYYY-MM-DD` strings to avoid timezone drift. Reminders live in `reminders[]`; `reminderAt` is the next trigger time computed from them, and Microsoft import and the AI tools may set only `reminderAt`.
- `replaceDb` is reserved for sync/import/restore; it persists immediately.

---

## Derived State

Compute, never store:

- Views/counts: `src/lib/views.ts` (`tasksForView`, `smartCounts`).
- Sort order: `sortTasks(tasks, sort)` in `src/lib/views.ts`, keyed per view with `viewKey(view)` and stored in `settings.sortBy`.
- The fixed default list uses `DEFAULT_LIST_ID`; `ensureDefaultList` adds/revives it on load. The sidebar renders it separately from custom lists, and QuickAdd from smart views targets it.
- Sidebar sections: `listSections(lists, groups)` and `moveList(sections, activeId, overId)` in `src/lib/views.ts`; rendering computes them with `useMemo`, never stores them.
- Due labels: `src/lib/dates.ts`.
- Merge outcome / fingerprint: `src/lib/merge.ts`.

Components call these inside `useMemo` keyed by `db` and the relevant view.

---

## Persistence and Sync

- Save pipeline: Zustand → `api.saveDb` (Rust atomic write + daily backup in `storage.rs`); browser fallback uses `localStorage` only when Tauri is unavailable.
- Sync pipeline: `syncNow` → `doSync` (download → `mergeDB` → optional encrypted upload) → `replaceDb`.
- WebDAV credentials/passphrase are stored in Windows Credential Manager, never in `DB`.
- Attachment/theme binaries upload after the main document; missing files are downloaded lazily by `ensureAttachment`.

---

## Scenario: AI agent on the same computer

### 1. Scope / Trigger

AI assistants change todos through the running desktop app, which stays the only writer of `todo-data.json`. They never touch the file or the WebDAV folder.

```text
agent ⇄ stdio ⇄ dolatodo --mcp ⇄ 127.0.0.1:<port> ⇄ running app (Rust) ⇄ Channel ⇄ main WebView: McpServer → useStore.applyAgentChange
```

### 2. Contracts

- `<app_data_dir>/agent.json` (`{port, token}`) exists exactly when AI access is on. The token is new on every start and must be the first line of a connection. Never log it.
- The pipe (`agent/pipe.rs`) knows nothing about todos. If the app is not running it starts it with `--background` (tray only), and it replays `initialize` after the app restarts.
- Tools live in `apps/desktop/src/agent/`. Mutators in `mutations.ts` are pure (`db → {db, result, summary}`) and set `updatedBy` to `db.deviceId`.
- Every write goes through `applyAgentChange`, then `flushSave`, and only then is answered. It lands on the undo stack and triggers sync like a user edit.
- Same defaults as the UI: a due time without `reminders`/`reminderAt` reminds on time; completing uses `completeTaskInDb`.
- Agents cannot change `settings`, `deviceId`, `lastSyncAt`, `shared` or attachments, and cannot rename or delete lists or groups.
- The CSP forbids `new Function`, so `McpServer` gets `passThroughValidator`; zod still validates tool input.

### 3. Error Matrix

| Condition | Result |
|---|---|
| Access is off | JSON-RPC error naming the setting; the app is not started |
| App cannot be started within 30 s | JSON-RPC error asking the user to open it |
| Data failed to load | `APP_NOT_READY` |
| Unknown or deleted task/list/group id | `NOT_FOUND` |
| Invalid field, date, time or name; delete without `confirm: true` | `INVALID_INPUT` |
| User declines a new list/group | `USER_DECLINED`, nothing written |
| Client cannot ask the user | `CONFIRMATION_UNSUPPORTED`, nothing written |

### 4. Tests Required

- `apps/desktop/tests/agent/`: mutators, reminder rules, tool results and errors, confirmation, hub connections.
- Rust `agent` tests: access file, token check, message relay, replayed session.
- By hand on a real build: hidden window, app closed and started by the agent, switch turned off, update while connected.

---

## Common Mistakes

- Mutating `db` directly (React may not re-render; sync fingerprints miss changes).
- Forgetting `touch` → remote devices keep the older value.
- Removing a group by only deleting its entity without clearing `TaskList.groupId`; lists would point at a tombstone (the UI treats them as ungrouped, but the stale id keeps syncing).
- Bypassing `reorganizeLists` when moving lists between groups, which leaves duplicate `order` values.
- Bypassing `reorderGroups` when reordering groups, which leaves duplicate `order` values and unstable sidebar order.
- Storing derived data (counts, filtered lists) in the DB.
- Persisting secrets or WebDAV config into `db.shared` (would sync credentials).
- Calling `commit` inside an effect that depends on `db` → infinite save loop.
- AI tool writes that bypass `applyAgentChange` (no undo, no sync), or that create a list/group without asking the user.
