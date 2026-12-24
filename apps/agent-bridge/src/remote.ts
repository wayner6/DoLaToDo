import {
  CURRENT_SCHEMA_VERSION,
  normalizeDb,
  resolveDataUrl,
  type DB,
  type SyncTransport,
} from "@macrohard-todo/core";
import type { BridgeConfig } from "./config";
import {
  BridgeError,
  ENCRYPTED_REMOTE_MESSAGE,
  isBridgeError,
  redactUrl,
} from "./errors";

export interface RemoteDocument {
  db: DB;
  /** ETag captured from the GET, when the server exposes one. */
  etag: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Download and validate the WebDAV `data.json` document.
 *
 * The returned database is the *authoritative* remote snapshot: writes must be
 * built on top of it so `settings`, `deviceId` and `lastSyncAt` survive.
 */
export async function fetchRemote(
  config: BridgeConfig,
  transport: SyncTransport,
): Promise<RemoteDocument> {
  const url = resolveDataUrl(config.webdavUrl);
  const displayUrl = redactUrl(url);

  let download: Awaited<ReturnType<SyncTransport["webdavDownload"]>>;
  try {
    download = await transport.webdavDownload(url, config.webdavUser, config.webdavPassword);
  } catch (error) {
    if (isBridgeError(error)) throw error;
    throw new BridgeError("NETWORK_ERROR", `Failed to download ${displayUrl}.`, {
      url: displayUrl,
      cause: error,
    });
  }

  if (!download) {
    throw new BridgeError(
      "REMOTE_NOT_FOUND",
      `No synced todo document was found at ${displayUrl}. Open the app, run a WebDAV sync once so the document is created, then retry.`,
      { url: displayUrl },
    );
  }

  const body = download.body ?? "";
  if (!body.trim()) {
    throw new BridgeError(
      "REMOTE_NOT_FOUND",
      `The todo document at ${displayUrl} is empty. Open the app and run a WebDAV sync once, then retry.`,
      { url: displayUrl },
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch (error) {
    throw new BridgeError("ENCRYPTED_OR_INVALID_REMOTE", ENCRYPTED_REMOTE_MESSAGE, {
      url: displayUrl,
      cause: error,
    });
  }

  if (!isRecord(parsed) || !Array.isArray(parsed.lists) || !Array.isArray(parsed.tasks)) {
    throw new BridgeError(
      "REMOTE_INVALID",
      `The document at ${displayUrl} is not a valid DoLaToDo data file (missing lists/tasks arrays).`,
      { url: displayUrl },
    );
  }

  if (
    typeof parsed.schemaVersion === "number" &&
    parsed.schemaVersion > CURRENT_SCHEMA_VERSION
  ) {
    throw new BridgeError(
      "REMOTE_INVALID",
      `The document at ${displayUrl} uses unsupported schemaVersion ${parsed.schemaVersion} (supported <= ${CURRENT_SCHEMA_VERSION}). Upgrade the bridge before syncing.`,
      { url: displayUrl },
    );
  }

  return { db: normalizeDb(parsed as Partial<DB>), etag: download.etag ?? null };
}
