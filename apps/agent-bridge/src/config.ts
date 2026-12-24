import { isInsecureWebdavUrl, type SyncConfig } from "@macrohard-todo/core";
import { BridgeError, CONFIG_MISSING_MESSAGE } from "./errors";
import { createBridgeLogger } from "./logger";
import { isValidTimeZone } from "./reminder";

/** Default agent identity written to `updatedBy` when `TODO_AGENT_ID` is unset. */
export const DEFAULT_AGENT_ID = "agent:unknown";

export interface BridgeConfig {
  /** Folder URL or full `data.json` URL as supplied by the user. */
  webdavUrl: string;
  webdavUser: string;
  webdavPassword: string;
  /** Identity stamped on every entity the agent touches. */
  agentId: string;
  /** Optional default IANA timezone for wall-clock reminders (`TODO_TIMEZONE`). */
  timeZone?: string;
  /** Fixed for this scope: the bridge only supports plain JSON documents. */
  encrypt: false;
}

type Env = Record<string, string | undefined>;

function read(env: Env, key: string): string {
  const value = env[key];
  return typeof value === "string" ? value.trim() : "";
}

/** Secrets are kept verbatim; trimming could corrupt a valid app password. */
function readSecret(env: Env, key: string): string {
  const value = env[key];
  return typeof value === "string" ? value : "";
}

function missingConfig(detail?: string): BridgeError {
  const message = detail
    ? `${CONFIG_MISSING_MESSAGE} (${detail})`
    : CONFIG_MISSING_MESSAGE;
  return new BridgeError("CONFIG_MISSING", message);
}

/**
 * Read and validate bridge configuration from the environment.
 *
 * Validation happens before any network call so a misconfigured agent fails
 * fast with an actionable message.
 */
export function loadConfig(env: Env = process.env): BridgeConfig {
  const webdavUrl = read(env, "TODO_WEBDAV_URL");
  const webdavUser = read(env, "TODO_WEBDAV_USER");
  const webdavPassword = readSecret(env, "TODO_WEBDAV_PASSWORD");

  if (!webdavUrl || !webdavUser || !webdavPassword.trim()) {
    throw missingConfig();
  }

  let parsed: URL;
  try {
    parsed = new URL(webdavUrl);
  } catch {
    throw missingConfig("TODO_WEBDAV_URL is not a valid URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw missingConfig("TODO_WEBDAV_URL must use http or https");
  }

  if (isInsecureWebdavUrl(webdavUrl)) {
    createBridgeLogger("config").warn(
      "TODO_WEBDAV_URL uses plain http outside the local network: the password and tasks are sent unencrypted. Use https.",
    );
  }

  const timeZone = read(env, "TODO_TIMEZONE") || undefined;
  if (timeZone !== undefined && !isValidTimeZone(timeZone)) {
    throw new BridgeError(
      "INVALID_INPUT",
      `TODO_TIMEZONE is not a valid IANA time zone: "${timeZone}".`,
    );
  }

  return {
    webdavUrl,
    webdavUser,
    webdavPassword,
    agentId: read(env, "TODO_AGENT_ID") || DEFAULT_AGENT_ID,
    timeZone,
    encrypt: false,
  };
}

/**
 * Project the bridge config onto the core sync configuration.
 *
 * `encrypt` is always false: encrypted remote documents are rejected upstream
 * with `ENCRYPTED_OR_INVALID_REMOTE`.
 */
export function toSyncConfig(config: BridgeConfig): SyncConfig {
  return {
    url: config.webdavUrl,
    user: config.webdavUser,
    password: config.webdavPassword,
    encrypt: false,
  };
}
