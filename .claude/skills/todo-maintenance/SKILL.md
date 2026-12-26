---
name: todo-maintenance
description: "Use when the user asks to add, update, complete, reschedule, plan, organize, or delete todos/tasks in DoLaToDo. Uses the dolatodo MCP tools (todo_*) served by the running desktop app."
---

# Todo maintenance

Maintain the user's DoLaToDo todos through the `dolatodo` MCP tools (`todo_*`). The running desktop app applies every change, so it shows up at once, can be undone there, and syncs if the user has set up sync.

If the tools are missing, ask the user to open DoLaToDo → **Settings → Sync & Data → AI access**, turn it on, and send you the prompt it copies. Never edit `todo-data.json` or the remote `data.json` directly.

## Workflow

1. **Read first.** Call `todo_list_tasks` and `todo_list_lists`, and use the returned ids; never guess.
2. **Make the smallest change**, one todo per call.
3. **Confirm first.** Before `todo_delete_task`, name the todo and wait for approval, then pass `confirm: true`. `todo_create_list` and `todo_create_group` ask the user themselves.
4. **Report** what changed, using `message` and any `warnings`.

## Rules

- Dates are `YYYY-MM-DD`, times are 24-hour `HH:mm`, both local. For something with a start and end time, set `timeblock`.
- A `dueTime` reminds on time by default. Pass `reminders: []` for none, or `reminderAt` / `reminderInMinutes` for another time.
- Completing a recurring todo creates the next one; do not create it yourself.
- Not available: attachments, settings, renaming or deleting lists and groups.
- On an error, read `error.code`: `NOT_FOUND`, `INVALID_INPUT`, `USER_DECLINED`, `CONFIRMATION_UNSUPPORTED` (ask the user to create it in the app), `APP_NOT_READY` (ask the user to open the app). See `docs/ai-setup.md`.
