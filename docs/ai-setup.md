# AI Integration Quickstart Guide

**English** · [简体中文](ai-setup.zh-CN.md) · [MCP Setup & Full Reference →](mcp-setup.md) · [iOS Sideload Guide →](ios-sideload.md)

Want your AI assistant (**Claude Code**, **Cursor**, **Claude Desktop**, **Cherry Studio**, or a cloud agent) to read your tasks, break down subtasks, set reminders, or organize *My Day* for you?

You don't need to clone any source code or manually edit JSON databases. Follow the **3 steps** below — it takes about 3 minutes.

```mermaid
flowchart LR
    A["1. Enable WebDAV Sync<br/>(Desktop or Mobile App)"] --> B["2. Copy Config In-App<br/>(Settings → AI Agent Integration)"]
    B --> C["3. Paste Into AI Client<br/>(Fill in App Password & Chat)"]
    C --> D["Auto Syncs Across<br/>PC & Phone"]
```

---

## Step 1: Turn On WebDAV Sync in the App

DoLaToDo is local-first, so AI tools talk to your tasks through your own **WebDAV** drive (`DoLaToDo/data.json`) — never through any third-party cloud service.

1. Create a folder in your WebDAV drive (for example, `Todo` or `MyTasks`).
2. Generate an **App Password** in your WebDAV provider's security settings (do **not** use your account's main login password).
   - **Jianguoyun**: Web dashboard → **Account Info → Security Options → Add App Password**.
   - **Nextcloud / Synology NAS**: Create an app password / dedicated WebDAV user in security settings.
3. Open **DoLaToDo** (Desktop or Mobile) → **Settings → WebDAV Multi-Device Sync**, choose a preset, and enter:
   - **Server URL**: e.g. `https://dav.jianguoyun.com/dav/Todo`
   - **Username**: your WebDAV login email / username
   - **Password**: the App Password you just generated
4. Click **Test Connection**, then **Save & Sync** once so the app creates `DoLaToDo/data.json` on your drive.

> [!IMPORTANT]
> Make sure **Node.js 20+** is installed on the computer running your AI client (it runs the MCP server). You can check by running `node -v` in your terminal.

---

## Step 2: Copy Your Pre-Filled Config Inside the App

You don't have to write the configuration from scratch — DoLaToDo generates it for you with your WebDAV URL and username already filled in (and your password safely redacted).

1. In DoLaToDo (Desktop or Mobile), go to **Settings → Sync & Data → AI Agent Integration**.
2. Confirm the status banner shows **WebDAV Ready** (green). If it shows **WebDAV Not Configured**, click the button inside the dialog to finish Step 1 first.
3. Choose the tab matching your tool:
   - **MCP Client** (recommended for Claude Code, Cursor, Claude Desktop, Cherry Studio, etc.)
   - **CLI / Environment Variables** (for terminal usage or cloud agents with shell access)
4. Click **Copy Config** (on mobile, you can also use **Share Config** to send it to your computer).

![In-App AI Agent Integration Guide](screenshots/desktop-agent-bridge-en.png)

> [!TIP]
> For your security, the copied snippet leaves `"TODO_WEBDAV_PASSWORD": "<YOUR_WEBDAV_APP_PASSWORD>"` as a placeholder. Replace `<YOUR_WEBDAV_APP_PASSWORD>` with your real **WebDAV App Password** after pasting — and never commit your real password to Git!

---

## Step 3: Paste Into Your AI Tool

### Option A: MCP Client (Recommended — Claude Code / Cursor / Claude Desktop)

Paste the copied JSON into your client's MCP config file (for example, `.mcp.json` for Claude Code or Cursor's MCP settings) and replace `<YOUR_WEBDAV_APP_PASSWORD>`:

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

Restart or reload your AI client's MCP servers.

> [!NOTE]
> A config copied from the **desktop app** uses `"command": "node"` with a local script path. The script ships with the app, needs no download and is updated together with the app. The `npx` form above is for configs copied on a phone, or for computers without the desktop app; it downloads from GitHub on first start.

### Option B: Terminal CLI / Cloud Agent

If you want to run commands from a terminal or a cloud agent (like OpenClaw / Hermes) that uses shell commands:

```bash
npm install -g https://github.com/wayner6/DoLaToDo/releases/latest/download/dolatodo-mcp.tgz
```

Then paste the environment variables copied from the **CLI / Environment Variables** tab, fill in your App Password, and run `todo tasks --myday`.

> Need HTTP MCP mode, custom timezones, all 15 MCP tool parameters, or error-code troubleshooting? See the [**MCP Setup & Full Reference**](mcp-setup.md).

---

## Step 4: Start Managing Tasks with Natural Language

Once connected, just talk to your AI normally:

| What You Can Ask | What the AI Will Do |
| --- | --- |
| *"What's on my My Day list today? Anything overdue?"* | Reads your live tasks via `todo_list_tasks` and summarizes them |
| *"Add 'Prepare Q4 review slides' due tomorrow at 3 PM, mark as important, and put it in My Day."* | Creates the task with due date, time, star, and My Day flag |
| *"Break my 'Move apartment' task into 3 steps: call landlord, pack books, book movers."* | Adds subtasks under the existing task |
| *"Remind me to submit the expense report in 2 hours."* | Sets a local reminder notification (synced to PC & phone) |
| *"Move all overdue tasks into My Day."* | Updates each overdue task one by one |

### Built-In Safety & Sync Timing

- **Destructive & Structural Actions Ask First**: Deleting a task or creating a new list/group requires your explicit confirmation before anything is written to WebDAV.
- **Settings Stay Untouched**: The AI bridge can only manage lists, groups, tasks, steps, and reminders — it never modifies your app settings, themes, or local backups.
- **Expected Sync Timing**:
  - **Desktop app**: automatically syncs roughly every **5 minutes** (or click the sync icon anytime for an instant refresh).
  - **Mobile app**: syncs when returning to the foreground (>60s since last sync), or opportunistically in the background (~15 min on Android; system-scheduled on iOS).
  - **Short Reminders**: Because devices need time to sync before scheduling native notifications, leave at least **20–30 minutes** of lead time when asking AI to set a reminder.

---

## Quick Troubleshooting

| Symptom | Likely Cause | Fix |
| --- | --- | --- |
| AI reports `CONFIG_MISSING` | WebDAV environment variables aren't set or URL is invalid | Complete Step 1 in the app and verify all three `TODO_WEBDAV_*` variables |
| AI reports `AUTH_FAILED` | Wrong username/password, or main account password used | Generate and use a dedicated **WebDAV App Password** |
| AI reports `REMOTE_NOT_FOUND` | WebDAV sync hasn't run in the app yet | Click **Sync Now** once in DoLaToDo to create `DoLaToDo/data.json` |
| Phone / PC hasn't shown AI's new task yet | Normal sync interval hasn't elapsed | Trigger manual sync in the app, or wait for the next auto-sync cycle |

For detailed error codes and advanced MCP / HTTP / CLI options, continue to [**MCP Setup & Full Reference**](mcp-setup.md).
