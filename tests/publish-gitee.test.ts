import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { filesToUpload, publish } from "../scripts/publish-gitee.mjs";

interface FakeRelease {
  id: number;
  tag_name: string;
  created_at: string;
  prerelease?: string;
  files: { id: number; name: string; size: number; browser_download_url?: string; body?: Buffer }[];
}

const TOKEN = "secret-token";
let dir: string;
let server: Server;
let releases: FakeRelease[];
let uploads: string[];
let downloads: { path: string; status: number }[];
let downloadStatus: number;
let defaultBranch: string | null;
/** 对第几次上传怎样出错：lost = 已收下但回应 502 */
let failUpload: Record<number, "lost" | "reject">;
let nextId: number;

const options = () => ({
  api: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  repo: "me/app",
  token: TOKEN,
  dir,
  release: { tagName: "v0.8.0", name: "DoLaToDo v0.8.0", body: "notes", isPrerelease: false },
  retryDelayMs: 1,
});

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "gitee-"));
  for (const name of ["SHA256SUMS.txt", "SHA256SUMS.txt.minisig", "a.apk", "z-setup.exe", "x.AppImage"]) {
    writeFileSync(join(dir, name), name);
  }
  releases = [];
  uploads = [];
  downloads = [];
  downloadStatus = 200;
  defaultBranch = "master";
  failUpload = {};
  nextId = 1;
  server = createServer(async (req, res) => {
    const url = new URL(req.url!, "http://x");
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const form = req.method === "POST"
      ? await new Response(Buffer.concat(chunks), {
          headers: { "content-type": req.headers["content-type"]! },
        }).formData()
      : null;
    const reply = (status: number, body?: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(body === undefined ? "" : JSON.stringify(body));
    };
    if (url.pathname.startsWith("/download/")) {
      downloads.push({ path: req.url!, status: downloadStatus });
      const id = Number(url.pathname.split("/")[2]);
      const found = releases.flatMap((r) => r.files).find((f) => f.id === id);
      res.writeHead(downloadStatus);
      return res.end(downloadStatus === 200 ? found!.body : "");
    }
    if ((form?.get("access_token") ?? url.searchParams.get("access_token")) !== TOKEN) {
      return reply(401, { message: "401" });
    }
    const path = url.pathname.replace("/repos/me/app", "");
    if (path === "" || path === "/") return reply(200, { default_branch: defaultBranch });
    if (path === "/releases" && !form) return reply(200, releases);
    if (path === "/releases" && form) {
      const made: FakeRelease = {
        id: nextId++,
        tag_name: String(form.get("tag_name")),
        prerelease: String(form.get("prerelease")),
        created_at: "2026-12-25T00:00:00+08:00",
        files: [],
      };
      releases.push(made);
      return reply(201, made);
    }
    const [, id, fileId] = /^\/releases\/(\d+)\/attach_files(?:\/(\d+))?$/.exec(path)!;
    const release = releases.find((r) => r.id === Number(id))!;
    if (req.method === "GET") return reply(200, release.files);
    if (req.method === "DELETE") {
      release.files = release.files.filter((f) => f.id !== Number(fileId));
      return reply(204);
    }
    const file = form!.get("file") as File;
    uploads.push(file.name);
    const failure = failUpload[uploads.length];
    if (failure !== "reject") {
      const newId = nextId++;
      release.files.push({
        id: newId,
        name: file.name,
        size: file.size,
        browser_download_url: `http://${req.headers.host}/download/${newId}`,
        body: Buffer.from(await file.arrayBuffer()),
      });
    }
    return failure ? reply(502, { message: "bad gateway" }) : reply(201, {});
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  rmSync(dir, { recursive: true, force: true });
});

const names = (tag: string) => releases.find((r) => r.tag_name === tag)!.files.map((f) => f.name);

describe("publish to Gitee", () => {
  it("creates the release and uploads the checksums last", async () => {
    await publish(options());
    expect(uploads.slice(0, 2).sort()).toEqual(["a.apk", "z-setup.exe"]);
    expect(uploads.slice(2)).toEqual(["SHA256SUMS.txt.minisig", "SHA256SUMS.txt"]);
    expect(releases[0].prerelease).toBe("false");
  });

  it("replaces old attachments when run again", async () => {
    await publish(options());
    writeFileSync(join(dir, "a.apk"), "rebuilt package");
    await publish(options());
    expect(releases).toHaveLength(1);
    expect(names("v0.8.0")).toHaveLength(4);
    expect(releases[0].files.find((f) => f.name === "a.apk")!.size).toBe(15);
  });

  it("uploads only what changed when run again, checksums last", async () => {
    await publish(options());
    const idOf = (name: string) => releases[0].files.find((f) => f.name === name)!.id;
    const setupId = idOf("z-setup.exe");
    // 大小相同、内容不同，也要重传
    writeFileSync(join(dir, "a.apk"), "b.apk");
    writeFileSync(join(dir, "SHA256SUMS.txt"), "new checksums");
    uploads = [];
    await publish(options());
    expect(uploads).toEqual(["a.apk", "SHA256SUMS.txt.minisig", "SHA256SUMS.txt"]);
    expect(idOf("z-setup.exe")).toBe(setupId);
    expect(names("v0.8.0")).toHaveLength(4);
    expect(downloads.every((d) => !d.path.includes(TOKEN))).toBe(true);
  });

  it("touches nothing when every file is already there", async () => {
    await publish(options());
    const before = releases[0].files.map((f) => f.id);
    uploads = [];
    await publish(options());
    expect(uploads).toEqual([]);
    expect(releases[0].files.map((f) => f.id)).toEqual(before);
  });

  it("removes duplicates and files that are no longer in the release", async () => {
    await publish(options());
    const setup = releases[0].files.find((f) => f.name === "z-setup.exe")!;
    releases[0].files.push({ ...setup, id: 900 }, { id: 901, name: "gone.zip", size: 1 });
    uploads = [];
    await publish(options());
    expect(uploads).toEqual([]);
    expect(names("v0.8.0").sort()).toEqual(
      ["SHA256SUMS.txt", "SHA256SUMS.txt.minisig", "a.apk", "z-setup.exe"].sort(),
    );
  });

  it("uploads again when an existing file cannot be verified", async () => {
    await publish(options());
    downloadStatus = 503;
    uploads = [];
    await publish(options());
    expect(uploads).toHaveLength(4);
    expect(names("v0.8.0")).toHaveLength(4);
  });

  it("retries failed uploads without leaving duplicates", async () => {
    failUpload = { 1: "lost", 2: "reject" };
    await publish(options());
    expect(names("v0.8.0").sort()).toEqual(
      ["SHA256SUMS.txt", "SHA256SUMS.txt.minisig", "a.apk", "z-setup.exe"].sort(),
    );
    // 已收下的那个不重传，被拒的那个重传一次
    expect(uploads.filter((n) => !n.startsWith("SHA256SUMS"))).toHaveLength(3);
  });

  it("does not publish checksums when a package fails to upload", async () => {
    failUpload = Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [n, "reject" as const]));
    await expect(publish(options())).rejects.toThrow("502");
    expect(names("v0.8.0")).toEqual([]);
    expect(uploads.some((n) => n.startsWith("SHA256SUMS"))).toBe(false);
  });

  it("frees space from old versions but keeps their release entries", async () => {
    releases = [1, 2, 3, 4, 5].map((n) => ({
      id: 100 + n,
      tag_name: `v0.7.${n}`,
      created_at: `2026-0${n}-01T00:00:00+08:00`,
      files: [{ id: 200 + n, name: "a.apk", size: 1 }],
    }));
    await publish(options());
    expect(releases).toHaveLength(6);
    expect(releases.filter((r) => r.files.length === 0).map((r) => r.tag_name)).toEqual(["v0.7.1"]);
  });

  it("explains an empty repository and never prints the token", async () => {
    defaultBranch = null;
    await expect(publish(options())).rejects.toThrow("README");
    const err = await publish({ ...options(), token: "wrong-token" }).catch((e: Error) => e);
    expect(String(err)).toContain("401");
    expect(String(err)).not.toContain("wrong-token");
  });

  it("refuses to publish without checksums", () => {
    rmSync(join(dir, "SHA256SUMS.txt"));
    expect(() => filesToUpload(dir)).toThrow("SHA256SUMS.txt");
  });
});
