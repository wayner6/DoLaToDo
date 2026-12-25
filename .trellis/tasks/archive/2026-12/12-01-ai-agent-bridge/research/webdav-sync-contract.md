# Research: WebDAV sync, merge and task model contract

## Sync algorithm (`packages/core/src/syncClient.ts`)

`doSyncWith(local, cfg, transport)`:

1. Resolve the data URL with `resolveDataUrl(cfg.url)` (folder → `<folder>/DoLaToDo/data.json`).
2. Best-effort `webdavMkcol` for the folder and `attachments/`.
3. `webdavDownload(url, user, password)` → `{ body, etag } | null`.
4. Decode: plain JSON first; if parsing fails and a passphrase exists, decrypt.
5. `merged = mergeDB(local, remote).db`.
6. Skip upload when `fingerprint(merged) === fingerprint(remote)`.
7. `webdavUpload(url, user, password, body, etag)` (JSON or encrypted).
8. On HTTP 412 (`precondition`), re-download, `mergeDB(merged, latest)`, retry once with `If-Match: null`; a second 412 throws a conflict error.

Implication for the bridge: reuse `doSyncWith` instead of reimplementing ETag handling. The bridge's mutated document is the `local` input; the function re-downloads the authoritative remote and merges.

## Merge semantics (`packages/core/src/merge.ts`)

- Entities (lists, groups, tasks) merge by id:
  - newer `updatedAt` wins; tie → lexicographically greater `updatedBy`.
  - Tombstones are kept for `TOMBSTONE_TTL` and then purged.
  - Tasks with `occurrenceKey` are deduped by that key.
- `shared` values merge by `updatedAt`/`updatedBy`.
- **`settings` always come from `local`** (`settings: local.settings`). This is why the bridge must base its local document on the downloaded remote (settings included) and never reset settings.
- `deviceId` is taken from `local`; the bridge must keep the remote's `deviceId`.
- Ordering is normalized by `sortByOrder` after merge.

## Task model (`packages/core/src/model.ts`)

- `Task`: `id, listId, title, notes?, completed, completedAt?, createdAt, updatedAt, updatedBy?, deletedAt?, dueDate? (YYYY-MM-DD), dueTime? (HH:mm), reminderAt?, importance: "normal"|"high", myDay? (YYYY-MM-DD|null), steps: Step[], recurrence?, tags?, attachments?, seriesId?, occurrenceKey?, order, sourceId?`.
- `Step`: `id, title, completed, order, updatedAt, updatedBy?, deletedAt?`.
- `TaskList` and `TaskGroup`: `id, name, order, createdAt, updatedAt, updatedBy?, deletedAt?, sourceId?`.
- IDs: `uid("task")`, `uid("step")`, `uid("dev")`; `crypto.randomUUID()` when available.
- `createTask(deviceId, input)` fills `createdAt/updatedAt/updatedBy`, `completed: false`, `importance: "normal"`, `myDay: null`, `steps: []`.

## Store mutation semantics (`packages/core/src/store.ts`)

- Every mutation goes through `commit`, which schedules `adapter.saveDb` and then `onDbSaved` (widgets/notifications on mobile).
- `addTask` validates the list, computes `order` from active tasks using `settings.addTasksOnTop`, and creates the task.
- `updateTask` patches fields; the store adds `updatedAt`/`updatedBy`.
- `deleteTask` soft-deletes (`deletedAt`) and touches.
- `setMyDay` writes a date string or null.
- Steps live inside the task; mutating a step touches the parent task.

The bridge cannot use the Zustand store directly (it requires a platform adapter and schedules persistence). Implement pure mutations over a `DB` and reuse the same field/order rules.

## Document shape

```json
{
  "schemaVersion": 1,
  "deviceId": "dev_...",
  "lists": [],
  "groups": [],
  "tasks": [],
  "shared": {},
  "settings": { "...": "..." }
}
```

`normalizeDb(raw)` fills defaults for lists/groups/tasks/shared/settings; `validateDB` in `syncClient` only checks that lists/tasks are arrays.

## Encryption (out of scope)

`packages/core/src/cryptoSpec.ts` defines MHT1: `Base64("MHT1" || salt16 || nonce12 || AES-256-GCM(ct+tag))`, key derivation Argon2id m=19456 KiB, t=2, p=1, 32 bytes. The app UI currently hides encryption, but the sync layer still supports it. The AI bridge must detect a non-JSON body and return `ENCRYPTED_OR_INVALID_REMOTE`; do not attempt to decrypt.

## Client sync cadence

- Desktop (`apps/desktop/src/App.tsx`): every 60s checks; syncs when `lastSyncAt` is older than 5 minutes; initial sync after ~6s.
- Mobile (`apps/mobile/app/_layout.tsx`): on foreground, syncs when older than 60s; `apps/mobile/src/sync/backgroundSync.ts` registers a background task with `minimumInterval: 15` minutes (OS-controlled).
- Mobile sync completion goes through `replaceDb` → `persist` → `onDbSaved` → notification/widget refresh, so agent-created tasks get scheduled after the phone syncs.

## Error and edge cases

- Remote may be missing on first run; the app creates it on the first sync. The bridge should require an existing document (or fail with a clear message) rather than creating one with default settings.
- `lastSyncAt` lives in `settings`; the bridge must not touch it or it disturbs client auto-sync schedules.
- Merge is entity-level LWW; document this limitation to agents.
- Clock skew on the cloud server affects LWW ordering; use NTP and monotonic `updatedAt = max(now, previous + 1)`.

## Code references

- `packages/core/src/syncClient.ts` — `resolveDataUrl`, `doSyncWith`
- `packages/core/src/merge.ts` — `mergeDB`, `fingerprint`
- `packages/core/src/model.ts` — `DB`, `Task`, `Step`, `createTask`, `uid`, `DEFAULT_SETTINGS`
- `packages/core/src/store.ts` — `normalizeDb`, `addTask`, `updateTask`, delete/my-day/step mutations
- `packages/core/src/cryptoSpec.ts` — MHT1 format
- `apps/desktop/src-tauri/src/storage.rs` — `todo-data.json`, atomic write, daily backup
