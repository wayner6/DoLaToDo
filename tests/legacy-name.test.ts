import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "..");
// 拆开写，避免本文件自己被查出来
const LEGACY = new RegExp(["macro", "hard"].join("[-_. ]?"), "i");
// README 保留对上游开源项目的来源说明，必须带上游仓库链接
const UPSTREAM_CREDIT = new RegExp(`github\\.com/lei-ctyh/${["Macro", "Hard"].join("")}Todo`);
const CREDIT_FILES = new Set(["README.md", "README.zh-CN.md"]);
// 改名前的上一个仓库名，只允许出现在更新日志的历史记录里
const PREVIOUS = new RegExp(["wayner6/A", "TodoList"].join(""), "i");

describe("legacy product names", () => {
  it("does not reintroduce old names in file names or contents", () => {
    const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" })
      .split("\0")
      .filter(Boolean);
    expect(files.length).toBeGreaterThan(100);

    const hits: string[] = [];
    for (const file of files) {
      const path = join(ROOT, file);
      if (!existsSync(path)) continue;
      if (LEGACY.test(file)) hits.push(file);
      // latin1 逐字节读取，二进制文件也能查到
      const lines = readFileSync(path, "latin1").split("\n");
      lines.forEach((line, i) => {
        const credited = CREDIT_FILES.has(file) && UPSTREAM_CREDIT.test(line);
        if (LEGACY.test(line) && !credited) hits.push(`${file}:${i + 1}`);
        if (PREVIOUS.test(line) && file !== "CHANGELOG.md") hits.push(`${file}:${i + 1}`);
      });
    }
    expect(hits).toEqual([]);
  });
});
