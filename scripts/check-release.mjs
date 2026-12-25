import { readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SEMVER_RE = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

export const LOCKSTEP_JSON_FILES = [
  "package.json",
  "packages/core/package.json",
  "apps/desktop/package.json",
  "apps/desktop/src-tauri/tauri.conf.json",
  "apps/mobile/package.json",
  "apps/agent-bridge/package.json",
];

export function normalizeTagVersion(raw) {
  return String(raw ?? "")
    .trim()
    .replace(/^v/, "");
}

export function isValidSemver(version) {
  return SEMVER_RE.test(version);
}

export function isPrereleaseVersion(raw) {
  const version = normalizeTagVersion(raw);
  return isValidSemver(version) && version.includes("-");
}

export function parseCargoTomlVersion(tomlText) {
  const pkgSection = tomlText.split(/^\s*\[(?!package\])/m)[0] ?? tomlText;
  const match = pkgSection.match(/^version\s*=\s*"([^"]+)"/m);
  return match ? match[1] : null;
}

export function parseCargoLockVersion(lockText, packageName = "dolatodo") {
  const escaped = packageName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(
    `\\[\\[package\\]\\]\\r?\\nname\\s*=\\s*"${escaped}"\\r?\\nversion\\s*=\\s*"([^"]+)"`,
  );
  const match = lockText.match(re);
  return match ? match[1] : null;
}

export function parseMobileAppConfigVersion(tsText) {
  const match = tsText.match(/version:\s*"([^"]+)"/);
  return match ? match[1] : null;
}

/**
 * Extract the Markdown body for `## [X.Y.Z] - YYYY-MM-DD` from CHANGELOG.md.
 * Returns `null` if the version heading is not found.
 */
export function extractChangelogSection(changelogText, rawVersion) {
  const version = normalizeTagVersion(rawVersion);
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const headingRe = new RegExp(
    `^##\\s+\\[${escaped}\\](?:\\s+-\\s+\\d{4}-\\d{2}-\\d{2})?\\s*$`,
    "m",
  );
  const match = headingRe.exec(changelogText);
  if (!match) return null;

  const afterHeading = changelogText.slice(match.index + match[0].length);
  const nextHeading = afterHeading.search(/^##\s+\[/m);
  const body = (
    nextHeading === -1 ? afterHeading : afterHeading.slice(0, nextHeading)
  ).trim();
  return body;
}

export function checkVersionConsistency(rootDir, expectedTag) {
  const versions = new Map();
  const errors = [];

  for (const rel of LOCKSTEP_JSON_FILES) {
    try {
      const parsed = JSON.parse(readFileSync(resolve(rootDir, rel), "utf8"));
      versions.set(rel, parsed.version ?? null);
    } catch (err) {
      errors.push(`Failed to read ${rel}: ${err.message}`);
    }
  }

  try {
    const cargoToml = readFileSync(
      resolve(rootDir, "apps/desktop/src-tauri/Cargo.toml"),
      "utf8",
    );
    versions.set(
      "apps/desktop/src-tauri/Cargo.toml",
      parseCargoTomlVersion(cargoToml),
    );
  } catch (err) {
    errors.push(`Failed to read Cargo.toml: ${err.message}`);
  }

  try {
    const mobileConfig = readFileSync(
      resolve(rootDir, "apps/mobile/app.config.ts"),
      "utf8",
    );
    versions.set(
      "apps/mobile/app.config.ts",
      parseMobileAppConfigVersion(mobileConfig),
    );
  } catch (err) {
    errors.push(`Failed to read apps/mobile/app.config.ts: ${err.message}`);
  }

  try {
    const cargoLock = readFileSync(
      resolve(rootDir, "apps/desktop/src-tauri/Cargo.lock"),
      "utf8",
    );
    versions.set(
      "apps/desktop/src-tauri/Cargo.lock",
      parseCargoLockVersion(cargoLock, "dolatodo"),
    );
  } catch (err) {
    errors.push(`Failed to read Cargo.lock: ${err.message}`);
  }

  const rootVersion = versions.get("package.json");
  if (!rootVersion || !isValidSemver(rootVersion)) {
    errors.push(`Root package.json version is invalid: "${rootVersion}"`);
  }

  for (const [file, ver] of versions.entries()) {
    if (!ver) {
      errors.push(`Missing version in ${file}`);
    } else if (rootVersion && ver !== rootVersion) {
      errors.push(
        `Version mismatch in ${file}: found "${ver}", expected "${rootVersion}"`,
      );
    }
  }

  const targetVersion = expectedTag
    ? normalizeTagVersion(expectedTag)
    : rootVersion;

  if (expectedTag) {
    if (!isValidSemver(targetVersion)) {
      errors.push(`Invalid release tag "${expectedTag}" (expected vMAJOR.MINOR.PATCH[-pre])`);
    } else if (rootVersion && targetVersion !== rootVersion) {
      errors.push(
        `Tag version "${targetVersion}" does not match workspace version "${rootVersion}". Run \`npm run bump ${targetVersion}\` first.`,
      );
    }
  }

  let changelogBody = null;
  try {
    const changelog = readFileSync(resolve(rootDir, "CHANGELOG.md"), "utf8");
    if (targetVersion) {
      changelogBody = extractChangelogSection(changelog, targetVersion);
      if (changelogBody === null) {
        errors.push(
          `CHANGELOG.md is missing a "## [${targetVersion}] - YYYY-MM-DD" section`,
        );
      } else if (changelogBody.length === 0) {
        errors.push(`CHANGELOG.md section for [${targetVersion}] is empty`);
      }
    }
  } catch (err) {
    errors.push(`Failed to read CHANGELOG.md: ${err.message}`);
  }

  return {
    ok: errors.length === 0,
    version: rootVersion,
    prerelease: targetVersion ? isPrereleaseVersion(targetVersion) : false,
    versions: Object.fromEntries(versions),
    changelogBody,
    errors,
  };
}

function main() {
  const args = process.argv.slice(2);
  const rootDir = resolve(import.meta.dirname, "..");

  const getFlagValue = (name) => {
    const prefix = `${name}=`;
    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i];
      if (arg === name) {
        const val = args[i + 1];
        if (!val || val.startsWith("--")) {
          console.error(`Missing value for flag ${name}`);
          process.exit(1);
        }
        return val;
      }
      if (arg.startsWith(prefix)) {
        const val = arg.slice(prefix.length);
        if (!val) {
          console.error(`Missing value for flag ${name}`);
          process.exit(1);
        }
        return val;
      }
    }
    return undefined;
  };

  const extractTarget = getFlagValue("--extract-notes");
  if (extractTarget) {
    const changelog = readFileSync(resolve(rootDir, "CHANGELOG.md"), "utf8");
    const section = extractChangelogSection(changelog, extractTarget);
    if (!section) {
      console.error(
        `CHANGELOG.md has no non-empty section for version ${normalizeTagVersion(extractTarget)}`,
      );
      process.exit(1);
    }
    process.stdout.write(`${section}\n`);
    return;
  }

  const preTarget = getFlagValue("--is-prerelease");
  if (preTarget) {
    process.stdout.write(`${isPrereleaseVersion(preTarget)}\n`);
    return;
  }

  const tag = getFlagValue("--tag");
  const result = checkVersionConsistency(rootDir, tag);
  if (!result.ok) {
    console.error("Release consistency check failed:");
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `Release consistency OK: v${result.version} (${Object.keys(result.versions).length} files incl. Cargo.lock + CHANGELOG.md verified, prerelease=${result.prerelease})`,
  );
}

function isSameFile(entryArg) {
  try {
    const selfPath = realpathSync(fileURLToPath(import.meta.url));
    const entryPath = realpathSync(resolve(entryArg));
    return process.platform === "win32"
      ? selfPath.toLowerCase() === entryPath.toLowerCase()
      : selfPath === entryPath;
  } catch {
    return import.meta.url === pathToFileURL(resolve(entryArg)).href;
  }
}

const isEntrypoint = Boolean(process.argv[1] && isSameFile(process.argv[1]));

if (isEntrypoint) {
  main();
}
