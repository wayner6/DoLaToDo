# Let AI manage your todos

**English** · [简体中文](ai-setup.zh-CN.md)

Once connected, AI assistants on your computer (Claude Code, Codex, Cursor, Claude Desktop and others) can read, add and change your todos. No password and nothing else to install.

## Connect

1. Open DoLaToDo on your computer and go to **Settings → Sync & Data → AI access**.
2. Turn on **Allow AI on this computer to read and change todos**. Turning on launch at startup as well is recommended; the app then starts in the tray only.
3. Click **Copy prompt** and send it to your AI assistant. It sets itself up, then lists your todos for today.

Some AI tools only pick up the new setup in a new conversation. The assistant will tell you.

## What to say

| You say | What happens |
| --- | --- |
| "Add a todo: hand in the report tomorrow at 3 pm." | Creates it with the time and a reminder |
| "What's on for today? Anything overdue?" | Lists todos due today and overdue ones |
| "Split the move into 3 steps: call the landlord, pack books, book movers." | Adds three steps to that todo |
| "Block 9:00 to 10:30 tomorrow for the proposal." | Places it on the calendar |
| "Move everything overdue to today." | Changes each date |

## Good to know

- **Changes show up at once**, just like your own, and `Ctrl+Z` in the app undoes them (except new lists and groups).
- **Sync follows your settings**: with WebDAV set up, changes reach your phone; without it, they stay on this computer. End-to-end encryption works too.
- **The app runs in the background.** If it isn't running, an AI request starts it in the tray.
- **Before deleting a todo or creating a list or group**, the AI asks you. It cannot change settings or see passwords.
- **Only this computer can connect.** Turning the switch off cuts access immediately.
- Set it up on each computer separately. Phones need nothing; they get the changes through sync.

## Manual setup

If your assistant cannot edit its own configuration, add this to its MCP settings. Use the path shown in the AI access window:

```json
{
  "mcpServers": {
    "dolatodo": {
      "command": "C:\\Users\\you\\AppData\\Local\\DoLaToDo\\dolatodo.exe",
      "args": ["--mcp"]
    }
  }
}
```

For Claude Code, one command is enough:

```bash
claude mcp add --scope user dolatodo -- "path to the app" --mcp
```

## Troubleshooting

| Message | What to do |
| --- | --- |
| `AI access is turned off` | Turn on the switch under AI access |
| `DoLaToDo is not running and could not be started` | Open DoLaToDo once, then try again |
| `APP_NOT_READY` | Open DoLaToDo and follow the message about loading your data |
| `CONFIRMATION_UNSUPPORTED` | This AI tool cannot ask for confirmation; create the list or group in the app |
| AI cannot connect after an app update | Reconnect the MCP server in the AI tool, or start a new conversation |
| AI cannot connect after moving or reinstalling the app | The path changed; copy the prompt again |
