# Design: AI agent bridge for WebDAV todo maintenance

## Context

- The app persists `DB` to `todo-data.json`; WebDAV sync stores `data.json` on the remote.
- `packages/core/src/syncClient.ts` already implements the whole sync algorithm: download, decode, `mergeDB`, upload with `If-Match`, retry on 412 by re-downloading and merging.
- `mergeDB` merges entities by `updatedAt` / `updatedBy`, keeps local `settings`, and preserves tombstones for a TTL.
- Desktop auto-sync: every 60s check, sync when `lastSyncAt` is older than 5 minutes. Mobile: foreground sync if >60s; background task `minimumInterval` 15 minutes.
- Graph support is a one-time import wizard, not a sync transport.
- E2E encryption exists in core but is hidden in the UI; the user confirmed it is not supported for now.

## Decision

Build a standalone Node tool that acts as **a third sync client**:

```
Hermes/OpenClaw (cloud)  Claude Code (local)
        │   MCP (http+tcp/stdio) or shell
        ▼
tools/todo-agent
  ├── operations  (pure DB mutations, shared by CLI and MCP)
  ├── webdav backend (Node SyncTransport + doSyncWith)
  ├── cli  (bin: todo)
  └── mcp  (bin: todo-mcp)
        │  GET/PUT/MKCOL + ETag If-Match
        ▼
remote data.json  ◄──► desktop app  ◄──► mobile app
```

No desktop/mobile code changes are required. The agent is just another device from the merge layer's perspective.

## Why this shape

| Option | Verdict |
|---|---|
| In-app AI | Rejected by the user |
| Local file + desktop watcher | Only works when the agent is on the same PC; requires app changes and file locking |
| Cloud agent writes WebDAV directly | Reuses the existing merge protocol, works without any client running, symmetric for PC/mobile |
| New backend HTTP service | Unnecessary infrastructure; the WebDAV document is already the shared contract |

## Package layout

```
tools/todo-agent/
  package.json          name @dolatodo/agent, bins todo + todo-mcp
  tsconfig.json
  src/
    config.ts           env parsing + validation (WebDAV required)
    errors.ts           error taxonomy with exit codes / MCP error text
    transport.ts        Node SyncTransport (fetch + ETag, MKCOL)
    remote.ts           download + JSON validation + encrypted detection
    mutations.ts        pure operations over DB (list/create/update/...)
    agent.ts            public API: withRemote(mutator, opts), readRemote()
    cli.ts              argv parsing, JSON output, exit codes
    mcp.ts              MCP stdio + HTTP transports
  test/
    mutations.test.ts
    transport.test.ts   fake SyncTransport, 412 retry
    config.test.ts
  dist/                 esbuild bundles: cli.js, mcp.js
```

The root `package.json` workspaces should include `tools/*` (or the tool gets its own `npm install`; decide at implementation). `tsx` runs the TypeScript sources in dev; `esbuild` produces a dependency-free bundle for the cloud server.

## Contracts

### Configuration (environment)

| Variable | Required | Meaning |
|---|---|---|
| `TODO_WEBDAV_URL` | yes | Folder or full `data.json` URL; reuse `resolveDataUrl` |
| `TODO_WEBDAV_USER` | yes | WebDAV username |
| `TODO_WEBDAV_PASSWORD` | yes | WebDAV app password |
| `TODO_AGENT_ID` | no | Defaults to `agent:unknown`; used as `updatedBy` |
| `TODO_MCP_TOKEN` | HTTP only | Bearer token for the HTTP MCP transport |
| `TODO_HTTP_PORT` | HTTP only | Default `8787`, bind `127.0.0.1` |

Missing WebDAV config is a hard error: "AI bridge requires WebDAV sync to be configured".

### Library API

```ts
readRemote(opts): Promise<DB>
mutateRemote<T>(fn: (db: DB) => T, opts): Promise<{ result: T; summary: ChangeSummary; uploaded: boolean }>
```

`mutateRemote` flow:

1. Download remote `data.json` and validate (`normalizeDb` shape check).
2. Run the pure mutator on the remote DB.
3. Call `doSyncWith(mutatedDb, cfg, transport)`; this re-downloads, merges with LWW, uploads with `If-Match`, and retries on 412.
4. Return the mutator result plus the sync outcome.

`mutateRemote` never edits `settings`, `deviceId` or `lastSyncAt`. `normalizeDb` is used for shape validation only; settings are carried from the downloaded doc.

### Mutation contract

- `updatedAt = Math.max(Date.now(), previous.updatedAt + 1)`
- `updatedBy = agentId`
- Delete: `deletedAt = updatedAt`, entity stays in the array.
- New task: `createTask(deviceId, { listId, title, ... })` then adjust order using the same rules as `addTask` (top/bottom per settings).
- Steps: `uid("step")`, `order`, same timestamp rules.
- Every mutator returns a summary `{ action, taskIds, details }` without leaking full DB content.

### CLI contract

- Global flags: `--json`, `--dry-run`, `--agent <name>`.
- Commands: `lists`, `tasks`, `task`, `add`, `update`, `complete`, `uncomplete`, `myday`, `step add|toggle|delete`, `move`, `delete`.
- `add` without `--list` targets `DEFAULT_LIST_ID`, falling back to the first active list only if the default list is missing.
- JSON success envelope: `{ "ok": true, "data": ..., "changes": [...], "uploaded": true }`.
- Error envelope: `{ "ok": false, "error": { "code": "...", "message": "..." } }`.
- Human-mode errors go to stderr; `--json` errors go to stdout as the envelope so the stream stays parseable.
- Exit codes: `0` ok, `1` unexpected, `2` usage/config, `3` conflict, `4` remote invalid/encrypted, `5` auth/network.

### MCP contract

- Tool names: `todo_list_lists`, `todo_list_tasks`, `todo_get_task`, `todo_create_task`, `todo_update_task`, `todo_complete_task`, `todo_set_my_day`, `todo_add_step`, `todo_toggle_step`, `todo_delete_task`, `todo_move_task`.
- Strict JSON schemas; destructive tool requires `confirm: true`.
- Results are JSON text; failures use `isError: true` with the error code.
- stdio: `todo-mcp`; HTTP: `todo-mcp --http`, bearer token from `TODO_MCP_TOKEN`, bind loopback, reverse proxy/TLS is the deployer's responsibility.

## Sync and concurrency

- WebDAV `PUT` uses `If-Match` with the ETag from the last GET. On 412, `doSyncWith` re-downloads, merges and retries once; a second 412 becomes a conflict error.
- Merge is entity-level LWW. Concurrent edits to the same task may drop one side's fields. Mitigations: agents read before write; bulk operations are split into small uploads; the documented contract tells agents to avoid touching tasks the user is actively editing.
- The remote clock is the cloud server's clock. Deployments should run NTP; a skew larger than the user's edit interval can reorder wins.
- `lastSyncAt` is intentionally not touched, so client auto-sync schedules are unaffected.

## Failure modes

| Case | Behavior |
|---|---|
| WebDAV not configured | exit 2 with setup hint |
| 401/403 | exit 5, no write attempted |
| Remote body is not JSON | exit 4: "encrypted or invalid remote; E2E is not supported by the AI bridge" |
| Remote document fails shape validation | exit 4 with the remote URL |
| 412 twice | exit 3, advise retry |
| Network timeout | exit 5, no partial write (single PUT) |

## Compatibility and rollout

- No DB schema change, no migration.
- Plain JSON remote only; encrypted remotes are rejected until a later task.
- Rollout is additive: build the tool, document configuration, point agents at it. Nothing in the apps changes.
- Rollback is deleting `tools/todo-agent` and its docs.

## Testing

- Unit tests for every mutator, including timestamp monotonicity, tombstones, and settings preservation.
- Transport tests with a fake server: ETag, 412 retry, auth failure, non-JSON body.
- Manual E2E: configure a real WebDAV, run CLI create/update/complete, then sync desktop and mobile and verify.
- No live credentials in tests; use fixtures under `.test-artifacts/`.
