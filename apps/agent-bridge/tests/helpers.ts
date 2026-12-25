import {
  createDB,
  type DB,
  type SyncTransport,
  type WebdavDownloadResult,
  type WebdavUploadResult,
} from "@dolatodo/core";
import { expect } from "vitest";
import { BridgeError, type BridgeErrorCode } from "../src/errors";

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

/** Assert the thrown error is a BridgeError with the expected stable code. */
export function expectCode(fn: () => unknown, code: BridgeErrorCode): BridgeError {
  try {
    fn();
  } catch (error) {
    if (!(error instanceof BridgeError)) throw error;
    expect(error.code).toBe(code);
    return error;
  }
  throw new Error(`Expected a BridgeError with code ${code}`);
}

/** Async variant for promise-returning operations. */
export async function expectCodeAsync(
  fn: () => Promise<unknown>,
  code: BridgeErrorCode,
): Promise<BridgeError> {
  try {
    await fn();
  } catch (error) {
    if (!(error instanceof BridgeError)) throw error;
    expect(error.code).toBe(code);
    return error;
  }
  throw new Error(`Expected a BridgeError with code ${code}`);
}

export interface FakeTransportOptions {
  download?: WebdavDownloadResult | null;
  upload?: (body: string, ifMatch?: string | null) => WebdavUploadResult;
}

/** Minimal in-memory SyncTransport for read-path tests. */
export function createFakeTransport(options: FakeTransportOptions = {}): SyncTransport {
  return {
    cryptoEncrypt: async () => {
      throw new Error("crypto not supported in tests");
    },
    cryptoDecrypt: async () => {
      throw new Error("crypto not supported in tests");
    },
    webdavTest: async () => ({ status: 200 }),
    webdavDownload: async () => options.download ?? null,
    webdavUpload: async (_url, _user, _password, body, ifMatch) => {
      if (options.upload) return options.upload(body, ifMatch);
      return { status: 201, precondition: false };
    },
    webdavMkcol: async () => ({ status: 201 }),
    webdavUploadBinary: async () => ({ status: 200 }),
    webdavDownloadBinary: async () => null,
  };
}
