# Issue #4: In-App Update Check, One-Click Installer Download, and Linux AppImage `.zsync`

## Goal

Replace the bare "open GitHub Releases in browser" button on Desktop and Mobile with a complete in-app update experience, and add AppImage update information + `.zsync` delta update artifacts to the Linux release pipeline (addressing AppImageHub PR #12797 feedback).

## Requirements

1. **Shared Update Core (`packages/core/src/sync/updater.ts`)**:
   - SemVer 2.0.0 comparator (`compareSemver`) supporting `v` prefixes and prerelease tags (`0.3.0-beta.1 < 0.3.0`).
   - GitHub Latest Release parser (`parseGitHubRelease`) extracting version, tag, release URL, published timestamp, release notes body, and asset list (`name`, `downloadUrl`, `size`).
   - Platform-aware asset selector (`selectReleaseAsset`) supporting:
     - Windows NSIS Installer (`*_x64-setup.exe`) vs Windows Portable (`*_windows_x64_portable.zip`)
     - macOS Apple Silicon (`*_aarch64.dmg`) vs Intel (`*_x64.dmg`)
     - Linux AppImage (`*.AppImage`) vs Debian (`*.deb`)
     - Android (`*_android.apk`) and iOS (`*_ios_unsigned.ipa`)
   - SHA256SUMS parser (`parseSha256Sums`) extracting per-filename expected SHA-256 digests.
   - Auto-check throttle & skip-version policy (`shouldAutoCheckUpdate`): respects `autoCheckUpdates` (default `true`), 24-hour interval (`lastUpdateCheckAt`), and `skippedUpdateVersion`.
   - Release notes summary extractor (`extractReleaseNotes`) for clean in-app Markdown display.

2. **Local Settings Persistence (`packages/core/src/domain/model.ts`)**:
   - Add local-only settings fields (normalized in `normalizeDb`, excluded from remote sync):
     - `autoCheckUpdates?: boolean` (default `true`)
     - `lastUpdateCheckAt?: number`
     - `skippedUpdateVersion?: string`

3. **Desktop In-App Update Flow (`apps/desktop`)**:
   - Rust backend (`apps/desktop/src-tauri/src/updater.rs`):
     - `get_runtime_platform`: detects OS (`windows` / `macos` / `linux`), arch (`x64` / `arm64`), and install kind (`installer` / `portable` / `dmg` / `appimage` / `deb`).
     - `check_latest_release`: fetches GitHub Latest Release API via `reqwest` with timeout, proper `User-Agent`, offline/rate-limit error handling.
     - `download_update_asset`: streams recommended asset into temp updates directory with `update:download-progress` events, validates URL host (`github.com` / `release-assets.githubusercontent.com` / `objects.githubusercontent.com`), verifies SHA-256 against release `SHA256SUMS.txt` (aborting & deleting on mismatch), and either launches the Windows NSIS installer or reveals the downloaded package in the OS file manager (for portable zip / macOS dmg / Linux AppImage & deb).
   - UI (`SettingsPage.tsx`, `UpdateDialog.tsx`, `App.tsx`):
     - Settings → About: live "检查更新" button showing checking spinner / "已是最新版本 vX.Y.Z" / "发现新版本 vX.Y.Z" / network error, plus "启动时自动检查更新" toggle.
     - Startup silent check (throttled to once every 24 hours when `autoCheckUpdates` is enabled and online; skips if `skippedUpdateVersion === latest.version`; shows unobtrusive notification banner or opens modal on user click).
     - Update Modal: shows current → latest version, Markdown release notes (reusing `MarkdownView`), asset size & SHA-256 verification status, progress bar during download, "下载并安装 / 下载安装包", "跳过此版本", and "在浏览器打开 Release" fallback.

4. **Mobile In-App Update Check (`apps/mobile`)**:
   - Settings → About: in-app "检查更新" button querying GitHub Latest Release API via `fetch` (reusing `@dolatodo/core` SemVer + asset selection + release notes parser) + "自动检查更新" toggle.
   - Displays in-app update dialog/alert with latest version, release notes summary, "跳过此版本", and one-tap direct APK download (Android) / Releases page open (iOS).
   - Startup silent check (24h throttle, offline-safe, non-blocking).

5. **Linux AppImage Embedded Update Info & `.zsync` (`.github/workflows/release.yml`)**:
   - Install `zsync` on `ubuntu-22.04` build runner.
   - After `tauri-action` builds the AppImage, repack the generated `*.AppDir` using `appimagetool-x86_64.AppImage --appimage-extract-and-run -u "gh-releases-zsync|wayner6|DoLaToDo|latest|DoLaToDo_*_amd64.AppImage.zsync"` into `DoLaToDo_${VER}_amd64.AppImage` (no spaces so `.zsync` internal `Filename:` matches GitHub's uploaded asset name 100%).
   - Upload the repacked `.AppImage` (overwriting with `--clobber`) and `.AppImage.zsync` to the GitHub Release; `checksums` job automatically includes both in `SHA256SUMS.txt`.

## Non-Goals

- No `tauri-plugin-updater` / Ed25519 signing key management (zero-secret universal flow approved by user).
- No background silent auto-restart without user confirmation.

## Acceptance Criteria

- [ ] `packages/core/tests/updater.test.ts` covers SemVer comparison (including prereleases), GitHub release parsing, platform asset selection (all 7 platform/install combos), SHA256SUMS parsing, and 24h auto-check / skip-version rules.
- [ ] Rust unit tests in `updater.rs` cover allowed download host validation, safe filename sanitization, and SHA-256 verification helper.
- [ ] Desktop Settings About checks GitHub Latest Release in-app, shows up-to-date / update-available / error states, supports silent 24h startup check, and downloads + SHA-256 verifies + launches/reveals update asset.
- [ ] Mobile Settings About checks GitHub Latest Release in-app with Android APK / iOS release download and 24h silent check.
- [ ] `.github/workflows/release.yml` embeds `gh-releases-zsync` update info in the Linux AppImage and uploads `.AppImage.zsync`.
- [ ] Full `npm run verify -- --coverage` passes with zero regressions.
