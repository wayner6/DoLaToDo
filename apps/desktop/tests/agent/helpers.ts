import { createDB, type DB } from "@dolatodo/core";
import { expect } from "vitest";
import { AgentError, type AgentErrorCode } from "../../src/agent/errors";

export const AGENT_ID = "agent:test";
export const LAST_SYNC_AT = 1_700_000_000_000;
export const WORK_LIST_ID = "list_work";

/** Deterministic database fixture with a second list and a stable lastSyncAt. */
export function seedDb(): DB {
  const db = createDB("dev_test");
  db.settings.lastSyncAt = LAST_SYNC_AT;
  db.lists.push({
    id: WORK_LIST_ID,
    name: "Work",
    order: 1,
    createdAt: 1,
    updatedAt: 1,
    updatedBy: "dev_test",
  });
  return db;
}

export function findTask(db: DB, id: string) {
  return db.tasks.find((task) => task.id === id);
}

/** Assert that settings, deviceId and lastSyncAt survive a mutator untouched. */
export function expectPreserved(before: DB, after: DB): void {
  expect(after.deviceId).toBe(before.deviceId);
  expect(after.settings).toEqual(before.settings);
  expect(JSON.stringify(after.settings)).toBe(JSON.stringify(before.settings));
  expect(after.settings.lastSyncAt).toBe(LAST_SYNC_AT);
}

/** Assert the thrown error is an AgentError with the expected stable code. */
export function expectCode(fn: () => unknown, code: AgentErrorCode): AgentError {
  try {
    fn();
  } catch (error) {
    if (!(error instanceof AgentError)) throw error;
    expect(error.code).toBe(code);
    return error;
  }
  throw new Error(`Expected an AgentError with code ${code}`);
}
