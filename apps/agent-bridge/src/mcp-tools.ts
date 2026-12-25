/**
 * MCP tool definitions and handlers.
 *
 * The tools are thin wrappers around the shared backend mutators in
 * `./mutations`, invoked through `readRemote` / `mutateRemote`. They are
 * exported as plain specs so they can be unit-tested without an MCP transport;
 * `./mcp` registers the same specs on an `McpServer`.
 *
 * Results reuse the CLI envelope so an agent sees one contract everywhere:
 *   success -> { ok: true, data, changes, uploaded, message }
 *   failure -> { ok: false, error: { code, message } }
 */
import {
  DEFAULT_LIST_ID,
  addDaysISO,
  todayISO,
  type DB,
  type SyncTransport,
} from "@dolatodo/core";
import * as z from "zod";
import { mutateRemote, readRemote } from "./agent";
import type { BridgeConfig } from "./config";
import { loadConfig } from "./config";
import {
  BridgeError,
  isBridgeError,
  toBridgeError,
  type BridgeErrorCode,
} from "./errors";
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
  type TaskFilters,
  type TaskPatch,
} from "./mutations";
import { createWebdavTransport } from "./transport";
import { resolveReminder } from "./reminder";

/** Injectable dependencies shared by every tool. */
export interface McpDeps {
  /** Environment to read configuration from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /** Custom sync transport (tests, embedding). Defaults to the WebDAV transport. */
  transport?: SyncTransport;
  /**
   * Ask the user to approve a structural creation (a list or group).
   *
   * `createTodoMcpServer` wires the default to MCP `elicitation/create`. The
   * optional `relatedRequestId` lets the HTTP transport route the prompt onto
   * the response stream of the tool call. Tools invoked without a hook (bare
   * `createToolSpecs`) fail with `CONFIRMATION_UNSUPPORTED` rather than
   * creating silently.
   */
  requestConfirmation?: (
    message: string,
    relatedRequestId?: string | number,
  ) => Promise<boolean>;
}

/** Per-call context the MCP SDK passes alongside the tool arguments. */
export interface ToolCallContext {
  /** JSON-RPC id of the `tools/call` request, used for related server requests. */
  requestId?: string | number;
}

export interface ToolTextResult {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
  /** Allow compatibility with the SDK's `CallToolResult` index signature. */
  [key: string]: unknown;
}

export interface ToolSuccessEnvelope<T> {
  ok: true;
  data: T;
  changes: ChangeSummary[];
  uploaded: boolean;
  message: string;
  /** Non-blocking advisories, e.g. reminder sync latency or disabled reminders. */
  warnings?: string[];
}

export interface ToolErrorEnvelope {
  ok: false;
  error: { code: BridgeErrorCode; message: string };
}

export type ToolEnvelope<T = unknown> =
  | ToolSuccessEnvelope<T>
  | ToolErrorEnvelope;

/** A tool the server can register, independent of the MCP transport. */
export interface ToolSpec {
  name: string;
  description: string;
  schema: z.ZodType;
  handler: (args: unknown, context?: ToolCallContext) => Promise<ToolTextResult>;
}

type ToolHandler = (
  args: unknown,
  context?: ToolCallContext,
) => Promise<ToolTextResult>;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const dateSchema = (label: string) =>
  z.string().regex(DATE_RE, `${label} must be a YYYY-MM-DD date string`);

const timeSchema = (label = "dueTime") =>
  z.string().regex(TIME_RE, `${label} must be a HH:mm time string`);

const taskReminderSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("offset"), minutes: z.number().finite() }).strict(),
  z
    .object({
      kind: z.literal("dayOffset"),
      days: z.number().int(),
      time: timeSchema("time"),
    })
    .strict(),
  z.object({ kind: z.literal("absolute"), at: z.number().positive() }).strict(),
]);

const reminderAtSchema = z.union([z.string().min(1), z.number()]);
const reminderInMinutesSchema = z.number().positive();
const timeZoneSchema = z.string().min(1);

const importanceSchema = z.enum(["normal", "high"]);
const kindSchema = z.enum(["todo", "event"]);

const myDayDateSchema = z.union([
  dateSchema("myDay"),
  z.literal("today"),
  z.literal("tomorrow"),
  z.null(),
]);

function plural(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

function resolveMyDayDate(value: string | null): string | null {
  if (value === null) return null;
  if (value === "today") return todayISO();
  if (value === "tomorrow") return addDaysISO(todayISO(), 1);
  return value;
}

function toResult(envelope: ToolEnvelope): ToolTextResult {
  const result: ToolTextResult = {
    content: [{ type: "text", text: JSON.stringify(envelope) }],
  };
  if (!envelope.ok) result.isError = true;
  return result;
}

function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "arguments";
      return `${path}: ${issue.message}`;
    })
    .join("; ");
}

function errorResult(error: unknown): ToolTextResult {
  const bridge: BridgeError = isBridgeError(error)
    ? error
    : toBridgeError(error, "INTERNAL", "Unexpected MCP tool failure");
  return toResult({
    ok: false,
    error: { code: bridge.code, message: bridge.message },
  });
}

function resolveEnv(deps: McpDeps): Record<string, string | undefined> {
  return deps.env ?? process.env;
}

function resolveTransport(deps: McpDeps): SyncTransport {
  return deps.transport ?? createWebdavTransport();
}

/**
 * Load configuration and read the remote document. Configuration errors are
 * raised before any transport call, so a missing WebDAV setup never touches
 * the network.
 */
async function withRead<T>(
  deps: McpDeps,
  build: (db: DB, config: BridgeConfig) => {
    data: T;
    summary: ChangeSummary;
    message: string;
  },
): Promise<ToolTextResult> {
  try {
    const config = loadConfig(resolveEnv(deps));
    const { db } = await readRemote(config, resolveTransport(deps));
    const { data, summary, message } = build(db, config);
    return toResult({
      ok: true,
      data,
      changes: [summary],
      uploaded: false,
      message,
    });
  } catch (error) {
    return errorResult(error);
  }
}

/** Apply a pure mutator and upload the result through the backend sync path. */
async function withMutation<T>(
  deps: McpDeps,
  mutate: (db: DB, agentId: string, config: BridgeConfig) => MutationOutcome<T>,
  describe: (result: T) => string,
): Promise<ToolTextResult> {
  try {
    const config = loadConfig(resolveEnv(deps));
    const outcome = await mutateRemote(
      config,
      (db) => mutate(db, config.agentId, config),
      { transport: deps.transport },
    );
    return toResult({
      ok: true,
      data: outcome.result,
      changes: [outcome.summary],
      uploaded: outcome.uploaded,
      message: describe(outcome.result),
      ...(outcome.warnings && outcome.warnings.length > 0
        ? { warnings: outcome.warnings }
        : {}),
    });
  } catch (error) {
    return errorResult(error);
  }
}

function attachWarnings<T>(
  outcome: MutationOutcome<T>,
  warnings: string[],
): MutationOutcome<T> {
  return warnings.length > 0 ? { ...outcome, warnings } : outcome;
}

/**
 * Ask the user to approve a structural creation before anything is downloaded,
 * mutated or uploaded.
 *
 * - No confirmation hook (bare specs) -> `CONFIRMATION_UNSUPPORTED`.
 * - Decline/cancel (the hook resolves `false`) -> `USER_DECLINED`.
 * - The hook throwing (client without elicitation, transport error) ->
 *   `CONFIRMATION_UNSUPPORTED`.
 *
 * None of these paths touch the transport, so a refused creation performs zero
 * WebDAV requests.
 */
async function requireStructureConfirmation(
  deps: McpDeps,
  subject: string,
  message: string,
  relatedRequestId?: string | number,
): Promise<void> {
  if (!deps.requestConfirmation) {
    throw new BridgeError(
      "CONFIRMATION_UNSUPPORTED",
      `The MCP client cannot ask the user for confirmation, so ${subject} was not created. Use a client with elicitation support or create it in the app.`,
    );
  }
  let accepted: boolean;
  try {
    accepted = await deps.requestConfirmation(message, relatedRequestId);
  } catch (error) {
    if (isBridgeError(error) && error.code === "USER_DECLINED") throw error;
    const detail = error instanceof Error ? error.message : String(error);
    throw new BridgeError(
      "CONFIRMATION_UNSUPPORTED",
      `The MCP client could not ask the user to confirm, so ${subject} was not created. Use a client with elicitation support or create it in the app. (${detail})`,
    );
  }
  if (!accepted) {
    throw new BridgeError(
      "USER_DECLINED",
      `The user declined to create ${subject}. Nothing was created.`,
    );
  }
}

function makeSpec<S extends z.ZodType>(
  name: string,
  description: string,
  schema: S,
  handle: (
    args: z.infer<S>,
    context?: ToolCallContext,
  ) => Promise<ToolTextResult>,
): ToolSpec {
  const handler: ToolHandler = async (raw, context) => {
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      return toResult({
        ok: false,
        error: { code: "INVALID_INPUT", message: formatZodError(parsed.error) },
      });
    }
    return handle(parsed.data, context);
  };
  return { name, description, schema, handler };
}

/**
 * Build the tool specs. Handlers close over `deps`, so tests can inject a fake
 * transport and environment while the MCP registration stays transport-free.
 */
export function createToolSpecs(deps: McpDeps = {}): ToolSpec[] {
  return [
    makeSpec(
      "todo_list_lists",
      "List the user's task lists with their ids. Use the ids when creating, moving or filtering tasks.",
      z.object({}).strict(),
      async () =>
        withRead(deps, (db) => {
          const { result, summary } = listLists(db);
          return {
            data: result,
            summary,
            message: `Found ${plural(result.length, "list")}.`,
          };
        }),
    ),

    makeSpec(
      "todo_list_groups",
      "List the user's task groups with their ids.",
      z.object({}).strict(),
      async () =>
        withRead(deps, (db) => {
          const { result, summary } = listGroups(db);
          return {
            data: result,
            summary,
            message: `Found ${plural(result.length, "group")}.`,
          };
        }),
    ),

    makeSpec(
      "todo_create_list",
      "Create a new task list, optionally inside an existing group. The user is asked to confirm first; nothing is written unless they accept. Names are unique case-insensitively.",
      z
        .object({
          name: z.string().trim().min(1).max(100),
          groupId: z.string().min(1).optional(),
        })
        .strict(),
      async (args, context) => {
        // Configuration and prompting come before any transport call.
        try {
          loadConfig(resolveEnv(deps));
        } catch (error) {
          return errorResult(error);
        }
        const target = args.groupId ? ` in group "${args.groupId}"` : "";
        const message = `Create a new task list "${args.name.trim()}"${target}?`;
        try {
          await requireStructureConfirmation(
            deps,
            `list "${args.name.trim()}"`,
            message,
            context?.requestId,
          );
        } catch (error) {
          return errorResult(error);
        }
        return withMutation(
          deps,
          (db, agentId) => createList(db, { name: args.name, groupId: args.groupId }, agentId),
          (list) => `Created list "${list.name}" (${list.id}).`,
        );
      },
    ),

    makeSpec(
      "todo_create_group",
      "Create a new task group for organizing lists. The user is asked to confirm first; nothing is written unless they accept. Names are unique case-insensitively.",
      z.object({ name: z.string().trim().min(1).max(100) }).strict(),
      async (args, context) => {
        try {
          loadConfig(resolveEnv(deps));
        } catch (error) {
          return errorResult(error);
        }
        const message = `Create a new task group "${args.name.trim()}"?`;
        try {
          await requireStructureConfirmation(
            deps,
            `group "${args.name.trim()}"`,
            message,
            context?.requestId,
          );
        } catch (error) {
          return errorResult(error);
        }
        return withMutation(
          deps,
          (db, agentId) => createGroup(db, { name: args.name }, agentId),
          (group) => `Created group "${group.name}" (${group.id}).`,
        );
      },
    ),

    makeSpec(
      "todo_list_tasks",
      "List tasks. Defaults to active (incomplete) tasks; use filter for My Day, today, overdue or completed. Optionally restrict to a list and/or search text.",
      z
        .object({
          filter: z
            .enum(["all", "myDay", "today", "overdue", "completed"])
            .optional(),
          listId: z.string().min(1).optional(),
          search: z.string().min(1).optional(),
        })
        .strict(),
      async (args) =>
        withRead(deps, (db) => {
          if (
            args.listId &&
            !listLists(db).result.some((list) => list.id === args.listId)
          ) {
            throw new BridgeError(
              "NOT_FOUND",
              `List "${args.listId}" was not found. Call todo_list_lists to see list ids.`,
            );
          }
          const filters: TaskFilters = {
            filter: args.filter,
            listId: args.listId,
            search: args.search,
          };
          const { result, summary } = listTasks(db, filters);
          return {
            data: result,
            summary,
            message: `Found ${plural(result.length, "task")}.`,
          };
        }),
    ),

    makeSpec(
      "todo_get_task",
      "Get one task by id, including its steps and metadata.",
      z.object({ id: z.string().min(1) }).strict(),
      async (args) =>
        withRead(deps, (db) => {
          const { result, summary } = getTask(db, args.id);
          return {
            data: result,
            summary,
            message: `Task "${result.title}".`,
          };
        }),
    ),

    makeSpec(
      "todo_create_task",
      "Create a task. Defaults to the app's default list when listId is omitted. myDay true adds it to today's My Day; a YYYY-MM-DD string pins a specific day. Set a reminder with reminderAt (ISO with offset, epoch ms, or YYYY-MM-DD HH:mm plus timeZone) or reminderInMinutes; warnings are returned when the reminder is under 20 minutes or reminders are disabled.",
      z
        .object({
          title: z.string().min(1),
          listId: z.string().min(1).optional(),
          kind: kindSchema.optional(),
          notes: z.string().optional(),
          startDate: dateSchema("startDate").optional(),
          startTime: timeSchema("startTime").optional(),
          dueDate: dateSchema("dueDate").optional(),
          dueTime: timeSchema("dueTime").optional(),
          isAllDay: z.boolean().optional(),
          reminders: z.array(taskReminderSchema).optional(),
          importance: importanceSchema.optional(),
          myDay: z
            .union([z.boolean(), dateSchema("myDay")])
            .optional(),
          steps: z.array(z.string().min(1)).optional(),
          reminderAt: reminderAtSchema.optional(),
          reminderInMinutes: reminderInMinutesSchema.optional(),
          timeZone: timeZoneSchema.optional(),
        })
        .strict(),
      async (args) =>
        withMutation(
          deps,
          (db, agentId, config) => {
            const active = listLists(db).result;
            const fallback = active.some((list) => list.id === DEFAULT_LIST_ID)
              ? DEFAULT_LIST_ID
              : active[0]?.id;
            const listId = args.listId ?? fallback;
            if (!listId) {
              throw new BridgeError(
                "INVALID_INPUT",
                "No task list exists in the todo document. Create one in the app first.",
              );
            }

            const warnings: string[] = [];
            let reminderAt: number | undefined;
            if (
              args.reminderAt !== undefined ||
              args.reminderInMinutes !== undefined
            ) {
              const resolved = resolveReminder(
                {
                  reminderAt: args.reminderAt,
                  reminderInMinutes: args.reminderInMinutes,
                  timeZone: args.timeZone,
                },
                {
                  now: Date.now(),
                  timeZone: config.timeZone,
                  reminderEnabled: db.settings.reminderEnabled,
                },
              );
              reminderAt = resolved.reminderAt ?? undefined;
              warnings.push(...resolved.warnings);
            }

            const outcome = createTask(
              db,
              {
                listId,
                title: args.title,
                kind: args.kind,
                notes: args.notes,
                startDate: args.startDate,
                startTime: args.startTime,
                dueDate: args.dueDate,
                dueTime: args.dueTime,
                isAllDay: args.isAllDay,
                reminders: args.reminders,
                reminderAt,
                importance: args.importance,
                myDay: args.myDay,
                steps: args.steps,
              },
              agentId,
            );
            return attachWarnings(outcome, warnings);
          },
          (task) => `Created task "${task.title}" (${task.id}).`,
        ),
    ),

    makeSpec(
      "todo_update_task",
      "Update fields on an existing task. Omit fields to leave them unchanged; pass null (or an empty string for notes) to clear notes, dueDate, dueTime or myDay. Set reminderAt/reminderInMinutes to schedule a reminder, or clearReminder: true to remove it.",
      z
        .object({
          id: z.string().min(1),
          title: z.string().min(1).optional(),
          notes: z.string().nullable().optional(),
          startDate: dateSchema("startDate").nullable().optional(),
          startTime: timeSchema("startTime").nullable().optional(),
          dueDate: dateSchema("dueDate").nullable().optional(),
          dueTime: timeSchema("dueTime").nullable().optional(),
          isAllDay: z.boolean().nullable().optional(),
          reminders: z.array(taskReminderSchema).nullable().optional(),
          importance: importanceSchema.optional(),
          myDay: myDayDateSchema.optional(),
          reminderAt: reminderAtSchema.optional(),
          reminderInMinutes: reminderInMinutesSchema.optional(),
          clearReminder: z.boolean().optional(),
          timeZone: timeZoneSchema.optional(),
        })
        .strict(),
      async (args) =>
        withMutation(
          deps,
          (db, agentId, config) => {
            const patch: TaskPatch = {};
            if (args.title !== undefined) patch.title = args.title;
            if (args.notes !== undefined) {
              patch.notes = args.notes === "" ? null : args.notes;
            }
            if (args.startDate !== undefined) patch.startDate = args.startDate;
            if (args.startTime !== undefined) patch.startTime = args.startTime;
            if (args.dueDate !== undefined) patch.dueDate = args.dueDate;
            if (args.dueTime !== undefined) patch.dueTime = args.dueTime;
            if (args.isAllDay !== undefined) patch.isAllDay = args.isAllDay;
            if (args.reminders !== undefined) patch.reminders = args.reminders;
            if (args.importance !== undefined) patch.importance = args.importance;
            if (args.myDay !== undefined) {
              patch.myDay = resolveMyDayDate(args.myDay);
            }

            const hasReminder =
              args.reminderAt !== undefined ||
              args.reminderInMinutes !== undefined ||
              args.clearReminder === true;
            const warnings: string[] = [];
            if (hasReminder) {
              const resolved = resolveReminder(
                {
                  reminderAt: args.reminderAt,
                  reminderInMinutes: args.reminderInMinutes,
                  clearReminder: args.clearReminder === true,
                  timeZone: args.timeZone,
                },
                {
                  now: Date.now(),
                  timeZone: config.timeZone,
                  reminderEnabled: db.settings.reminderEnabled,
                },
              );
              patch.reminderAt = resolved.reminderAt;
              warnings.push(...resolved.warnings);
            }

            if (Object.keys(patch).length === 0) {
              throw new BridgeError(
                "INVALID_INPUT",
                "Nothing to update. Provide at least one of title, notes, dueDate, dueTime, importance, myDay, reminderAt, reminderInMinutes or clearReminder.",
              );
            }
            const outcome = updateTask(db, args.id, patch, agentId);
            return attachWarnings(outcome, warnings);
          },
          (task) => `Updated task "${task.title}".`,
        ),
    ),

    makeSpec(
      "todo_complete_task",
      "Mark a task complete or incomplete. Completing a recurring task also creates its next occurrence. Defaults to complete.",
      z
        .object({
          id: z.string().min(1),
          completed: z.boolean().optional(),
        })
        .strict(),
      async (args) => {
        const completed = args.completed ?? true;
        return withMutation(
          deps,
          (db, agentId) => completeTask(db, args.id, completed, agentId),
          (task) =>
            `${completed ? "Completed" : "Uncompleted"} task "${task.title}".`,
        );
      },
    ),

    makeSpec(
      "todo_set_my_day",
      "Add a task to My Day for a date, or pass date null to remove it from My Day. Relative values today and tomorrow are supported.",
      z.object({ id: z.string().min(1), date: myDayDateSchema }).strict(),
      async (args) => {
        const date = resolveMyDayDate(args.date);
        return withMutation(
          deps,
          (db, agentId) => setMyDay(db, args.id, date, agentId),
          (task) =>
            date === null
              ? `Removed task "${task.title}" from My Day.`
              : `Set My Day for "${task.title}" to ${date}.`,
        );
      },
    ),

    makeSpec(
      "todo_add_step",
      "Add a step (checklist item) to a task.",
      z.object({ taskId: z.string().min(1), title: z.string().min(1) }).strict(),
      async (args) =>
        withMutation(
          deps,
          (db, agentId) => addStep(db, args.taskId, args.title, agentId),
          (step) =>
            `Added step "${step.title}" (${step.id}) to task ${args.taskId}.`,
        ),
    ),

    makeSpec(
      "todo_toggle_step",
      "Toggle a step's completed state.",
      z
        .object({ taskId: z.string().min(1), stepId: z.string().min(1) })
        .strict(),
      async (args) =>
        withMutation(
          deps,
          (db, agentId) => toggleStep(db, args.taskId, args.stepId, agentId),
          (step) =>
            `Toggled step "${step.title}" to ${step.completed ? "completed" : "incomplete"}.`,
        ),
    ),

    makeSpec(
      "todo_delete_step",
      "Delete a step from a task (soft delete).",
      z
        .object({ taskId: z.string().min(1), stepId: z.string().min(1) })
        .strict(),
      async (args) =>
        withMutation(
          deps,
          (db, agentId) => deleteStep(db, args.taskId, args.stepId, agentId),
          (step) => `Deleted step "${step.title}" (${step.id}).`,
        ),
    ),

    makeSpec(
      "todo_move_task",
      "Move a task to another list. Use todo_list_lists to find list ids.",
      z
        .object({ id: z.string().min(1), listId: z.string().min(1) })
        .strict(),
      async (args) =>
        withMutation(
          deps,
          (db, agentId) => moveTask(db, args.id, args.listId, agentId),
          (task) => `Moved task "${task.title}" to list ${args.listId}.`,
        ),
    ),

    makeSpec(
      "todo_delete_task",
      "Delete a task as a tombstone. This is destructive and requires confirm: true.",
      z
        .object({
          id: z.string().min(1),
          confirm: z.boolean().optional(),
        })
        .strict(),
      async (args) => {
        // Report a missing WebDAV setup consistently before any argument-level
        // refusal. `loadConfig` performs no network I/O.
        try {
          loadConfig(resolveEnv(deps));
        } catch (error) {
          return errorResult(error);
        }
        if (args.confirm !== true) {
          return toResult({
            ok: false,
            error: {
              code: "INVALID_INPUT",
              message: `Refusing to delete task "${args.id}" without confirm: true. Re-run with confirm: true to delete it as a tombstone.`,
            },
          });
        }
        return withMutation(
          deps,
          (db, agentId) => deleteTask(db, args.id, agentId),
          (task) =>
            `Deleted task "${task.title}" (${task.id}) as a tombstone.`,
        );
      },
    ),
  ];
}

/** Tool names in registration order (useful for tests and docs). */
export const TOOL_NAMES = createToolSpecs().map((spec) => spec.name);

/** Run one tool by name, validating its arguments. Intended for tests/embedding. */
export async function invokeTool(
  name: string,
  args: unknown,
  deps: McpDeps = {},
): Promise<ToolTextResult> {
  const spec = createToolSpecs(deps).find((candidate) => candidate.name === name);
  if (!spec) {
    return toResult({
      ok: false,
      error: { code: "INVALID_INPUT", message: `Unknown tool "${name}".` },
    });
  }
  return spec.handler(args);
}

/** Convenience for callers that only need the parsed JSON payload. */
export function parseToolResult(result: ToolTextResult): ToolEnvelope {
  return JSON.parse(result.content[0]?.text ?? "{}") as ToolEnvelope;
}
