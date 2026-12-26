/**
 * MCP tool definitions and handlers.
 *
 * Handlers run inside the app and work on its live document, so a change shows
 * up at once and follows the normal save, undo and sync path. Every result uses
 * one JSON envelope:
 *   success -> { ok: true, data, changes, message, warnings? }
 *   failure -> { ok: false, error: { code, message } }
 */
import { DEFAULT_LIST_ID, type DB } from "@dolatodo/core";
import * as z from "zod";
import { AgentError, isAgentError, type AgentErrorCode } from "./errors";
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
  toggleStep,
  updateTask,
  type ChangeSummary,
  type MutationOutcome,
  type TaskFilters,
  type TaskPatch,
} from "./mutations";
import { resolveReminder } from "./reminder";

/** The app's live document. */
export interface AgentStore {
  /** Throws `APP_NOT_READY` while the app has no writable document. */
  read(): DB;
  /** Apply an undoable change and wait until it is on disk. */
  write(next: DB): Promise<void>;
  /** Whether the user has set up multi-device sync. */
  syncConfigured(): boolean;
}

export interface ToolDeps {
  store: AgentStore;
  /**
   * Ask the user to approve a structural creation (a list or group).
   *
   * `createTodoMcpServer` asks through MCP `elicitation/create`. Without a hook
   * these tools fail with `CONFIRMATION_UNSUPPORTED` rather than creating silently.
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
  message: string;
  /** Non-blocking advisories, e.g. reminders being turned off. */
  warnings?: string[];
}

export interface ToolErrorEnvelope {
  ok: false;
  error: { code: AgentErrorCode; message: string };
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
const timeblockSchema = z
  .object({
    date: dateSchema("timeblock.date"),
    startTime: timeSchema("timeblock.startTime"),
    endTime: timeSchema("timeblock.endTime"),
  })
  .strict();

function plural(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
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
  const code = isAgentError(error) ? error.code : "INTERNAL";
  const message = error instanceof Error ? error.message : String(error);
  return toResult({ ok: false, error: { code, message } });
}

function withRead<T>(
  deps: ToolDeps,
  build: (db: DB) => { data: T; summary: ChangeSummary; message: string },
): ToolTextResult {
  try {
    const { data, summary, message } = build(deps.store.read());
    return toResult({ ok: true, data, changes: [summary], message });
  } catch (error) {
    return errorResult(error);
  }
}

/** Reading, mutating and writing happen in one turn, so no user edit can slip in between. */
async function withMutation<T>(
  deps: ToolDeps,
  mutate: (db: DB, actorId: string) => MutationOutcome<T>,
  describe: (result: T) => string,
): Promise<ToolTextResult> {
  try {
    const db = deps.store.read();
    const outcome = mutate(db, db.deviceId);
    await deps.store.write(outcome.db);
    return toResult({
      ok: true,
      data: outcome.result,
      changes: [outcome.summary],
      message: describe(outcome.result),
      ...(outcome.warnings?.length ? { warnings: outcome.warnings } : {}),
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

/** Ask the user before creating a list or group. Nothing is written unless they accept. */
async function requireStructureConfirmation(
  deps: ToolDeps,
  subject: string,
  message: string,
  relatedRequestId?: string | number,
): Promise<void> {
  if (!deps.requestConfirmation) {
    throw new AgentError(
      "CONFIRMATION_UNSUPPORTED",
      `The MCP client cannot ask the user for confirmation, so ${subject} was not created. Use a client with elicitation support or create it in the app.`,
    );
  }
  let accepted: boolean;
  try {
    accepted = await deps.requestConfirmation(message, relatedRequestId);
  } catch (error) {
    if (isAgentError(error) && error.code === "USER_DECLINED") throw error;
    const detail = error instanceof Error ? error.message : String(error);
    throw new AgentError(
      "CONFIRMATION_UNSUPPORTED",
      `The MCP client could not ask the user to confirm, so ${subject} was not created. Use a client with elicitation support or create it in the app. (${detail})`,
    );
  }
  if (!accepted) {
    throw new AgentError(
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

export function createToolSpecs(deps: ToolDeps): ToolSpec[] {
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
      "List tasks. Defaults to active (incomplete) tasks; use filter for today, overdue or completed. Optionally restrict to a list and/or search text.",
      z
        .object({
          filter: z
            .enum(["all", "today", "overdue", "completed"])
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
            throw new AgentError(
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
      "Create a task. Defaults to the app's default list when listId is omitted. For something with a start and end time (a meeting, a work session), set timeblock; it places the task on the calendar without changing dueDate. A dueTime reminds on time by default; pass reminders: [] for no reminder. Set another reminder with reminderAt (ISO with offset, epoch ms, or YYYY-MM-DD HH:mm in local time unless timeZone is given) or reminderInMinutes. Relay any warnings to the user.",
      z
        .object({
          title: z.string().min(1),
          listId: z.string().min(1).optional(),
          notes: z.string().optional(),
          dueDate: dateSchema("dueDate").optional(),
          dueTime: timeSchema("dueTime").optional(),
          isAllDay: z.boolean().optional(),
          timeblock: timeblockSchema.optional(),
          reminders: z.array(taskReminderSchema).optional(),
          importance: importanceSchema.optional(),
          steps: z.array(z.string().min(1)).optional(),
          reminderAt: reminderAtSchema.optional(),
          reminderInMinutes: reminderInMinutesSchema.optional(),
          timeZone: timeZoneSchema.optional(),
        })
        .strict(),
      async (args) =>
        withMutation(
          deps,
          (db, agentId) => {
            const active = listLists(db).result;
            const fallback = active.some((list) => list.id === DEFAULT_LIST_ID)
              ? DEFAULT_LIST_ID
              : active[0]?.id;
            const listId = args.listId ?? fallback;
            if (!listId) {
              throw new AgentError(
                "INVALID_INPUT",
                "There is no list yet. Create one in the app first.",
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
                  reminderEnabled: db.settings.reminderEnabled,
                  syncConfigured: deps.store.syncConfigured(),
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
                notes: args.notes,
                dueDate: args.dueDate,
                dueTime: args.dueTime,
                isAllDay: args.isAllDay,
                timeblock: args.timeblock,
                reminders: args.reminders,
                reminderAt,
                importance: args.importance,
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
      "Update fields on an existing task. Omit fields to leave them unchanged; pass null (or an empty string for notes) to clear notes, dueDate, dueTime or timeblock. Set reminderAt/reminderInMinutes to schedule a reminder, or clearReminder: true to remove it.",
      z
        .object({
          id: z.string().min(1),
          title: z.string().min(1).optional(),
          notes: z.string().nullable().optional(),
          dueDate: dateSchema("dueDate").nullable().optional(),
          dueTime: timeSchema("dueTime").nullable().optional(),
          isAllDay: z.boolean().nullable().optional(),
          timeblock: timeblockSchema.nullable().optional(),
          reminders: z.array(taskReminderSchema).nullable().optional(),
          importance: importanceSchema.optional(),
          reminderAt: reminderAtSchema.optional(),
          reminderInMinutes: reminderInMinutesSchema.optional(),
          clearReminder: z.boolean().optional(),
          timeZone: timeZoneSchema.optional(),
        })
        .strict(),
      async (args) =>
        withMutation(
          deps,
          (db, agentId) => {
            const patch: TaskPatch = {};
            if (args.title !== undefined) patch.title = args.title;
            if (args.notes !== undefined) {
              patch.notes = args.notes === "" ? null : args.notes;
            }
            if (args.dueDate !== undefined) patch.dueDate = args.dueDate;
            if (args.dueTime !== undefined) patch.dueTime = args.dueTime;
            if (args.isAllDay !== undefined) patch.isAllDay = args.isAllDay;
            if (args.timeblock !== undefined) patch.timeblock = args.timeblock;
            if (args.reminders !== undefined) patch.reminders = args.reminders;
            if (args.importance !== undefined) patch.importance = args.importance;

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
                  reminderEnabled: db.settings.reminderEnabled,
                  syncConfigured: deps.store.syncConfigured(),
                },
              );
              patch.reminderAt = resolved.reminderAt;
              warnings.push(...resolved.warnings);
            }

            if (Object.keys(patch).length === 0) {
              throw new AgentError(
                "INVALID_INPUT",
                "Nothing to update. Provide at least one of title, notes, dueDate, dueTime, importance, reminderAt, reminderInMinutes or clearReminder.",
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
      "Delete a task. Name the task and get the user's approval first, then pass confirm: true. The user can still undo it in the app.",
      z
        .object({
          id: z.string().min(1),
          confirm: z.boolean().optional(),
        })
        .strict(),
      async (args) => {
        if (args.confirm !== true) {
          return toResult({
            ok: false,
            error: {
              code: "INVALID_INPUT",
              message: `Refusing to delete task "${args.id}" without confirm: true. Ask the user first, then retry with confirm: true.`,
            },
          });
        }
        return withMutation(
          deps,
          (db, agentId) => deleteTask(db, args.id, agentId),
          (task) =>
            `Deleted task "${task.title}" (${task.id}).`,
        );
      },
    ),
  ];
}
