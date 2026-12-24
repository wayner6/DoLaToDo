import type {
  SyncTransport,
  WebdavDownloadResult,
  WebdavTestResult,
  WebdavUploadResult,
} from "@macrohard-todo/core";
import { BridgeError, ENCRYPTED_REMOTE_MESSAGE, redactUrl, toBridgeError } from "./errors";

/** Minimal shape of the global `fetch`, injectable for tests. */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface WebdavTransportOptions {
  /** Defaults to the global `fetch`. Tests inject a fake. */
  fetchImpl?: FetchLike;
  /** Per-request timeout in milliseconds. */
  timeoutMs?: number;
}

function basicAuthHeader(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`, "utf8").toString("base64")}`;
}

function authError(url: string): BridgeError {
  const displayUrl = redactUrl(url);
  return new BridgeError(
    "AUTH_FAILED",
    `WebDAV authentication failed for ${displayUrl}. Check TODO_WEBDAV_USER and TODO_WEBDAV_PASSWORD.`,
    { url: displayUrl },
  );
}

function httpError(method: string, url: string, status: number, statusText: string): BridgeError {
  const displayUrl = redactUrl(url);
  const suffix = statusText ? ` ${statusText}` : "";
  return new BridgeError(
    "NETWORK_ERROR",
    `WebDAV ${method} ${displayUrl} failed with HTTP ${status}${suffix}.`,
    { url: displayUrl },
  );
}

/**
 * Node implementation of the core `SyncTransport` contract backed by `fetch`.
 *
 * Only the methods used by `doSyncWith` are functional. Encryption and binary
 * transfer are intentionally unsupported: the agent bridge works against plain
 * JSON documents only.
 */
export class WebdavTransport implements SyncTransport {
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(options: WebdavTransportOptions = {}) {
    this.fetchImpl =
      options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  private async request(
    method: string,
    url: string,
    username: string,
    password: string,
    init: { body?: string; headers?: Record<string, string> } = {},
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, {
        method,
        headers: {
          Authorization: basicAuthHeader(username, password),
          ...(init.headers ?? {}),
        },
        body: init.body,
        signal: controller.signal,
        redirect: "follow",
      });
    } catch (error) {
      const displayUrl = redactUrl(url);
      throw toBridgeError(
        error,
        "NETWORK_ERROR",
        `WebDAV ${method} ${displayUrl} failed`,
        displayUrl,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async webdavDownload(
    url: string,
    username: string,
    password: string,
  ): Promise<WebdavDownloadResult | null> {
    const response = await this.request("GET", url, username, password);
    if (response.status === 404) return null;
    if (response.status === 401 || response.status === 403) throw authError(url);
    if (!response.ok) {
      throw httpError("GET", url, response.status, response.statusText);
    }
    const body = await response.text();
    return { body, etag: response.headers.get("etag") };
  }

  async webdavUpload(
    url: string,
    username: string,
    password: string,
    body: string,
    ifMatch?: string | null,
    ifNoneMatch?: boolean,
  ): Promise<WebdavUploadResult> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (ifNoneMatch) {
      headers["If-None-Match"] = "*";
    } else if (ifMatch) {
      const trimmed = ifMatch.trim();
      if (trimmed && trimmed !== '""' && !/^W\//i.test(trimmed)) {
        headers["If-Match"] = trimmed;
      }
    }

    const response = await this.request("PUT", url, username, password, {
      body,
      headers,
    });
    if (response.status === 401 || response.status === 403) throw authError(url);
    if (response.status === 412) {
      return { status: 412, precondition: true, etag: response.headers.get("etag") };
    }
    if (
      ifNoneMatch &&
      (response.status === 400 || response.status === 405 || response.status === 501)
    ) {
      return {
        status: response.status,
        precondition: false,
        unsupportedPrecondition: true,
        etag: response.headers.get("etag"),
      };
    }
    if (!response.ok) {
      throw httpError("PUT", url, response.status, response.statusText);
    }
    return {
      status: response.status,
      precondition: false,
      etag: response.headers.get("etag"),
    };
  }

  async webdavMkcol(
    url: string,
    username: string,
    password: string,
  ): Promise<{ status: number }> {
    const response = await this.request("MKCOL", url, username, password);
    if (response.status === 401 || response.status === 403) throw authError(url);
    // 405 = already exists / method not allowed on files, 409 = parent missing.
    // `doSyncWith` tolerates MKCOL failures, so any other status is non-fatal.
    return { status: response.status };
  }

  async webdavTest(
    url: string,
    username: string,
    password: string,
  ): Promise<WebdavTestResult> {
    const response = await this.request("GET", url, username, password);
    if (response.status === 401 || response.status === 403) throw authError(url);
    return {
      status: response.status,
      server: response.headers.get("server") ?? undefined,
    };
  }

  async cryptoEncrypt(): Promise<string> {
    throw new BridgeError("ENCRYPTED_OR_INVALID_REMOTE", ENCRYPTED_REMOTE_MESSAGE);
  }

  async cryptoDecrypt(): Promise<string> {
    throw new BridgeError("ENCRYPTED_OR_INVALID_REMOTE", ENCRYPTED_REMOTE_MESSAGE);
  }

  async webdavUploadBinary(): Promise<{ status: number }> {
    throw new BridgeError(
      "INTERNAL",
      "Binary WebDAV uploads are not supported by the AI agent bridge.",
    );
  }

  async webdavDownloadBinary(): Promise<string | null> {
    throw new BridgeError(
      "INTERNAL",
      "Binary WebDAV downloads are not supported by the AI agent bridge.",
    );
  }
}

export function createWebdavTransport(options: WebdavTransportOptions = {}): WebdavTransport {
  return new WebdavTransport(options);
}
