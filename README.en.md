<div align="center">
  <img src="packages/assets/logo.png" alt="DoLaToDo" width="84" height="84" />
  <h1>DoLaToDo</h1>
  <p>A todo app that keeps your data on your own devices, for Windows, macOS, Linux, Android and iOS</p>
  <p>
    <a href="README.md">简体中文</a> · <strong>English</strong> ·
    <a href="https://github.com/wayner6/DoLaToDo/releases/latest">Download</a> ·
    <a href="CHANGELOG.md">Changelog</a>
  </p>
</div>

- **No account**: todos and attachments live on your device and work offline.
- **Sync across devices**: use your own WebDAV storage (Nextcloud, Synology, Jianguoyun and others). Changes sync automatically, with optional end-to-end encryption.
- **Todos and calendar together**: due times, time blocks, reminders, repeats, steps, tags, attachments and 0–5 star priority.
- **Let AI take notes**: send one prompt to an AI assistant on your computer, then add todos by just asking.
- **Desktop widget** on Windows, macOS, Linux and Android.
- Available in English and Simplified Chinese.

## Download

Get the latest version from [GitHub Releases](https://github.com/wayner6/DoLaToDo/releases/latest).

| System | File |
| --- | --- |
| Windows | `*_x64-setup.exe`, or the portable `*_windows_x64_portable.zip` |
| macOS | `*_aarch64.dmg` for Apple silicon, `*_x64.dmg` for Intel |
| Linux | `*.AppImage` or `*.deb` |
| Android | `*_android.apk` |
| iOS | `*_ios_unsigned.ipa`, which you sign yourself (see below) |

The installers are not signed with a paid certificate, so the system warns you the first time:

- **Windows**: choose **More info → Run anyway**.
- **macOS**: choose **Open Anyway** under **System Settings → Privacy & Security**.

Later versions can be installed from within the app.

### Installing on iOS

1. Install [Sideloadly](https://sideloadly.io/) on a computer and connect your iPhone by cable.
2. Drag the `.ipa` into Sideloadly, enter your Apple ID and click Start. A free account is enough.
3. On the iPhone, trust your Apple ID under **Settings → General → VPN & Device Management**. If asked, also turn on **Privacy & Security → Developer Mode**.

With a free account the signature expires after 7 days. Install again with the same Apple ID. **Do not delete the app first**, or you lose its data.

## Sync

1. Create a folder in your WebDAV storage and generate an app password.
2. In the app, open **Settings → Sync & Data → WebDAV Sync** and enter the address, user name and app password.
3. Test the connection and save. Enter the same details on your other devices.

With end-to-end encryption on, todos and attachments are encrypted before upload. Every device needs the same passphrase, and a lost passphrase cannot be recovered. iOS only connects to `https://` addresses.

## AI access

1. In the desktop app, open **Settings → Sync & Data → AI access** and turn on **Allow AI on this computer to read and change todos**. Launch at startup is recommended as well; the app then runs in the tray.
2. Click **Copy prompt** and send it to an AI assistant on your computer (Claude Code, Codex, Cursor and others). It sets itself up.
3. Just ask, for example: "Add a todo: hand in the report tomorrow at 3 pm."

The app applies every change on your computer, so it shows up at once and `Ctrl+Z` undoes it. If sync is set up, it reaches your other devices. Only local connections are accepted, and turning the switch off cuts access immediately.

If your assistant cannot set itself up, add an MCP server by hand: the command is the path to the app, the argument is `--mcp`. If it cannot connect after an update or reinstall, start a new conversation or copy the prompt again.

## Import from Microsoft To Do

In the desktop app, **Settings → Sync & Data → Import from Microsoft To Do** lets you pick lists to import and skips duplicates. You need a client ID first:

1. In the [Azure Portal](https://portal.azure.com), go to **Microsoft Entra ID → App registrations → New registration**. Choose an account type that includes personal Microsoft accounts and leave the redirect URI empty.
2. Under **Authentication**, turn on **Allow public client flows**.
3. Under **API permissions**, add the delegated Microsoft Graph permission `Tasks.Read`.
4. Copy the **Application (client) ID** into the app.

## Where your data is

| System | Folder |
| --- | --- |
| Windows | `%APPDATA%\com.dolatodo.app` |
| macOS | `~/Library/Application Support/com.dolatodo.app` |
| Linux | `~/.local/share/com.dolatodo.app` |

`todo-data.json` holds all todos, `attachments` the attachments and `backups` a daily backup for the last 21 days. Passwords are kept in the system credential store, not in these files.

## Development

You need Node.js 20 or later, stable Rust and the [Tauri system dependencies](https://tauri.app/start/prerequisites/).

```bash
npm install
npm run tauri dev                  # desktop app
npm test                           # tests
npm run verify                     # all checks before committing
npm run tauri build                # installer

npm --prefix apps/mobile install   # the mobile app has its own dependencies
npm run mobile:start
```

```text
apps/desktop    Desktop app: Tauri 2 and React 18, Rust backend in src-tauri
apps/mobile     Mobile app: Expo and React Native
packages/core   Shared logic: data model, store, sync, encryption, translations
packages/assets App logo
deploy          Download proxy used by the updater
scripts         Version, release and icon scripts
tests           Cross-package tests
```

Conventions and release steps are in [AGENTS.md](AGENTS.md) (Chinese).

## License

[MIT](LICENSE). Developed from [MacroHard Todo](https://github.com/lei-ctyh/MacroHardTodo), with icons from [Lucide](https://lucide.dev/). Not affiliated with Microsoft.
