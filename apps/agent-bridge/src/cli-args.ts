/**
 * Argument parsing and value normalisation for the `todo` CLI.
 *
 * Kept separate from `cli.ts` so the command dispatch stays readable and the
 * date/flag rules can be unit-tested without touching the network layer.
 */
import { parseArgs } from "node:util";
import { addDaysISO, todayISO } from "@dolatodo/core";
import { BridgeError } from "./errors";

const OPTIONS = {
  json: { type: "boolean" },
  "dry-run": { type: "boolean" },
  agent: { type: "string" },
  help: { type: "boolean", short: "h" },
  myday: { type: "boolean" },
  today: { type: "boolean" },
  overdue: { type: "boolean" },
  completed: { type: "boolean" },
  list: { type: "string" },
  group: { type: "string" },
  confirm: { type: "boolean" },
  search: { type: "string" },
  due: { type: "string" },
  time: { type: "string" },
  block: { type: "string" },
  "all-day": { type: "boolean" },
  importance: { type: "string" },
  notes: { type: "string" },
  step: { type: "string", multiple: true },
  title: { type: "string" },
  date: { type: "string" },
  remove: { type: "boolean" },
  yes: { type: "boolean" },
  remind: { type: "string" },
  "remind-in": { type: "string" },
  "no-remind": { type: "boolean" },
  timezone: { type: "string" },
} as const;

export interface CliFlags {
  json: boolean;
  dryRun: boolean;
  help: boolean;
  agent: string | undefined;
  myday: boolean;
  today: boolean;
  overdue: boolean;
  completed: boolean;
  list: string | undefined;
  group: string | undefined;
  confirm: boolean;
  search: string | undefined;
  due: string | undefined;
  time: string | undefined;
  block: string | undefined;
  allDay: boolean | undefined;
  importance: string | undefined;
  notes: string | undefined;
  steps: string[];
  title: string | undefined;
  date: string | undefined;
  remove: boolean;
  yes: boolean;
  remind: string | undefined;
  remindIn: string | undefined;
  noRemind: boolean;
  timezone: string | undefined;
}

export interface ParsedCli {
  /** First positional, e.g. `add`. `undefined` when no command was given. */
  command: string | undefined;
  /** Positionals after the command (a step subcommand lives in `args[0]`). */
  args: string[];
  flags: CliFlags;
}

interface ParsedValues {
  json?: boolean;
  "dry-run"?: boolean;
  agent?: string;
  help?: boolean;
  myday?: boolean;
  today?: boolean;
  overdue?: boolean;
  completed?: boolean;
  list?: string;
  group?: string;
  confirm?: boolean;
  search?: string;
  due?: string;
  time?: string;
  block?: string;
  "all-day"?: boolean;
  importance?: string;
  notes?: string;
  step?: string[];
  title?: string;
  date?: string;
  remove?: boolean;
  yes?: boolean;
  remind?: string;
  "remind-in"?: string;
  "no-remind"?: boolean;
  timezone?: string;
}

/**
 * Parse argv. `node:util.parseArgs` is strict, so typos such as `--jsno`
 * fail loudly instead of being silently ignored.
 */
export function parseCliArgs(argv: string[]): ParsedCli {
  let values: ParsedValues;
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: argv,
      options: OPTIONS,
      allowPositionals: true,
      strict: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BridgeError("INVALID_INPUT", `Invalid command line: ${detail}`);
  }

  return {
    command: positionals[0],
    args: positionals.slice(1),
    flags: {
      json: values.json === true,
      dryRun: values["dry-run"] === true,
      help: values.help === true,
      agent: values.agent,
      myday: values.myday === true,
      today: values.today === true,
      overdue: values.overdue === true,
      completed: values.completed === true,
      list: values.list,
      group: values.group,
      confirm: values.confirm === true,
      search: values.search,
      due: values.due,
      time: values.time,
      block: values.block,
      allDay: values["all-day"],
      importance: values.importance,
      notes: values.notes,
      steps: Array.isArray(values.step) ? values.step : [],
      title: values.title,
      date: values.date,
      remove: values.remove === true,
      yes: values.yes === true,
      remind: values.remind,
      remindIn: values["remind-in"],
      noRemind: values["no-remind"] === true,
      timezone: values.timezone,
    },
  };
}

/**
 * Turn a required positional into its value or fail with usage guidance.
 */
export function requireArg(value: string | undefined, name: string): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    throw new BridgeError(
      "INVALID_INPUT",
      `Missing ${name}. Run todo --help for usage.`,
    );
  }
  return trimmed;
}

/**
 * Resolve `today`, `tomorrow` or `YYYY-MM-DD` (local calendar) to an ISO date.
 * Calendar validity is enforced by the backend mutators.
 */
export function resolveDateArg(value: string): string {
  const trimmed = value.trim();
  const normalized = trimmed.toLowerCase();
  if (normalized === "today") return todayISO();
  if (normalized === "tomorrow") return addDaysISO(todayISO(), 1);
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  throw new BridgeError(
    "INVALID_INPUT",
    `Invalid date "${value}". Use today, tomorrow or YYYY-MM-DD.`,
  );
}

/** Resolve an empty value (used to clear a field) to `undefined`. */
export function optionalDate(value: string | undefined): string | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  return resolveDateArg(value);
}

/** Validate a 24-hour `HH:mm` time. */
export function resolveTimeArg(value: string): string {
  const trimmed = value.trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)) {
    throw new BridgeError(
      "INVALID_INPUT",
      `Invalid time "${value}". Use HH:mm in 24-hour time.`,
    );
  }
  return trimmed;
}

/** Resolve an empty time (used to clear a field) to `undefined`. */
export function optionalTime(value: string | undefined): string | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  return resolveTimeArg(value);
}

export function parseImportance(value: string): "normal" | "high" {
  const normalized = value.trim().toLowerCase();
  if (normalized === "normal" || normalized === "high") return normalized;
  throw new BridgeError(
    "INVALID_INPUT",
    `Invalid importance "${value}". Use normal or high.`,
  );
}

/** Parses `--block "<date> HH:mm-HH:mm"`; `resolveDate` accepts today/tomorrow too. */
export function parseTimeblock(
  value: string,
  resolveDate: (input: string) => string,
): { date: string; startTime: string; endTime: string } {
  const match = /^(\S+)\s+(\d{1,2}:\d{2})\s*[-–~]\s*(\d{1,2}:\d{2})$/.exec(value.trim());
  if (!match) {
    throw new BridgeError(
      "INVALID_INPUT",
      `Invalid time block "${value}". Use "YYYY-MM-DD HH:mm-HH:mm".`,
    );
  }
  return {
    date: resolveDate(match[1]),
    startTime: match[2].padStart(5, "0"),
    endTime: match[3].padStart(5, "0"),
  };
}
