/**
 * Headless WebDAV todo backend for AI agents.
 *
 * High-level entry points are `readRemote` and `mutateRemote`; the pure
 * mutators in `./mutations` can be used directly in dry-run flows or when the
 * caller already holds a document.
 */
export {
  DEFAULT_AGENT_ID,
  loadConfig,
  toSyncConfig,
  type BridgeConfig,
} from "./config";
export {
  BridgeError,
  CONFIG_MISSING_MESSAGE,
  ENCRYPTED_REMOTE_MESSAGE,
  exitCodeFor,
  isBridgeError,
  redactCredentials,
  redactUrl,
  toBridgeError,
  type BridgeErrorCode,
  type BridgeErrorOptions,
} from "./errors";
export {
  WebdavTransport,
  createWebdavTransport,
  type FetchLike,
  type WebdavTransportOptions,
} from "./transport";
export { fetchRemote, type RemoteDocument } from "./remote";
export {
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
  updateStep,
  updateTask,
  type ChangeSummary,
  type CreateGroupInput,
  type CreateListInput,
  type CreateTaskInput,
  type MutationOutcome,
  type OperationResult,
  type StepPatch,
  type TaskFilterMode,
  type TaskFilters,
  type TaskPatch,
} from "./mutations";
export {
  mutateRemote,
  readRemote,
  type MutateOptions,
  type MutateRemoteOutcome,
} from "./agent";
export {
  REMINDER_DISABLED_WARNING,
  REMINDER_LEAD_TIME_MS,
  REMINDER_SYNC_WARNING,
  isValidTimeZone,
  parseDurationToMinutes,
  resolveReminder,
  type ReminderInput,
  type ResolveReminderOptions,
  type ResolvedReminder,
} from "./reminder";
