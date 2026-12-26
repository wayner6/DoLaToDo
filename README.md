<div align="center">
  <img src="packages/assets/logo.png" alt="DoLaToDo" width="84" height="84" />
  <h1>DoLaToDo</h1>
  <p>
    <strong>A local-first, cross-platform frosted-glass todo app.</strong><br />
    macOS-style frosted glass UI · Minimalist 3-view workflow · 5-star priority · Instant WebDAV sync · Floating widget · AI Agent Bridge
  </p>

  <p>
    <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a> · <a href="https://github.com/wayner6/DoLaToDo/releases">Releases</a> · <a href="CHANGELOG.md">Changelog</a>
  </p>

  <p>
    <a href="https://github.com/wayner6/DoLaToDo/releases"><img src="https://img.shields.io/github/v/release/wayner6/DoLaToDo?include_prereleases&style=flat-square&color=2564cf" alt="Release" /></a>
    <a href="https://github.com/wayner6/DoLaToDo/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/wayner6/DoLaToDo/ci.yml?branch=master&style=flat-square&label=CI" alt="CI" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/Expo-SDK_58-000020?style=flat-square" alt="Expo SDK 58" />
    <img src="https://img.shields.io/badge/AI_Bridge-CLI_%26_MCP-7c3aed?style=flat-square" alt="AI Bridge CLI & MCP" />
  </p>
</div>

> DoLaToDo is an independent open-source project forked from and evolving upon [MacroHard Todo](https://github.com/lei-ctyh/MacroHardTodo) (MIT License), not affiliated with Microsoft. UI icons come from [Lucide](https://lucide.dev/) (ISC license).

---

## Screenshots

### Desktop Main View (Light Frosted Glass)

Minimalist 3-entry sidebar (**Todos · Calendar · Priority**) with bottom archive views (**Completed · Trash**), 5-star priority ratings, floating Quick Add toolbar, and batch multi-select actions.

![DoLaToDo Desktop Light Mode](docs/screenshots/desktop-todos-light.png)

### Desktop Dark Mode

Refined dark frosted-glass surfaces with soft depth, 5 canvas ambient tints, 3 glass translucency levels, and 6 accent colors.

![DoLaToDo Desktop Dark Mode](docs/screenshots/desktop-todos-dark.png)

### macOS-Style Settings Center

Cohesive macOS-style segmented controls, frosted glass dropdown menus, and pill switches covering appearance, floating widget modes, notifications, local backup center, and WebDAV sync.

![DoLaToDo Settings Center](docs/screenshots/desktop-settings-light.png)

---

## Why DoLaToDo

Built as a TypeScript monorepo with **Tauri v2 + React + Rust** (Desktop), **Expo / React Native** (Mobile), and a **Node CLI + MCP server** (AI Agents), **DoLaToDo** focuses on speed, clarity, and full ownership of your data:

- **Local-First Forever**: All todos, attachments, custom backgrounds, and daily snapshots stay directly on your device — instant offline startup, zero account lock-in, with one-click local JSON/CSV backup & restore.
- **Zero-Overlap Minimalist Workflow**: Stripped down to three clear core views (**Todos**, **Calendar**, **Priority**) plus **Completed** and **Trash** archives — identical across desktop and mobile.
- **Desktop + Mobile + AI Agents**: One shared pure-TypeScript domain core across Windows, macOS, Linux, Android, iOS, and external AI assistants (Claude Code, Cursor, etc.).
- **Instant WebDAV Sync**: Sync automatically on every edit via any WebDAV server (Jianguoyun, Nextcloud, Synology NAS, etc.) with optional MHT1 end-to-end encryption of tasks and attachments and per-entity LWW merge.

---

## Download & Install

Grab the latest Desktop & Mobile builds from [**GitHub Releases**](https://github.com/wayner6/DoLaToDo/releases):

| Platform | Recommended Installer | Alternative / Notes |
| --- | --- | --- |
| **Windows (x64)** | `*_x64-setup.exe` (NSIS installer, no admin required) | `*_windows_x64_portable.zip` (portable archive) |
| **macOS (Apple Silicon)** | `*_aarch64.dmg` | — |
| **macOS (Intel)** | `*_x64.dmg` | — |
| **Linux (x64)** | `*.AppImage` (universal, with `.zsync` delta updates) | `*.deb` (Debian / Ubuntu) |
| **Android** | `*_android.apk` (standalone APK) | Direct install (enable *Install unknown apps*) |
| **iOS** | `*_ios_unsigned.ipa` (unsigned IPA) | Sideload with free Apple ID via Sideloadly / AltStore (7-day re-sign) |

> **OS Gatekeeper / SmartScreen / Signing Notice**: As an independent open-source project without paid code-signing certificates:
> - **Windows**: If SmartScreen shows *"Windows protected your PC"*, click **More info → Run anyway**. Subsequent updates install silently in-app and restart automatically.
> - **macOS**: If macOS blocks the unverified developer, open **System Settings → Privacy & Security** and click **Open Anyway**.
> - **iOS Sideloading**: See [**docs/ios-sideload.md**](docs/ios-sideload.md) for step-by-step Sideloadly / AltStore installation with a free Apple ID, 7-day renewal, and background sync tips.
> - Every release asset is built transparently by GitHub Actions from public source and includes `SHA256SUMS.txt` for verification.

---

## Key Features

### Minimalist Views, 5-Star Priority & Productivity
- **3 Core Views + 2 Archive Views**:
  - **☀️ Todos**: Unified default home and single entry point to add todos; includes the default "Uncategorized" list, unlimited custom lists, collapsible list groups (drag-and-drop reordering on both desktop and mobile), and automatic leading-emoji icons.
  - **🗓️ Calendar**: Month, Week timeline, and Agenda views with Chinese lunar dates, holiday/makeup badges, and desktop drag-to-reschedule.
  - **⭐ Priority**: Rate any todo from **0 to 5 stars** (synced across desktop and mobile) and focus on high-priority items sorted 5★ → 1★.
  - **☑️ Completed & 🗑️ Trash**: Dedicated archive for completed todos; deleted items stay in Trash for 30 days with one-click restore or permanent purge.
- **Batch Multi-Select (Desktop)**: Toggle batch mode from the header to select multiple todos and bulk-complete, change star priority, move to another list, or delete via a floating frosted bar.
- **Rich Attributes & Markdown Notes**: Subtasks/steps (progress indicator, drag reordering, promote to todo), due dates & specific times, multiple custom reminders, recurrence rules (daily / weekdays / **Chinese statutory workdays** / weekly / monthly / yearly / custom interval), searchable tags, local attachments, and safe Markdown notes.

### macOS Frosted Glass UI & Floating Widget
- **Frosted Glass Theme System**: Light / Dark / System themes with 5 ambient canvas tints, 3 translucency levels, 6 accent colors, adjustable font size & list density, plus 14 original vector wallpapers and custom background images.
- **Floating Widget (Desktop & Android)**: Independent desktop floating window with 3 placement modes (*Normal Window*, *Always on Top*, *Pin to Desktop*), opacity slider (auto contrast inversion at 0% opacity), mini-calendar, and system tray toggle; plus Android home-screen widgets.
- **Bilingual (English & 简体中文)**: Auto-detects OS locale with instant in-app switching across desktop (including system tray) and mobile.

### Data Sovereignty, Instant Sync & Auto-Updates
- **Local Backup Center**: Automatic daily snapshots kept for 21 days on desktop, one-click restore in **Settings → Sync & Data**, plus manual JSON and CSV export/import.
- **Instant WebDAV Sync**: Presets for Jianguoyun, Nextcloud, and custom WebDAV servers; automatically syncs shortly after every edit with per-entity LWW merge, tombstone deletes, `If-Match` conflict retry, optional **MHT1 end-to-end encryption** of tasks and attachments, and mobile background sync.
- **Built-in Accelerated Auto-Updater**: In-app update checks and SHA-256 verified downloads with built-in CDN acceleration and seamless silent self-update on Windows.
- **Microsoft To Do Migration**: Built-in Microsoft Graph device-code wizard with selective list preview and `sourceId` deduplication.
- **AI Agent Bridge (CLI & MCP)**: Connect Claude Code, Cursor, or cloud agents over WebDAV via MCP or the `todo` CLI. Guides: [**AI Quickstart**](docs/ai-setup.md) · [**MCP Reference**](docs/mcp-setup.md).

---

## Keyboard Shortcuts (Desktop)

| Shortcut | Scope | Action |
| --- | --- | --- |
| `Ctrl + Alt + T` | Global (even when minimized to tray) | Show window and focus Quick Add |
| `Ctrl + Alt + W` | Global | Show or hide the desktop widget |
| `Ctrl + N` | Main window | Focus Quick Add |
| `Ctrl + F` | Main window | Search all lists and completed todos |
| `↑` / `↓` | Task list | Move between tasks |
| `Enter` | Focused task | Open or close details |
| `Space` | Focused todo | Toggle completed |
| `Ctrl + D` | Focused or selected todo | Toggle completed |
| `Ctrl + Z` | Main window | Undo the last complete, delete, move or reschedule |
| `Ctrl + B` | Main window | Collapse or expand the sidebar |
| `Ctrl + ,` | Main window | Open settings |
| `Delete` | Selected todo / context menu | Move to Trash (respects confirmation setting) |
| `Enter` | Inline editors | Submit creation or rename |
| `Esc` | Modals / detail / editors | Close dialog, close detail pane, or cancel edit |

---

## Data Storage Locations (Desktop)

All data is stored locally (upgrading or reinstalling preserves your data; internal storage paths remain backward-compatible):

| Platform | Default Data Directory |
| --- | --- |
| **Windows** | `%APPDATA%\com.dolatodo.app\` |
| **macOS** | `~/Library/Application Support/com.dolatodo.app/` |
| **Linux** | `~/.local/share/com.dolatodo.app/` |

Directory layout:
- `todo-data.json`: primary database file
- `backups/todo-YYYY-MM-DD.json`: last 21 days of automatic daily snapshots
- `attachments/`: local attachments, custom avatars, and uploaded wallpapers
- `logs/app.log`: redacted rotating diagnostic logs (plus `startup.log` on fatal startup errors)

---

## WebDAV Sync Setup (Example: Jianguoyun)

1. Create a folder in your WebDAV drive (e.g., `MyTasks`).
2. Generate an **App Password** in your provider's security settings.
3. Open **Settings → Sync & Data → WebDAV Multi-Device Sync**, pick a preset, and enter:
   - **URL**: `https://dav.jianguoyun.com/dav/MyTasks`
   - **Username**: your login email
   - **Password**: your app password
4. Click **Test Connection**, then **Save & Sync** (creates `DoLaToDo/data.json` automatically; subsequent edits sync automatically).

---

## Migrating from Microsoft To Do

DoLaToDo desktop includes a built-in **4-step Migration Wizard** (**Settings → Sync & Data → Migrate from Microsoft To Do**) that imports your existing Microsoft To Do lists and todos directly onto your device.

### Setup Steps (One-Time Microsoft Entra Client ID)

1. Open [Azure Portal](https://portal.azure.com) → **Microsoft Entra ID → App registrations → New registration**.
2. Choose any name, select **Personal Microsoft accounts only** (or **Accounts in any organizational directory and personal Microsoft accounts**), leave Redirect URI empty, and click **Register**.
3. Copy the **Application (client) ID**.
4. Open **Authentication** → enable **Allow public client flows** → **Save**.
5. Open **API permissions** → **Add a permission → Microsoft Graph → Delegated permissions** → add `Tasks.Read`.
6. In DoLaToDo desktop, open **Settings → Sync & Data → Migrate from Microsoft To Do**, paste the Client ID, sign in via the browser device-code flow, select your lists, and click **Import**.

---

## AI Agent Quickstart (MCP & CLI)

Connect Claude Code, Cursor, or cloud agents to your todos over WebDAV with zero local repo checkout (enable **WebDAV Multi-Device Sync** in the app first, or copy a pre-filled redacted config from **Settings → Sync & Data → AI Agent Integration**; the desktop app ships the scripts it needs):

```json
{
  "mcpServers": {
    "dolatodo": {
      "command": "npx",
      "args": ["-y", "https://github.com/wayner6/DoLaToDo/releases/latest/download/dolatodo-mcp.tgz"],
      "env": {
        "TODO_WEBDAV_URL": "https://dav.jianguoyun.com/dav/Todo",
        "TODO_WEBDAV_USER": "you@example.com",
        "TODO_WEBDAV_PASSWORD": "<YOUR_WEBDAV_APP_PASSWORD>",
        "TODO_AGENT_ID": "agent:claude-code"
      }
    }
  }
}
```

<details>
<summary>Standalone <code>todo</code> CLI quick commands</summary>

```bash
npm install -g https://github.com/wayner6/DoLaToDo/releases/latest/download/dolatodo-mcp.tgz

export TODO_WEBDAV_URL='https://dav.jianguoyun.com/dav/Todo'
export TODO_WEBDAV_USER='you@example.com'
export TODO_WEBDAV_PASSWORD='<YOUR_WEBDAV_APP_PASSWORD>'

todo tasks --json
todo add "Review Q4 roadmap" --due tomorrow --importance high
todo add "Call Mom" --remind-in 30m
```

</details>

> Deleting todos or creating lists/groups requires explicit confirmation to prevent accidental agent edits. See [**AI Quickstart**](docs/ai-setup.md) or [**MCP Setup & Full Reference**](docs/mcp-setup.md).

---

## Development & Building

### Prerequisites

- **Node.js** 20+
- **Rust** stable toolchain (for desktop Tauri build)
- **Windows**: Visual Studio Build Tools (Desktop development with C++ + Windows SDK) and WebView2
- **macOS**: Xcode Command Line Tools
- **Linux (Ubuntu/Debian)**: `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf libsecret-1-dev`

### Common Commands

```bash
# Install root workspace dependencies (core, desktop, agent-bridge)
npm install

# Run desktop app in development (Vite HMR + Tauri window)
npm run tauri dev

# Run all unit tests across core, desktop, assets, and agent-bridge (Vitest projects)
npm test

# Typecheck core isolation, desktop, agent-bridge, and mobile
npx tsc --noEmit -p packages/core/tsconfig.json
npx tsc --noEmit
npm run agent:typecheck
npm run mobile:typecheck

# Build desktop installer / agent-bridge binaries
npm run tauri build
npm run agent:build

# Install & run mobile Expo dev server (standalone node_modules)
npm --prefix apps/mobile install
npm run mobile:start

# Run the full local verification gate matching CI (release check, typechecks, coverage tests, builds, Rust checks)
npm run verify -- --coverage

# Bump version across all packages, Tauri, Cargo, and Expo config
npm run bump 0.6.0
```

### Project Layout

```text
DoLaToDo/
├── tsconfig.base.json           Shared strict TypeScript baseline
├── vitest.config.ts             Vitest projects orchestrating core, desktop, assets & agent-bridge
├── packages/
│   ├── core/                    @dolatodo/core — pure TS domain kernel
│   │   ├── src/{domain,store,sync,theme,i18n}/
│   │   └── tests/               Core unit tests
│   └── assets/                  App logo (logo.png) and dual-source backgrounds/{desktop,mobile,exports}
├── apps/
│   ├── desktop/                 @dolatodo/desktop — Tauri v2 + React 18 + Vite
│   │   ├── src/{adapter,hooks,store,sync,theme,utils,components/{layout,task,dialogs,settings,ui}}/
│   │   ├── tests/               Desktop store unit tests
│   │   └── src-tauri/           Rust backend (storage, OS keyring, WebDAV, Graph, tray, badge, auto-updater)
│   ├── mobile/                  @dolatodo/mobile — Expo SDK 58 + React 19 (Android & iOS)
│   │   ├── app/                 Expo Router screens
│   │   └── src/{adapter,components,hooks,notifications,store,sync,theme,utils}/
│   └── agent-bridge/            dolatodo-mcp — CLI (todo) & MCP server (dolatodo-mcp / todo-mcp)
│       ├── src/                 WebDAV transport, mutations, reminders, CLI & MCP server
│       └── tests/               Agent bridge unit tests
├── tests/                       Cross-package background asset pipeline tests
├── docs/                        User guides (ai-setup, mcp-setup, ios-sideload) & screenshots
└── scripts/                     Version bump, mobile icon & background generation scripts
```

---

## License & Credits

- Source code is licensed under the [MIT License](LICENSE).
- UI icons by [Lucide](https://lucide.dev/) (ISC License).
- Built upon the open-source foundation of [MacroHard Todo](https://github.com/lei-ctyh/MacroHardTodo).
