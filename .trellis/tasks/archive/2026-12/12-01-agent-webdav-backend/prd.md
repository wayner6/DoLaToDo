# PRD: Headless WebDAV todo backend for AI agents

## Goal

Provide a Node library that performs todo reads and mutations against the WebDAV `data.json` used by the app's sync, with the same merge and conflict semantics as the clients. This is the foundation for the `todo` CLI and the MCP server.

## Requirements

### R1. Configuration

- Read `TODO_WEBDAV_URL`, `TODO_WEBDAV_USER`, `TODO_WEBDAV_PASSWORD`, optional `TODO_AGENT_ID`.
- Reuse `resolveDataUrl` so a folder URL or a full `.json` URL both work.
- Missing/invalid configuration fails before any network call. The error must include an explicit, user-facing remediation message: "AI todo maintenance requires WebDAV sync. Enable WebDAV in the app's sync settings, then set TODO_WEBDAV_URL, TODO_WEBDAV_USER and TODO_WEBDAV_PASSWORD."
- CLI and MCP must relay this message (verbatim or with the same meaning), not just the `CONFIG_MISSING` code.

### R2. Remote read

- Download `data.json` with GET and capture the ETag.
- Parse JSON and validate the document shape (`lists` and `tasks` arrays at minimum).
- If the body is not JSON, fail with `ENCRYPTED_OR_INVALID_REMOTE`; E2E encryption is out of scope.
- Return the document plus the ETag for callers that need it.

### R3. Operations

All operations work on a `DB` and return a change summary:

- `listLists(db)`, `listGroups(db)`, `listTasks(db, filters)`, `getTask(db, id)`.
- `createTask(db, input)`: title required, list must exist and be active; supports due date/time, importance, my day, notes, initial steps.
- `updateTask(db, id, patch)`: only mutable fields; rejects unknown ids and unknown fields.
- `completeTask(db, id, completed)`: sets `completed`, `completedAt`. When transitioning an incomplete recurring task to completed, create the next occurrence exactly like the app's `toggleComplete` (core `nextDateForTask` + `buildNextTask`), skip it when an active task with the same `occurrenceKey` already exists, and attribute the new task to the agent. Uncompleting never removes the spawned occurrence.
- `deleteTask(db, id)`: tombstone via `deletedAt`.
- `setMyDay(db, id, date | null)`.
- `addStep`, `updateStep`, `toggleStep`, `deleteStep`.
- `moveTask(db, id, listId)`: list must exist.
- Filters for `listTasks`: all, myDay, today, overdue, completed, listId, search text.

### R4. Write semantics

- `updatedBy = TODO_AGENT_ID` (default `agent:unknown`).
- `updatedAt = max(Date.now(), previous.updatedAt + 1)` for every touched entity.
- New ids use core `uid("task")` / `uid("step")`.
- Task `order` follows the app rules (`settings.addTasksOnTop`).
- Deletes write a tombstone; no array removal.
- Never modify `settings`, `deviceId`, `lastSyncAt`, list/group records, or unrelated tasks.

### R5. Write path

- Apply the mutator to the downloaded remote document.
- Persist via core `doSyncWith(mutated, cfg, transport)` so ETag `If-Match` and 412 retry are reused.
- If nothing changed, report `uploaded: false` and skip the upload.
- Return `{ summary, uploaded, syncMessage }`.

### R6. Errors

Stable codes consumed by the CLI/MCP:

- `CONFIG_MISSING`, `AUTH_FAILED`, `NETWORK_ERROR`, `REMOTE_INVALID`, `REMOTE_NOT_FOUND` (optional → empty DB not allowed; require an existing synced document), `ENCRYPTED_OR_INVALID_REMOTE`, `CONFLICT`, `NOT_FOUND`, `INVALID_INPUT`, `INTERNAL`.

`CONFIG_MISSING` and `ENCRYPTED_OR_INVALID_REMOTE` must carry a remediation message that the CLI/MCP can show directly to the user (enable WebDAV / disable encryption), not just a code.

Each error carries a human-readable message and, where applicable, the remote URL (never credentials).

### R7. Tests

- Unit tests for every mutator.
- Preservation test: settings/deviceId/lastSyncAt byte-identical after a write.
- Fake transport tests: ETag, 412 retry, auth failure, non-JSON body.
- No live network in CI.

## Acceptance criteria

- [ ] `readRemote` returns a validated DB from a plain JSON WebDAV document.
- [ ] Create, update, complete, delete, my-day, steps and move each mutate exactly the intended entity.
- [ ] Two consecutive writes produce increasing `updatedAt` values.
- [ ] `settings`, `deviceId` and `lastSyncAt` are unchanged after every operation.
- [ ] Delete writes `deletedAt` and the task is excluded from active queries.
- [ ] A simulated 412 triggers one re-merge and a successful retry.
- [ ] A non-JSON body yields `ENCRYPTED_OR_INVALID_REMOTE`, not a crash or a write.
- [ ] `typecheck` and `test` pass.

## Out of scope

- E2E encryption support.
- Attachments.
- List/group create/rename/delete.
- Field-level merge.
- Local-file backend.
- Offline queueing; every write requires WebDAV reachability.

## Constraints

- Node 20+.
- Reuse `@dolatodo/core` model, `mergeDB`, `normalizeDb`, `createTask`, `uid`, `activeTasks`/`activeLists`.
- No DB schema changes.
