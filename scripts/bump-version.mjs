import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const next = process.argv[2]?.replace(/^v/, "").trim();
if (!next || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(next)) {
  console.error("Usage: npm run bump <semver>  (e.g. npm run bump 0.2.0)");
  process.exit(1);
}

const root = resolve(import.meta.dirname, "..");

const planned = [];

function planPattern(relPath, pattern, replacement) {
  const full = resolve(root, relPath);
  const raw = readFileSync(full, "utf8");
  if (!pattern.test(raw)) {
    throw new Error(`No version field found in ${relPath}`);
  }
  const updated = raw.replace(pattern, replacement);
  planned.push({ relPath, full, raw, updated });
}

const jsonTargets = [
  "package.json",
  "packages/core/package.json",
  "apps/desktop/package.json",
  "apps/desktop/src-tauri/tauri.conf.json",
  "apps/mobile/package.json",
];

for (const rel of jsonTargets) {
  planPattern(rel, /"version":\s*"[^"]+"/, `"version": "${next}"`);
}

planPattern(
  "apps/desktop/src-tauri/Cargo.toml",
  /^version\s*=\s*"[^"]+"/m,
  `version = "${next}"`,
);
planPattern(
  "apps/mobile/app.config.ts",
  /version:\s*"[^"]+"/,
  `version: "${next}"`,
);

for (const item of planned) {
  if (item.updated === item.raw) {
    console.log(`Unchanged ${item.relPath} (already ${next})`);
    continue;
  }
  writeFileSync(item.full, item.updated, "utf8");
  console.log(`Updated ${item.relPath} -> ${next}`);
}

console.log(`\nNext steps:`);
console.log(`  1. Sync Cargo.lock: cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml`);
console.log(`  2. Update CHANGELOG.md for v${next}`);
console.log(`  3. Verify lockstep & changelog: npm run check:release -- --tag v${next}`);
console.log(
  `  4. git add ${[...jsonTargets, "apps/desktop/src-tauri/Cargo.toml", "apps/desktop/src-tauri/Cargo.lock", "apps/mobile/app.config.ts", "CHANGELOG.md"].join(" ")}`,
);
console.log(`  5. git commit -m "chore(release): v${next}"`);
console.log(`  6. git tag v${next} && git push origin master --tags`);
