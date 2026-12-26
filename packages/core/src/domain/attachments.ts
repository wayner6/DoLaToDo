import type { DB } from "./model";

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 每日备份保留 21 天，宽限期要更长，恢复旧备份时附件才还在 */
export const ORPHAN_ATTACHMENT_GRACE_MS = 30 * 86400000;

function collectPaths(value: unknown, out: Set<string>): void {
  if (typeof value === "string") {
    if (value.startsWith("attachments/")) out.add(value);
  } else if (value && typeof value === "object") {
    for (const child of Object.values(value)) collectPaths(child, out);
  }
}

/** 仍被引用的附件：未彻底删除的任务（含回收站）、列表和视图主题图、头像 */
export function referencedAttachments(db: DB): Set<string> {
  const paths = new Set<string>();
  for (const task of db.tasks) {
    if (task.purged) continue;
    for (const a of task.attachments ?? []) if (!a.deletedAt) paths.add(a.relPath);
  }
  collectPaths(db.lists.filter((l) => !l.deletedAt), paths);
  collectPaths(db.shared, paths);
  collectPaths(db.settings.avatar, paths);
  return paths;
}

/** 根据上次记录的孤立时间，决定哪些文件可以删、哪些继续等 */
export function planAttachmentCleanup(
  files: string[],
  db: DB,
  storedOrphans: string | null,
  now: number,
): { expired: string[]; pending: Record<string, number> } {
  let since: Record<string, unknown> = {};
  try {
    since = (JSON.parse(storedOrphans || "{}") as Record<string, unknown> | null) ?? {};
  } catch {
    // 记录损坏时重新计时，宁可晚删
  }
  const referenced = referencedAttachments(db);
  const expired: string[] = [];
  const pending: Record<string, number> = {};
  for (const file of files) {
    if (referenced.has(file)) continue;
    const first = since[file];
    // 时钟被调回过去时也重新计时
    const firstSeen = typeof first === "number" && first <= now ? first : now;
    if (now - firstSeen > ORPHAN_ATTACHMENT_GRACE_MS) expired.push(file);
    else pending[file] = firstSeen;
  }
  return { expired, pending };
}
