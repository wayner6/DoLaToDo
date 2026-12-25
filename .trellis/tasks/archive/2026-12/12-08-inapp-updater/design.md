# Design — In-App Updater & Linux AppImage `.zsync`

## 1. Architecture Overview

```
packages/core/src/sync/updater.ts  (Pure TS — shared by Desktop & Mobile)
  ├── compareSemver(a, b)
  ├── parseGitHubRelease(raw) -> ReleaseInfo | null
  ├── selectReleaseAsset(assets, target) -> { recommended, checksums }
  ├── parseSha256Sums(content) -> Map<filename, hex>
  ├── extractReleaseNotes(body) -> string
  └── shouldAutoCheckUpdate(settings, now) -> boolean

apps/desktop/src-tauri/src/updater.rs  (Rust — reqwest + sha2 + opener)
  ├── get_runtime_platform() -> RuntimePlatform
  ├── check_latest_release() -> serde_json::Value (GitHub API latest release)
  └── download_update_asset(app, url, fileName, checksumsUrl?, installAction)
        ├── validate_github_url(url)
        ├── sanitize_filename(fileName)
        ├── stream download + Sha256::update + emit("update:download-progress")
        ├── fetch SHA256SUMS.txt & verify expected digest (delete file on mismatch)
        └── launch installer (.exe) OR reveal in OS file manager (portable/dmg/appimage/deb)

apps/desktop/src/components/settings/UpdateDialog.tsx
  ├── Renders Markdown release notes via existing MarkdownView
  ├── Shows download progress bar & SHA-256 verification status
  └── Actions: Download & Install / Skip Version / Open GitHub Release

apps/mobile/app/settings/index.tsx (+ startup hook in app/_layout.tsx)
  └── fetch(GITHUB_LATEST_RELEASE_API) -> parseGitHubRelease -> selectReleaseAsset -> modal/alert

.github/workflows/release.yml (Linux x64 build step)
  └── Repack *.AppDir with appimagetool -u "gh-releases-zsync|wayner6|DoLaToDo|latest|DoLaToDo_*_amd64.AppImage.zsync"
      -> upload DoLaToDo_${VER}_amd64.AppImage (--clobber) + .AppImage.zsync
```

## 2. Security & Reliability Guardrails

- **Host Allowlist**: `download_update_asset` only accepts `https://` URLs whose host is `github.com`, `api.github.com`, `objects.githubusercontent.com`, or `release-assets.githubusercontent.com`. Redirects are handled by `reqwest` within standard HTTPS (`rustls-tls`).
- **SHA-256 Integrity Check**: When the release includes `SHA256SUMS.txt`, Rust downloads it, looks up the matching filename, and compares lowercase hex digests. Any mismatch deletes the temp file and returns a clear localized error before launching or revealing anything.
- **Portable Mode Safety**: On Windows, `detect_install_kind()` checks whether `uninstall.exe` exists beside `current_exe()`. If absent (portable zip), we recommend `*_windows_x64_portable.zip`, verify SHA-256, and reveal the downloaded zip in Explorer instead of running an installer over the portable directory.
- **Rate Limit & Offline Resilience**: Startup checks silently swallow network/rate-limit errors (logged via `createLogger("updater")` at `warn` level) and still stamp `lastUpdateCheckAt` only on successful check or 1h backoff on transient failure (in-memory) so we don't spam GitHub API's 60 req/hr unauthenticated limit. Manual clicks always execute immediately and display clear error feedback.

## 3. Data Model Changes (`packages/core/src/domain/model.ts`)

Add optional fields to `Settings`:
- `autoCheckUpdates?: boolean` (default `true` in `DEFAULT_SETTINGS` / `normalizeDb`)
- `lastUpdateCheckAt?: number` (epoch ms, local-only)
- `skippedUpdateVersion?: string` (SemVer string without `v`, local-only)

None of these fields touch task/list/group sync (`mergeDB` keeps local `settings` untouched).

## 4. Linux AppImage `.zsync` Exact Pipeline

In `.github/workflows/release.yml` (`build` job, `if: matrix.platform == 'ubuntu-22.04'`):
1. Add `zsync` to `sudo apt-get install -y ...`.
2. After `tauri-apps/tauri-action@v0` finishes building & uploading initial bundles:
   - Locate `APPDIR=$(find apps/desktop/src-tauri/target/release/bundle/appimage -maxdepth 1 -type d -name "*.AppDir" | head -1)`.
   - Download `appimagetool-x86_64.AppImage` from `AppImage/appimagetool` releases (`continuous`).
   - Run:
     ```bash
     VER="${{ needs.create-release.outputs.version }}"
     OUT="DoLaToDo_${VER}_amd64.AppImage"
     UPD_INFO="gh-releases-zsync|${{ github.repository_owner }}|DoLaToDo|latest|DoLaToDo_*_amd64.AppImage.zsync"
     ARCH=x86_64 ./appimagetool-x86_64.AppImage --appimage-extract-and-run -u "${UPD_INFO}" "${APPDIR}" "${OUT}"
     ```
   - Verify `${OUT}` and `${OUT}.zsync` exist and embedded update info is readable (`readelf` / `strings` check).
   - Upload both `${OUT}` and `${OUT}.zsync` via `gh release upload "${TAG}" ... --clobber` (replacing the unsigned-for-zsync AppImage that `tauri-action` uploaded).
   - Remove any differently named space-variant AppImage if needed (GitHub already normalizes `DoLaToDo_...` → `DoLaToDo_...`, so `--clobber` cleanly replaces the exact asset!).
