/**
 * `todo` — command-line interface for the headless WebDAV todo backend.
 *
 * The CLI is intentionally thin: parsing and formatting live here, while every
 * read/write goes through `readRemote` / `mutateRemote` so the ETag, merge and
 * retry behaviour is identical to the MCP server.
 *
 * `runCli` is exported without side effects so tests can drive it with a fake
 * transport. The executable entry point is `bin.ts`.
 */
import {
  DEFAULT_LIST_ID,
  type DB,
  type Step,
  type SyncTransport,
  type Task,
  type TaskGroup,
  type TaskList,
} from "@dolatodo/core";
import { mutateRemote, readRemote } from "./agent";
import type { ParsedCli, CliFlags } from "./cli-args";
import {
  optionalDate,
  optionalTime,
  parseCliArgs,
  parseImportance,
  parseKind,
  requireArg,
  resolveDateArg,
  resolveTimeArg,
} from "./cli-args";
import { type BridgeConfig, loadConfig } from "./config";
import { BridgeError, isBridgeError, toBridgeError } from "./errors";
import {
  addStep,
  completeTask,
  createGroup,
  createList,
  createTask,
  deleteStep,
  deleteTask,
  getTask,
  listGroups,
  listLists,
  listTasks,
  moveTask,
  setMyDay,
  toggleStep,
  updateTask,
  type ChangeSummary,
  type MutationOutcome,
  type TaskFilterMode,
  type TaskFilters,
  type TaskPatch,
} from "./mutations";
import { createWebdavTransport } from "./transport";
import {
  parseDurationToMinutes,
  resolveReminder,
  type ReminderInput,
} from "./reminder";

export type OutputSink = (text: string) => void;

/** Injectable dependencies; production uses `process.env` and `process.stdout`. */
export interface CliDeps {
  /** Environment to read config from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /** Custom sync transport (tests, embedding). Defaults to the WebDAV transport. */
  transport?: SyncTransport;
  /** Receives successful output and JSON error envelopes. */
  stdout?: OutputSink;
  /** Receives human-readable error diagnostics. */
  stderr?: OutputSink;
}

interface CommandSuccess<T> {
  data: T;
  summary: ChangeSummary;
  uploaded: boolean;
  message: string;
  human: string;
  warnings?: string[];
}

interface CommandContext {
  config: BridgeConfig;
  transport: SyncTransport;
  flags: CliFlags;
  dryRun: boolean;
}

const COMMANDS = new Set([
  "lists",
  "groups",
  "tasks",
  "task",
  "add",
  "update",
  "complete",
  "uncomplete",
  "myday",
  "step",
  "move",
  "delete",
  "list",
  "group",
]);

const HELP_TEXT = `todo — maintain DoLaToDo tasks through WebDAV.

Usage: todo <command> [options]

Global options:
  --json             Machine-readable output (stable JSON envelope)
  --dry-run          Preview the change without uploading
  --agent <name>     Attribution written to updatedBy (overrides TODO_AGENT_ID)
  -h, --help         Show this help

Environment (required):
  TODO_WEBDAV_URL         Folder or data.json URL
  TODO_WEBDAV_USER        WebDAV username
  TODO_WEBDAV_PASSWORD    WebDAV app password
  TODO_AGENT_ID           Optional attribution, defaults to agent:unknown
  TODO_TIMEZONE           Optional IANA zone for wall-clock reminders

Read commands:
  todo lists [--json]
  todo groups [--json]
  todo tasks [--myday] [--today] [--overdue] [--completed] [--list <id>] [--search <text>] [--json]
  todo task <id> [--json]

Write commands:
  todo add <title> [--list <id>] [--start <date>] [--start-time HH:mm] [--due today|tomorrow|YYYY-MM-DD] [--time HH:mm] [--all-day]
                   [--remind <value>] [--remind-in <30m|2h|1d>] [--timezone <IANA>]
                   [--kind todo|event] [--importance normal|high] [--myday] [--notes <text>] [--step <title>]...
  todo update <id> [--title <text>] [--start <date>] [--start-time <time>] [--due <date>] [--time <time>] [--all-day]
                   [--importance <level>] [--notes <text>] [--remind <value>] [--remind-in <duration>] [--no-remind] [--timezone <IANA>]
  todo complete <id>
  todo uncomplete <id>
  todo myday <id> [--date today|tomorrow|YYYY-MM-DD] [--remove]
  todo step add <taskId> <title>
  todo step toggle <taskId> <stepId>
  todo step delete <taskId> <stepId>
  todo move <id> --list <id>
  todo delete <id> --yes
  todo list add <name> [--group <id>] --confirm
  todo group add <name> --confirm

Examples:
  todo lists --json
  todo tasks --overdue --json
  todo add "Submit weekly report" --due tomorrow --time 15:00 --importance high --myday
  todo add "Groceries" --list list_default --step "Milk" --step "Eggs"
  todo add "Call mom" --remind-in 30m --json
  todo add "Flight" --remind "2026-12-02 09:00" --timezone Asia/Shanghai --json
  todo update task_abc --remind 2026-12-02T09:00:00+08:00
  todo update task_abc --no-remind
  todo update task_abc --due 2026-12-03 --notes ""
  todo complete task_abc
  todo myday task_abc --remove
  todo step toggle task_abc step_xyz
  todo move task_abc --list list_work
  todo delete task_abc --yes
  todo list add "Work" --confirm
  todo group add "Home" --confirm
  todo add "Preview" --dry-run

Notes:
  - Dates accept today, tomorrow and YYYY-MM-DD (local time).
  - --remind accepts an ISO timestamp with offset, epoch milliseconds, or
    YYYY-MM-DD HH:mm (which needs --timezone or TODO_TIMEZONE).
  - --remind-in accepts 30m, 2h or 1d; --no-remind clears a reminder.
  - Reminders under 20 minutes and disabled reminders return warnings.
  - Deleting is a tombstone and requires --yes.
  - Creating a list or group requires --confirm. Ask the user first: this is a
    policy gate, not proof that a human approved.
  - Use --json for machine-readable output; every error has a stable code.

Exit codes: 0 ok, 1 unexpected, 2 usage/config/not-found, 3 conflict,
            4 remote invalid/encrypted, 5 auth/network.
`;

// ---------------------------------------------------------------------------
// Output helpers
// ---------------------------------------------------------------------------

function emit(sink: OutputSink, text: string): void {
  sink(text.endsWith("\n") ? text : `${text}\n`);
}

function emitJson(sink: OutputSink, value: unknown): void {
  sink(`${JSON.stringify(value)}\n`);
}

function plural(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

function formatListLine(list: TaskList): string {
  return `- ${list.name}  id=${list.id}`;
}

function formatGroupLine(group: TaskGroup): string {
  return `- ${group.name}  id=${group.id}`;
}

function formatTaskLine(task: Task): string {
  const marker = task.completed ? "x" : " ";
  const parts = [
    `- [${marker}] ${task.title}`,
    `id=${task.id}`,
    `list=${task.listId}`,
  ];
  if (task.startDate) {
    parts.push(
      `start=${task.startDate}${task.startTime ? ` ${task.startTime}` : ""}`,
    );
  }
  if (task.dueDate) {
    parts.push(`due=${task.dueDate}${task.dueTime ? ` ${task.dueTime}` : ""}`);
  }
  if (task.myDay) parts.push(`myday=${task.myDay}`);
  if (task.importance === "high") parts.push("importance=high");
  return parts.join("  ");
}

function formatStepLine(step: Step): string {
  return `  - [${step.completed ? "x" : " "}] ${step.title}  id=${step.id}`;
}

function formatTaskDetail(task: Task): string {
  const lines = [
    `[${task.completed ? "x" : " "}] ${task.title}`,
    `  id: ${task.id}`,
    `  list: ${task.listId}`,
  ];
  if (task.startDate) {
    lines.push(
      `  start: ${task.startDate}${task.startTime ? ` ${task.startTime}` : ""}`,
    );
  }
  if (task.dueDate) {
    lines.push(`  due: ${task.dueDate}${task.dueTime ? ` ${task.dueTime}` : ""}`);
  }
  if (task.reminderAt) {
    lines.push(`  reminder: ${new Date(task.reminderAt).toISOString()}`);
  }
  lines.push(`  importance: ${task.importance}`);
  if (task.myDay !== undefined) lines.push(`  my day: ${task.myDay ?? "no"}`);
  if (task.notes) lines.push(`  notes: ${task.notes}`);
  if (task.steps.length > 0) {
    lines.push("  steps:");
    lines.push(...task.steps.filter((step) => !step.deletedAt).map(formatStepLine));
  }
  return lines.join("\n");
}

function describeWrite(
  ctx: CommandContext,
  done: string,
  preview: string,
): string {
  if (ctx.dryRun) return `Dry run: ${preview}. No changes uploaded.`;
  return done;
}

/**
 * Translate reminder flags into a `ReminderInput`, or `null` when the command
 * does not touch the reminder. Conflicting flags fail before any write.
 */
function reminderInputFromFlags(flags: CliFlags): ReminderInput | null {
  const hasRemind = flags.remind !== undefined;
  const hasRelative = flags.remindIn !== undefined;
  if (!hasRemind && !hasRelative && !flags.noRemind) return null;

  if (flags.noRemind) {
    if (hasRemind || hasRelative) {
      throw new BridgeError(
        "INVALID_INPUT",
        "Use either --no-remind or --remind/--remind-in, not both.",
      );
    }
    return { clearReminder: true, timeZone: flags.timezone };
  }
  if (hasRemind && hasRelative) {
    throw new BridgeError(
      "INVALID_INPUT",
      "Use either --remind or --remind-in, not both.",
    );
  }
  return {
    reminderAt: flags.remind,
    reminderInMinutes: hasRelative
      ? parseDurationToMinutes(flags.remindIn as string)
      : undefined,
    timeZone: flags.timezone,
  };
}

function attachWarnings<T>(
  outcome: MutationOutcome<T>,
  warnings: string[],
): MutationOutcome<T> {
  return warnings.length > 0 ? { ...outcome, warnings } : outcome;
}

// ---------------------------------------------------------------------------
// Read/write helpers
// ---------------------------------------------------------------------------

async function withRead<T>(
  ctx: CommandContext,
  build: (db: DB) => CommandSuccess<T>,
): Promise<CommandSuccess<T>> {
  const remote = await readRemote(ctx.config, ctx.transport);
  return build(remote.db);
}

async function withMutation<T>(
  ctx: CommandContext,
  mutator: (db: DB) => MutationOutcome<T>,
  describe: (result: T) => { message: string; human: string },
): Promise<CommandSuccess<T>> {
  const outcome = await mutateRemote(ctx.config, mutator, {
    transport: ctx.transport,
    dryRun: ctx.dryRun,
  });
  const { message, human } = describe(outcome.result);
  return {
    data: outcome.result,
    summary: outcome.summary,
    uploaded: outcome.uploaded,
    message,
    human,
    warnings: outcome.warnings?.length ? outcome.warnings : undefined,
  };
}

// ---------------------------------------------------------------------------
// Command implementations
// ---------------------------------------------------------------------------

async function runLists(ctx: CommandContext): Promise<CommandSuccess<TaskList[]>> {
  return withRead(ctx, (db) => {
    const { result, summary } = listLists(db);
    return {
      data: result,
      summary,
      uploaded: false,
      message: `Found ${plural(result.length, "list")}.`,
      human: result.length === 0 ? "No lists." : result.map(formatListLine).join("\n"),
    };
  });
}

async function runGroups(ctx: CommandContext): Promise<CommandSuccess<TaskGroup[]>> {
  return withRead(ctx, (db) => {
    const { result, summary } = listGroups(db);
    return {
      data: result,
      summary,
      uploaded: false,
      message: `Found ${plural(result.length, "group")}.`,
      human: result.length === 0 ? "No groups." : result.map(formatGroupLine).join("\n"),
    };
  });
}

function buildTaskFilters(flags: CliFlags): TaskFilters {
  const selected: Array<[boolean, TaskFilterMode]> = [
    [flags.completed, "completed"],
    [flags.myday, "myDay"],
    [flags.today, "today"],
    [flags.overdue, "overdue"],
  ];
  const active = selected.filter(([enabled]) => enabled);
  if (active.length > 1) {
    throw new BridgeError(
      "INVALID_INPUT",
      "Use only one of --myday, --today, --overdue or --completed.",
    );
  }
  return {
    filter: active[0]?.[1] ?? "all",
    listId: flags.list,
    search: flags.search,
  };
}

async function runTasks(
  ctx: CommandContext,
  flags: CliFlags,
): Promise<CommandSuccess<Task[]>> {
  const filters = buildTaskFilters(flags);
  return withRead(ctx, (db) => {
    if (filters.listId) {
      const listExists = listLists(db).result.some((list) => list.id === filters.listId);
      if (!listExists) {
        throw new BridgeError(
          "NOT_FOUND",
          `List "${filters.listId}" was not found. Run todo lists --json to see list ids.`,
        );
      }
    }
    const { result, summary } = listTasks(db, filters);
    return {
      data: result,
      summary,
      uploaded: false,
      message: `Found ${plural(result.length, "task")}.`,
      human:
        result.length === 0
          ? "No matching tasks."
          : result.map(formatTaskLine).join("\n"),
    };
  });
}

async function runTask(
  ctx: CommandContext,
  args: string[],
): Promise<CommandSuccess<Task>> {
  const id = requireArg(args[0], "task id");
  return withRead(ctx, (db) => {
    const { result, summary } = getTask(db, id);
    return {
      data: result,
      summary,
      uploaded: false,
      message: `Task "${result.title}".`,
      human: formatTaskDetail(result),
    };
  });
}

async function runAdd(
  ctx: CommandContext,
  args: string[],
): Promise<CommandSuccess<Task>> {
  const title = args.join(" ").trim();
  if (!title) {
    throw new BridgeError(
      "INVALID_INPUT",
      "Missing task title. Usage: todo add <title> [options].",
    );
  }

  const flags = ctx.flags;
  const reminderInput = reminderInputFromFlags(flags);
  const input = {
    title,
    notes: flags.notes,
    startDate: optionalDate(flags.start),
    startTime: optionalTime(flags.startTime),
    dueDate: optionalDate(flags.due),
    dueTime: optionalTime(flags.time),
    isAllDay: flags.allDay,
    kind: flags.kind ? parseKind(flags.kind) : undefined,
    importance: flags.importance ? parseImportance(flags.importance) : ("normal" as const),
    myDay: flags.myday ? true : undefined,
    steps: flags.steps.length > 0 ? flags.steps : undefined,
  };

  return withMutation(
    ctx,
    (db) => {
      // The fixed default list is the contract for `add` without `--list`;
      // only fall back to the first active list when it does not exist.
      const active = listLists(db).result;
      const listId =
        flags.list ??
        (active.some((list) => list.id === DEFAULT_LIST_ID)
          ? DEFAULT_LIST_ID
          : active[0]?.id);
      if (!listId) {
        throw new BridgeError(
          "INVALID_INPUT",
          "No task list exists in the todo document. Create one in the app first.",
        );
      }

      // Reminder warnings depend on the downloaded document's settings, so
      // resolution runs inside the mutator and never mutates settings.
      const warnings: string[] = [];
      let reminderAt: number | undefined;
      if (reminderInput) {
        const resolved = resolveReminder(reminderInput, {
          now: Date.now(),
          timeZone: ctx.config.timeZone,
          reminderEnabled: db.settings.reminderEnabled,
        });
        reminderAt = resolved.reminderAt ?? undefined;
        warnings.push(...resolved.warnings);
      }

      const outcome = createTask(
        db,
        { listId, ...input, reminderAt },
        ctx.config.agentId,
      );
      return attachWarnings(outcome, warnings);
    },
    (task) => ({
      message: describeWrite(
        ctx,
        `Created task "${task.title}" (${task.id}).`,
        `would create task "${task.title}" (${task.id})`,
      ),
      human: `${ctx.dryRun ? "Would create" : "Created"} task "${task.title}" (${task.id}).`,
    }),
  );
}

async function runUpdate(
  ctx: CommandContext,
  args: string[],
): Promise<CommandSuccess<Task>> {
  const id = requireArg(args[0], "task id");
  const flags = ctx.flags;
  const reminderInput = reminderInputFromFlags(flags);

  const patch: TaskPatch = {};
  if (flags.title !== undefined) patch.title = flags.title;
  if (flags.start !== undefined) {
    patch.startDate = flags.start.trim() === "" ? null : resolveDateArg(flags.start);
  }
  if (flags.startTime !== undefined) {
    patch.startTime =
      flags.startTime.trim() === "" ? null : resolveTimeArg(flags.startTime);
  }
  if (flags.due !== undefined) {
    patch.dueDate = flags.due.trim() === "" ? null : resolveDateArg(flags.due);
  }
  if (flags.time !== undefined) {
    patch.dueTime = flags.time.trim() === "" ? null : resolveTimeArg(flags.time);
  }
  if (flags.allDay !== undefined) {
    patch.isAllDay = flags.allDay;
  }
  if (flags.importance !== undefined) patch.importance = parseImportance(flags.importance);
  if (flags.notes !== undefined) patch.notes = flags.notes === "" ? null : flags.notes;

  if (Object.keys(patch).length === 0 && !reminderInput) {
    throw new BridgeError(
      "INVALID_INPUT",
      "Nothing to update. Provide at least one of --title, --start, --start-time, --due, --time, --all-day, --importance, --notes, --remind, --remind-in or --no-remind.",
    );
  }

  return withMutation(
    ctx,
    (db) => {
      const nextPatch: TaskPatch = { ...patch };
      const warnings: string[] = [];
      if (reminderInput) {
        const resolved = resolveReminder(reminderInput, {
          now: Date.now(),
          timeZone: ctx.config.timeZone,
          reminderEnabled: db.settings.reminderEnabled,
        });
        nextPatch.reminderAt = resolved.reminderAt;
        warnings.push(...resolved.warnings);
      }
      const outcome = updateTask(db, id, nextPatch, ctx.config.agentId);
      return attachWarnings(outcome, warnings);
    },
    (task) => ({
      message: describeWrite(
        ctx,
        `Updated task "${task.title}".`,
        `would update task "${task.title}"`,
      ),
      human: `${ctx.dryRun ? "Would update" : "Updated"} task "${task.title}".`,
    }),
  );
}

async function runSetCompleted(
  ctx: CommandContext,
  args: string[],
  completed: boolean,
): Promise<CommandSuccess<Task>> {
  const id = requireArg(args[0], "task id");
  return withMutation(
    ctx,
    (db) => completeTask(db, id, completed, ctx.config.agentId),
    (task) => {
      const verb = completed ? "complete" : "uncomplete";
      const past = completed ? "Completed" : "Uncompleted";
      return {
        message: describeWrite(
          ctx,
          `${past} task "${task.title}".`,
          `would ${verb} task "${task.title}"`,
        ),
        human: `${ctx.dryRun ? `Would ${verb}` : past} task "${task.title}".`,
      };
    },
  );
}

async function runMyDay(
  ctx: CommandContext,
  args: string[],
): Promise<CommandSuccess<Task>> {
  const id = requireArg(args[0], "task id");
  const flags = ctx.flags;
  if (flags.remove && flags.date !== undefined) {
    throw new BridgeError(
      "INVALID_INPUT",
      "Use either --date or --remove, not both.",
    );
  }
  const date = flags.remove ? null : resolveDateArg(flags.date ?? "today");

  return withMutation(
    ctx,
    (db) => setMyDay(db, id, date, ctx.config.agentId),
    (task) => {
      const done =
        date === null
          ? `Removed task "${task.title}" from My Day.`
          : `Set My Day for "${task.title}" to ${date}.`;
      const preview =
        date === null
          ? `would remove task "${task.title}" from My Day`
          : `would set My Day for "${task.title}" to ${date}`;
      return {
        message: describeWrite(ctx, done, preview),
        human:
          date === null
            ? `${ctx.dryRun ? "Would remove" : "Removed"} task "${task.title}" from My Day.`
            : `${ctx.dryRun ? "Would set" : "Set"} My Day for "${task.title}" to ${date}.`,
      };
    },
  );
}

async function runStep(
  ctx: CommandContext,
  args: string[],
): Promise<CommandSuccess<Step>> {
  const sub = args[0];
  const rest = args.slice(1);

  switch (sub) {
    case "add": {
      const taskId = requireArg(rest[0], "task id");
      const title = rest.slice(1).join(" ").trim();
      if (!title) {
        throw new BridgeError(
          "INVALID_INPUT",
          "Missing step title. Usage: todo step add <taskId> <title>.",
        );
      }
      return withMutation(
        ctx,
        (db) => addStep(db, taskId, title, ctx.config.agentId),
        (step) => ({
          message: describeWrite(
            ctx,
            `Added step "${step.title}" (${step.id}) to task ${taskId}.`,
            `would add step "${step.title}" to task ${taskId}`,
          ),
          human: `${ctx.dryRun ? "Would add" : "Added"} step "${step.title}" (${step.id}) to task ${taskId}.`,
        }),
      );
    }
    case "toggle": {
      const taskId = requireArg(rest[0], "task id");
      const stepId = requireArg(rest[1], "step id");
      return withMutation(
        ctx,
        (db) => toggleStep(db, taskId, stepId, ctx.config.agentId),
        (step) => {
          const state = step.completed ? "completed" : "incomplete";
          return {
            message: describeWrite(
              ctx,
              `Toggled step "${step.title}" to ${state}.`,
              `would toggle step "${step.title}"`,
            ),
            human: `${ctx.dryRun ? "Would toggle" : "Toggled"} step "${step.title}" to ${state}.`,
          };
        },
      );
    }
    case "delete": {
      const taskId = requireArg(rest[0], "task id");
      const stepId = requireArg(rest[1], "step id");
      return withMutation(
        ctx,
        (db) => deleteStep(db, taskId, stepId, ctx.config.agentId),
        (step) => ({
          message: describeWrite(
            ctx,
            `Deleted step "${step.title}" (${step.id}).`,
            `would delete step "${step.title}"`,
          ),
          human: `${ctx.dryRun ? "Would delete" : "Deleted"} step "${step.title}" (${step.id}).`,
        }),
      );
    }
    default:
      throw new BridgeError(
        "INVALID_INPUT",
        sub
          ? `Unknown step subcommand "${sub}". Use add, toggle or delete.`
          : "Missing step subcommand. Use todo step add|toggle|delete.",
      );
  }
}

async function runMove(
  ctx: CommandContext,
  args: string[],
): Promise<CommandSuccess<Task>> {
  const id = requireArg(args[0], "task id");
  const listId = ctx.flags.list;
  if (!listId) {
    throw new BridgeError(
      "INVALID_INPUT",
      "move requires --list <listId>. Run todo lists --json to see list ids.",
    );
  }
  return withMutation(
    ctx,
    (db) => moveTask(db, id, listId, ctx.config.agentId),
    (task) => ({
      message: describeWrite(
        ctx,
        `Moved task "${task.title}" to list ${listId}.`,
        `would move task "${task.title}" to list ${listId}`,
      ),
      human: `${ctx.dryRun ? "Would move" : "Moved"} task "${task.title}" to list ${listId}.`,
    }),
  );
}

async function runDelete(
  ctx: CommandContext,
  args: string[],
): Promise<CommandSuccess<Task>> {
  const id = requireArg(args[0], "task id");

  if (!ctx.flags.yes) {
    // Show the title so the user knows what would be deleted, then stop. This
    // performs a read only; nothing is uploaded.
    const remote = await readRemote(ctx.config, ctx.transport);
    const task = getTask(remote.db, id).result;
    throw new BridgeError(
      "INVALID_INPUT",
      `Refusing to delete "${task.title}" (${task.id}) without --yes. Re-run with --yes to confirm.`,
    );
  }

  return withMutation(
    ctx,
    (db) => deleteTask(db, id, ctx.config.agentId),
    (task) => ({
      message: describeWrite(
        ctx,
        `Deleted task "${task.title}" (${task.id}) as a tombstone.`,
        `would delete task "${task.title}" (${task.id})`,
      ),
      human: `${ctx.dryRun ? "Would delete" : "Deleted"} task "${task.title}" (${task.id}) as a tombstone.`,
    }),
  );
}

async function runStructure(
  ctx: CommandContext,
  args: string[],
  kind: "list" | "group",
): Promise<CommandSuccess<TaskList | TaskGroup>> {
  const sub = args[0];
  if (sub !== "add") {
    throw new BridgeError(
      "INVALID_INPUT",
      sub
        ? `Unknown ${kind} subcommand "${sub}". Use ${kind} add <name>.`
        : `Missing ${kind} subcommand. Use todo ${kind} add <name>.`,
    );
  }

  const name = args.slice(1).join(" ").trim();
  if (!name) {
    throw new BridgeError(
      "INVALID_INPUT",
      `Missing ${kind} name. Usage: todo ${kind} add <name> --confirm.`,
    );
  }

  if (!ctx.flags.confirm) {
    throw new BridgeError(
      "USER_DECLINED",
      `Refusing to create ${kind} "${name}" without --confirm. Ask the user to confirm first, then re-run with --confirm.`,
    );
  }

  const groupId = kind === "list" ? ctx.flags.group : undefined;

  if (kind === "group") {
    return withMutation(
      ctx,
      (db) => createGroup(db, { name }, ctx.config.agentId),
      (group) => ({
        message: describeWrite(
          ctx,
          `Created group "${group.name}" (${group.id}).`,
          `would create group "${group.name}" (${group.id})`,
        ),
        human: `${ctx.dryRun ? "Would create" : "Created"} group "${group.name}" (${group.id}).`,
      }),
    );
  }

  return withMutation(
    ctx,
    (db) => createList(db, { name, groupId }, ctx.config.agentId),
    (list) => {
      const where = list.groupId ? ` in group ${list.groupId}` : "";
      return {
        message: describeWrite(
          ctx,
          `Created list "${list.name}" (${list.id})${where}.`,
          `would create list "${list.name}" (${list.id})${where}`,
        ),
        human: `${ctx.dryRun ? "Would create" : "Created"} list "${list.name}" (${list.id})${where}.`,
      };
    },
  );
}

async function execute(
  command: string,
  parsed: ParsedCli,
  config: BridgeConfig,
  transport: SyncTransport,
): Promise<CommandSuccess<unknown>> {
  const ctx: CommandContext = {
    config,
    transport,
    flags: parsed.flags,
    dryRun: parsed.flags.dryRun,
  };

  switch (command) {
    case "lists":
      return runLists(ctx);
    case "groups":
      return runGroups(ctx);
    case "tasks":
      return runTasks(ctx, parsed.flags);
    case "task":
      return runTask(ctx, parsed.args);
    case "add":
      return runAdd(ctx, parsed.args);
    case "update":
      return runUpdate(ctx, parsed.args);
    case "complete":
      return runSetCompleted(ctx, parsed.args, true);
    case "uncomplete":
      return runSetCompleted(ctx, parsed.args, false);
    case "myday":
      return runMyDay(ctx, parsed.args);
    case "step":
      return runStep(ctx, parsed.args);
    case "move":
      return runMove(ctx, parsed.args);
    case "delete":
      return runDelete(ctx, parsed.args);
    case "list":
      return runStructure(ctx, parsed.args, "list");
    case "group":
      return runStructure(ctx, parsed.args, "group");
    default:
      throw new BridgeError(
        "INVALID_INPUT",
        `Unknown command "${command}". Run todo --help for usage.`,
      );
  }
}

// ---------------------------------------------------------------------------
// Error handling
// ---------------------------------------------------------------------------

function normaliseError(error: unknown): BridgeError {
  if (isBridgeError(error)) return error;
  return toBridgeError(error, "INTERNAL", "Unexpected CLI failure");
}

/**
 * Add a discovery hint to NOT_FOUND errors unless the message already tells
 * the caller which command lists valid ids.
 */
function errorMessage(error: BridgeError): string {
  if (error.code !== "NOT_FOUND") return error.message;
  if (/Run todo (tasks|lists|groups) --json/.test(error.message)) return error.message;
  if (/Group "/.test(error.message)) {
    return `${error.message} Run todo groups --json to find valid group ids.`;
  }
  if (/List "/.test(error.message)) {
    return `${error.message} Run todo lists --json to find valid list ids.`;
  }
  return `${error.message} Run todo tasks --json to find valid ids.`;
}

function reportError(
  error: unknown,
  json: boolean,
  stdout: OutputSink,
  stderr: OutputSink,
): number {
  const bridge = normaliseError(error);
  const message = errorMessage(bridge);
  if (json) {
    emitJson(stdout, {
      ok: false,
      error: { code: bridge.code, message },
    });
    return bridge.exitCode;
  }

  // CONFIG_MISSING is the remediation text the product spec asks to surface
  // verbatim, so it is printed without a code prefix.
  if (bridge.code === "CONFIG_MISSING") {
    emit(stderr, message);
  } else {
    emit(stderr, `${bridge.code}: ${message}`);
  }
  return bridge.exitCode;
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

/**
 * Run the CLI. Returns the process exit code instead of calling `process.exit`
 * so callers (and tests) stay in control.
 */
export async function runCli(argv: string[], deps: CliDeps = {}): Promise<number> {
  const stdout: OutputSink = deps.stdout ?? ((text) => process.stdout.write(text));
  const stderr: OutputSink = deps.stderr ?? ((text) => process.stderr.write(text));
  const wantsJson = argv.includes("--json");

  let parsed: ParsedCli;
  try {
    parsed = parseCliArgs(argv);
  } catch (error) {
    return reportError(error, wantsJson, stdout, stderr);
  }

  if (parsed.flags.help || parsed.command === "help") {
    emit(stdout, HELP_TEXT);
    return 0;
  }

  if (!parsed.command) {
    if (parsed.flags.json) {
      return reportError(
        new BridgeError("INVALID_INPUT", "No command given. Run todo --help for usage."),
        true,
        stdout,
        stderr,
      );
    }
    emit(stderr, HELP_TEXT);
    return 2;
  }

  if (!COMMANDS.has(parsed.command)) {
    return reportError(
      new BridgeError(
        "INVALID_INPUT",
        `Unknown command "${parsed.command}". Run todo --help for usage.`,
      ),
      parsed.flags.json,
      stdout,
      stderr,
    );
  }

  let config: BridgeConfig;
  try {
    const env: Record<string, string | undefined> = deps.env ?? process.env;
    const agent = parsed.flags.agent?.trim();
    config = loadConfig(agent ? { ...env, TODO_AGENT_ID: agent } : env);
  } catch (error) {
    return reportError(error, parsed.flags.json, stdout, stderr);
  }

  const transport = deps.transport ?? createWebdavTransport();

  let result: CommandSuccess<unknown>;
  try {
    result = await execute(parsed.command, parsed, config, transport);
  } catch (error) {
    return reportError(error, parsed.flags.json, stdout, stderr);
  }

  if (parsed.flags.json) {
    const envelope: Record<string, unknown> = {
      ok: true,
      data: result.data,
      changes: [result.summary],
      uploaded: result.uploaded,
      message: result.message,
    };
    if (result.warnings && result.warnings.length > 0) {
      envelope.warnings = result.warnings;
    }
    emitJson(stdout, envelope);
  } else {
    emit(stdout, result.human);
    for (const warning of result.warnings ?? []) {
      emit(stdout, `Warning: ${warning}`);
    }
  }
  return 0;
}

export { HELP_TEXT };
