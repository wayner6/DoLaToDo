---
name: todo-maintenance
description: "Use when the user asks to add, update, complete, reschedule, plan, organize, or delete todos/tasks in DoLaToDo, or to plan My Day. Drives the `todo` CLI or the dolatodo MCP tools against the WebDAV-backed remote document."
---

# Todo maintenance

Maintain the user's DoLaToDo tasks through the AI bridge. Never edit the JSON document directly.

## Choose an entry point

- If `dolatodo` MCP tools are configured (`todo_*`), use them.
- Otherwise use the CLI:

```bash
node apps/agent-bridge/dist/cli.js <command> [options]
```

If `dist/` is missing, build once with `npm --prefix apps/agent-bridge run build` (Node 20+).

## Workflow

1. **Read first.** Run `todo tasks --json` (MCP: `todo_list_tasks`) and `todo lists --json` (MCP: `todo_list_lists`) before any write. Use the returned ids; never guess.
2. **Plan the minimal change.** One task per write. Do not touch tasks the user is actively editing: merge is entity-level last-writer-wins and concurrent edits can lose fields.
3. **Confirm destructive or structural actions.** Before deleting, state the task title to the user and wait for approval. Then use `todo delete <id> --yes` or MCP `todo_delete_task` with `confirm: true`.
   Before creating a list or group, state the name (and target group) and wait for approval. MCP `todo_create_list`/`todo_create_group` ask through elicitation; the CLI requires `--confirm`, which you may only add after the user agrees.
4. **Write with the CLI/MCP only.** Never modify remote `data.json`, local `todo-data.json`, `settings`, `deviceId`, or `lastSyncAt`.
5. **Report the result.** Summarize `changes` and `message` from the JSON envelope.

## Commands

```bash
todo lists --json
todo tasks --myday --json        # all | --myday | --today | --overdue | --completed
todo task <id> --json
todo add "Title" --due tomorrow --time 15:00 --importance high --myday --step "Step"
todo add "Title" --remind-in 30m            # or --remind <ISO|epoch|YYYY-MM-DD HH:mm> --timezone <IANA>
todo update <id> --due 2026-12-03 --notes ""
todo update <id> --remind 2026-12-05T09:00:00+08:00
todo update <id> --no-remind                # clear the reminder
todo add "Meeting" --block "tomorrow 14:00-15:00"  # start-end time; --block "" clears it (MCP: timeblock)
todo complete <id>
todo uncomplete <id>
todo myday <id> [--date today|tomorrow|YYYY-MM-DD] [--remove]
todo step add <taskId> "Title"
todo step toggle <taskId> <stepId>
todo step delete <taskId> <stepId>
todo move <id> --list <listId>
todo delete <id> --yes
todo list add "Work" --confirm                 # optional --group <groupId>, --dry-run
todo group add "Home" --confirm
```

Global flags: `--json`, `--dry-run`, `--agent <name>`. Dates use `today`, `tomorrow`, or `YYYY-MM-DD` (local time); times use 24-hour `HH:mm`. Reminder flags: `--remind <value>`, `--remind-in 30m|2h|1d`, `--no-remind`, `--timezone <IANA>`.

## Rules

- **WebDAV prerequisite:** if the tool returns `CONFIG_MISSING`, tell the user the exact message: "AI todo maintenance requires WebDAV sync. Enable WebDAV in the app's sync settings, then set TODO_WEBDAV_URL, TODO_WEBDAV_USER and TODO_WEBDAV_PASSWORD." Point them to **Settings → WebDAV Sync** in the app.
- **Reminders:** set `reminderAt` with `--remind`/`--remind-in` or MCP `reminderAt`/`reminderInMinutes`; clear with `--no-remind` or `clearReminder: true`. A wall-clock `YYYY-MM-DD HH:mm` requires `--timezone <IANA>` or `TODO_TIMEZONE`; ISO with an offset and relative durations need no timezone. Past reminders are rejected. Relay any `warnings` in the envelope: a reminder under 20 minutes may miss the phone's sync, and a disabled `reminderEnabled` means the app will not schedule it.
- **Recurring tasks:** completing one creates the next occurrence automatically (keeping the reminder's due-date offset); do not create it manually.
- **List/group creation:** names are trimmed, at most 100 characters, and unique case-insensitively among active entities; duplicates return `INVALID_INPUT` with the existing id, and an unknown `groupId` returns `NOT_FOUND`. Without confirmation you get `USER_DECLINED` (CLI missing `--confirm`, or the user declined); a client that cannot show elicitation gets `CONFIRMATION_UNSUPPORTED`. Both refuse before reading or writing WebDAV — tell the user the object was **not** created.
- **Limits:** no attachments, no list/group rename or delete, no moving existing lists between groups, no settings changes.
- **Failures:** read `error.code` (`NOT_FOUND`, `INVALID_INPUT`, `CONFLICT`, `AUTH_FAILED`, `NETWORK_ERROR`, `ENCRYPTED_OR_INVALID_REMOTE`, …) and follow the remediation in [`docs/mcp-setup.md`](../../../docs/mcp-setup.md). On `CONFLICT`, re-read and retry.
