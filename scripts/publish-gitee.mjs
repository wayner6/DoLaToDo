// 把一个 GitHub Release 的安装包传到 Gitee，供访问 GitHub 困难的用户下载。
// 用法：GITEE_TOKEN=… node scripts/publish-gitee.mjs <附件目录> <release.json>
// release.json 来自 gh release view --json tagName,name,body,isPrerelease
import { createHash } from "node:crypto";
import { createReadStream, openAsBlob, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const CHECKSUMS = "SHA256SUMS.txt";
/** 社区版单个附件上限 100 MB、每个仓库附件总量 1 GB */
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const KEEP_RELEASES = 5;
const ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 5 * 60_000;
/** GitHub 的机器在美国，v0.8.0 实测约 20 KB/s，50 MB 的安装包要 45 分钟左右 */
const UPLOAD_TIMEOUT_MS = 100 * 60_000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

async function sha256(chunks) {
  const hash = createHash("sha256");
  for await (const chunk of chunks) hash.update(chunk);
  return hash.digest("hex");
}

/** AppImage 体积大且国内用户少，只在 GitHub 提供。校验文件最后传：客户端以它判断是否传完 */
export function filesToUpload(dir) {
  const names = readdirSync(dir).filter((n) => !/\.(AppImage|zsync)$/i.test(n));
  if (!names.includes(CHECKSUMS)) throw new Error(`${CHECKSUMS} is missing`);
  const files = names
    .map((name) => ({ name, path: join(dir, name), size: statSync(join(dir, name)).size }))
    .filter((f) => {
      if (f.size <= MAX_FILE_BYTES) return true;
      console.warn(`::warning::${f.name} exceeds Gitee's 100 MB limit and was skipped`);
      return false;
    });
  const rank = (n) => (n === CHECKSUMS ? 2 : n.startsWith(CHECKSUMS) ? 1 : 0);
  return files.sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
}

export async function publish({ api, repo, token, dir, release, retryDelayMs = 5000 }) {
  const base = `${api}/repos/${repo}`;
  const call = async (method, path, form, timeoutMs = REQUEST_TIMEOUT_MS) => {
    const url = new URL(`${base}${path}`);
    if (form) form.set("access_token", token);
    else url.searchParams.set("access_token", token);
    const resp = await fetch(url, {
      method,
      body: form,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await resp.text();
    // 不输出 url：里面有令牌
    if (!resp.ok) {
      const err = new Error(`${method} ${path}: HTTP ${resp.status} ${text.slice(0, 300)}`);
      err.status = resp.status;
      throw err;
    }
    return text ? JSON.parse(text) : null;
  };
  const retry = async (run) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await run();
      } catch (err) {
        const permanent = err.status >= 400 && err.status < 500 && err.status !== 429;
        if (permanent || attempt === ATTEMPTS) throw err;
        console.warn(`Retrying: ${err.message}`);
        await new Promise((r) => setTimeout(r, attempt * retryDelayMs));
      }
    }
  };
  const attachments = (id) =>
    retry(() => call("GET", `/releases/${id}/attach_files?per_page=100`)).then((r) => r ?? []);
  const removeAttachment = (id, file) =>
    retry(() => call("DELETE", `/releases/${id}/attach_files/${file.id}`));

  const files = filesToUpload(dir);
  const listReleases = () =>
    retry(() => call("GET", "/releases?per_page=100&direction=desc")).then((r) => r ?? []);
  let target = (await listReleases()).find((r) => r.tag_name === release.tagName);
  if (!target) {
    const { default_branch: branch } = await retry(() => call("GET", ""));
    if (!branch) throw new Error("The Gitee repository is empty; add a README first");
    const form = new FormData();
    form.set("tag_name", release.tagName);
    form.set("name", release.name || release.tagName);
    form.set("body", release.body || release.tagName);
    form.set("prerelease", String(Boolean(release.isPrerelease)));
    form.set("target_commitish", branch);
    target = await call("POST", "/releases", form);
  }

  // 重跑时下载已有附件核对内容，相同的留下；核对不了的按有变化处理
  const isUnchanged = async (file, remote) => {
    if (remote.size !== file.size) return false;
    try {
      const remoteHash = await retry(async () => {
        const resp = await fetch(remote.browser_download_url, {
          signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
        });
        if (!resp.ok) {
          const err = new Error(`Download ${file.name}: HTTP ${resp.status}`);
          err.status = resp.status;
          throw err;
        }
        return sha256(resp.body);
      });
      return remoteHash === (await sha256(createReadStream(file.path)));
    } catch (err) {
      console.warn(`Could not verify ${file.name}, uploading it again: ${err.message}`);
      return false;
    }
  };
  const isChecksum = (f) => f.name.startsWith(CHECKSUMS);
  const existing = await attachments(target.id);
  const kept = new Map();
  await Promise.all(
    files.map(async (file) => {
      const remote = existing.find((a) => a.name === file.name);
      if (remote && (await isUnchanged(file, remote))) kept.set(file.name, remote.id);
    }),
  );
  // 只要有文件要换，校验文件就先撤下、最后重传，避免客户端拿到不匹配的组合
  if (files.some((f) => !kept.has(f.name))) {
    for (const file of files.filter(isChecksum)) kept.delete(file.name);
  }
  for (const name of kept.keys()) console.log(`Unchanged ${name}`);

  const keptIds = new Set(kept.values());
  const stale = existing.filter((a) => !keptIds.has(a.id));
  stale.sort((a, b) => Number(b.name === CHECKSUMS) - Number(a.name === CHECKSUMS));
  for (const file of stale) await removeAttachment(target.id, file);

  const upload = async (file) => {
    await retry(async () => {
      // 上一次尝试可能已经传到了，只是没收到回应
      const uploaded = (await attachments(target.id)).filter((a) => a.name === file.name);
      if (uploaded.some((a) => a.size === file.size)) return;
      for (const partial of uploaded) await removeAttachment(target.id, partial);
      const form = new FormData();
      form.set("file", await openAsBlob(file.path), file.name);
      await call("POST", `/releases/${target.id}/attach_files`, form, UPLOAD_TIMEOUT_MS);
    });
    console.log(`Uploaded ${file.name} (${(file.size / 1e6).toFixed(1)} MB)`);
  };
  // 线路慢，安装包同时传；全部传完才轮到校验文件
  const changed = files.filter((f) => !kept.has(f.name));
  const results = await Promise.allSettled(changed.filter((f) => !isChecksum(f)).map(upload));
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
  for (const file of changed.filter(isChecksum)) await upload(file);

  // 只清理旧版本的附件以腾出空间，发布记录保留
  const old = (await listReleases())
    .filter((r) => /^v\d/.test(r.tag_name) && r.id !== target.id)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(KEEP_RELEASES - 1);
  for (const r of old) {
    for (const file of await attachments(r.id)) await removeAttachment(r.id, file);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const config = JSON.parse(
    readFileSync(new URL("../packages/core/src/sync/giteeRepo.json", import.meta.url), "utf8"),
  );
  if (!config.owner) {
    console.log("Gitee is not configured; skipped");
  } else if (!process.env.GITEE_TOKEN) {
    console.error("giteeRepo.json is set but the GITEE_TOKEN secret is missing");
    process.exitCode = 1;
  } else {
    await publish({
      api: "https://gitee.com/api/v5",
      repo: `${config.owner}/${config.repo}`,
      token: process.env.GITEE_TOKEN,
      dir: process.argv[2],
      release: JSON.parse(readFileSync(process.argv[3], "utf8")),
    });
  }
}
