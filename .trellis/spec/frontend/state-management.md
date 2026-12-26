# State Management

> How state is managed in this project.

---

## Overview

A single Zustand store factory (`packages/core/src/store.ts` → `createTodoStore(adapter)`) owns the whole application document across both desktop (`apps/desktop/src/store/useStore.ts`) and mobile (`apps/mobile/src/store/useMobileStore.ts`). The persisted unit is one JSON document (`DB`) written via `PlatformAdapter.saveDb`; the same document is the sync unit for WebDAV.

After every successful `saveDb`, the store invokes the optional `adapter.onDbSaved?.(db)` hook (used on mobile to write a lightweight `widget-snapshot.json` via `buildMyDayWidgetSnapshot(db)` for home-screen widgets).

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
| Cross-device preferences (view themes for My Day and other smart views) | `db.shared[key]` | Yes (per-key LWW) |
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
- Repeated tasks: on completion, `buildNextTask` creates the next instance; duplicates are deduped by `occurrenceKey` in `merge.ts`. Span tasks (`startDate` present) preserve exact day duration (`dueDate - startDate`) and support `recurrence.basis: "schedule" | "completion"`.
- One task type: `Task.kind` is always `"todo"` and is kept only so documents match v0.8.1 and older. Old events (`kind: "event"` or a `startDate`) are converted by the pure function `convertLegacyEvent` (`packages/core/src/domain/legacyEvent.ts`), called from `normalizeDb` and `repairOrphans`, so loading, merging and restoring all give the same result. It must stay deterministic and must not bump `updatedAt`, or devices would keep re-uploading.
- Unified Point & Span scheduling (`packages/core/src/domain/schedule.ts`): `startDate` absent = Date (point) mode (reminders anchored to `dueDate`), `startDate` present = Time-block (span) mode (reminders anchored to `startDate`). All-day tasks use pure `YYYY-MM-DD` strings to avoid timezone drift; multi-reminders live in `reminders[]` while `reminderAt` is kept synchronized to the earliest pending timestamp for legacy compatibility.
- `replaceDb` is reserved for sync/import/restore; it persists immediately.

---

## Derived State

Compute, never store:

- Views/counts/suggestions: `src/lib/views.ts` (`tasksForView`, `smartCounts`, `myDaySuggestionGroups`).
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

## Scenario: External AI agent as a third sync client

### 1. Scope / Trigger

External agents (Hermes/OpenClaw on a cloud server, Claude Code on a PC) maintain todos through `apps/agent-bridge`, exposed as the `todo` CLI and a `todo-mcp` MCP server. The bridge is not part of the apps; it is another WebDAV sync client. Any change to this contract affects desktop, mobile and every agent.

### 2. Signatures

```ts
// apps/agent-bridge public surface
loadConfig(env?): BridgeConfig            // WebDAV env required
readRemote(config, transport?): Promise<{ db: DB; etag: string | null }>
mutateRemote<T>(config, mutator: (db: DB) => MutationOutcome<T>, options?): Promise<MutateRemoteOutcome<T>>
completeTask(db, id, completed, agentId): MutationOutcome<Task>
createList(db, { name, groupId? }, agentId): MutationOutcome<TaskList>  // MCP elicitation / CLI --confirm first
createGroup(db, { name }, agentId): MutationOutcome<TaskGroup>        // MCP elicitation / CLI --confirm first
```

`MutationOutcome<T> = { db: DB; result: T; summary: { action, taskIds, details? } }`.

### 3. Contracts

- Data source: `TODO_WEBDAV_URL` / `TODO_WEBDAV_USER` / `TODO_WEBDAV_PASSWORD`; plain JSON `data.json` only.
- Identity: `TODO_AGENT_ID` (default `agent:unknown`) becomes `updatedBy` on every touched entity.
- Every touched entity: `updatedAt = max(now, previous + 1)`.
- Writes start from the downloaded remote document, then go through core `doSyncWith` (ETag `If-Match`, single 412 re-merge + retry).
- Never change `settings`, `deviceId`, or `lastSyncAt`; never hard-delete. Lists/groups are add-only: `createList`/`createGroup` append one entity (trimmed, case-insensitively unique among active peers, `order = max(active order) + 1`) only after the user confirms; rename/delete stay out of scope.
- Completing an incomplete recurring task appends `buildNextTask` unless an active task with the same `occurrenceKey` exists (same as `toggleComplete`).
- Merge remains entity-level last-writer-wins; agents must read before write and avoid tasks the user is editing.

### 4. Validation & Error Matrix

| Condition | Result |
|---|---|
| WebDAV env missing | `CONFIG_MISSING` before any fetch; message tells the user to enable WebDAV sync and name the three env vars |
| Remote body is not JSON | `ENCRYPTED_OR_INVALID_REMOTE`; E2E encryption is unsupported by the bridge |
| Remote document missing | `REMOTE_NOT_FOUND`; do not create a default document |
| 401/403 | `AUTH_FAILED`; credentials redacted from messages |
| 412 after one retry | `CONFLICT` |
| Unknown task/list id | `NOT_FOUND` |
| Unknown/deleted group id on list creation | `NOT_FOUND` |
| Duplicate list/group name (case-insensitive) | `INVALID_INPUT`; message names the existing id |
| Invalid field/date/time, empty or >100-char structure name | `INVALID_INPUT` |
| User declines/cancels, or CLI misses `--confirm` | `USER_DECLINED` before any fetch |
| MCP client cannot elicit confirmation | `CONFIRMATION_UNSUPPORTED` before any fetch |

### 5. Good/Base/Bad Cases

- Good: agent reads the remote, mutates the downloaded DB, uploads through `doSyncWith`; settings untouched.
- Base: concurrent client edit between download and upload → merge + If-Match retry; documented LWW may drop one entity's fields.
- Bad: building a fresh `createDB()` for the upload (resets settings), editing `data.json` directly, bumping `lastSyncAt`, or completing a recurring task without `buildNextTask`.

### 6. Tests Required

- Mutators: created/updated fields, tombstone behavior, order rules, recurring completion creates exactly one next occurrence, no duplicate on re-complete.
- List/group creation: trimming, active-group validation, `max(active order) + 1`, attribution, case-insensitive duplicate rejection with the existing id.
- Confirmation: MCP accept creates, decline/cancel/unsupported performs zero WebDAV calls; CLI `--confirm` guard and `--dry-run`.
- Preservation: `settings` (byte-equal JSON), `deviceId`, `lastSyncAt` unchanged for every mutator and through `mutateRemote`.
- Transport: ETag capture, `If-Match`, 412 re-merge + retry, second 412 → `CONFLICT`, 401 → `AUTH_FAILED`, timeout → `NETWORK_ERROR`, non-JSON → `ENCRYPTED_OR_INVALID_REMOTE`, missing config → zero fetches.
- Integration: CLI/MCP write then desktop/mobile sync see the change.

### 7. Wrong vs Correct

#### Wrong

```ts
const db = createDB("agent");              // resets settings/deviceId
db.tasks.push(createTask("agent", input));
await doSyncWith(db, cfg, transport);      // uploads default settings
```

#### Correct

```ts
const { db } = await fetchRemote(cfg, transport); // keep remote settings/deviceId
const outcome = createTask(db, input, cfg.agentId);
await doSyncWith(outcome.db, cfg, transport);     // ETag + merge + retry
```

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
- External agent writes: building a fresh DB instead of mutating the downloaded remote (resets `settings`/`deviceId`), editing `data.json` directly, touching `lastSyncAt` (disturbs client auto-sync), completing a recurring task without `buildNextTask` (stalls the series), or creating a list/group without the user's confirmation (MCP elicitation or CLI `--confirm`).
