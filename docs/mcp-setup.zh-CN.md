# MCP 完整配置与参考指南

[English](mcp-setup.md) · **简体中文** · [← AI 接入入门（普通用户）](ai-setup.zh-CN.md) · [iOS 侧载安装指南 →](ios-sideload.zh-CN.md)

本文档为 **`dolatodo-mcp`**（独立零运行时依赖的 Node.js 包，包含 MCP 服务器 `dolatodo-mcp` / `todo-mcp` 与命令行 `todo`）的完整配置与技术参考。

> [!TIP]
> 如果你只是想在 3 分钟内快速把待办接进 AI，推荐先看图文入门指南：[**AI 接入入门指南**](ai-setup.zh-CN.md)。

---

## 1. 工作原理与架构

`dolatodo-mcp` 是一个独立的 WebDAV 同步客户端，直接读写远端 `DoLaToDo/data.json`。它复用与桌面端、移动端完全一致的实体级时间戳合并（LWW）、软删除墓碑和 `ETag` / `If-Match` 冲突重试机制。

```mermaid
flowchart TB
    subgraph AI["AI 客户端与 Agent"]
        CC["Claude Code / Cursor /<br/>Claude Desktop（stdio）"]
        Cloud["云端 Agent / 远程 MCP<br/>（Streamable HTTP / CLI）"]
    end

    subgraph Bridge["dolatodo-mcp（Node 20+）"]
        MCP["MCP 服务器<br/>（15 个 todo_* 工具）"]
        CLI["todo 命令行<br/>（JSON / 人类可读输出）"]
        Core["共享 LWW 合并 +<br/>If-Match 冲突重试"]
        MCP --> Core
        CLI --> Core
    end

    WD[("你的 WebDAV 网盘<br/>DoLaToDo/data.json")]

    subgraph Apps["你的设备"]
        Desk["桌面端 App<br/>（自动同步约 5 分钟）"]
        Mob["手机端 App<br/>（前台 >60 秒 / 后台约 15 分钟）"]
    end

    CC --> MCP
    Cloud --> MCP
    Cloud --> CLI
    Core <-->|"GET / PUT / MKCOL"| WD
    WD <--> Desk
    WD <--> Mob
```

- **前置条件**：在 DoLaToDo 桌面端或手机端开启 **设置 → WebDAV 多端同步** 并同步一次，让远端生成 `DoLaToDo/data.json`。
- **绝不触碰本地文件与设置**：桥接不编辑电脑本地的 `todo-data.json`，也不会改动 `settings`、`deviceId` 或 `lastSyncAt`。
- **运行环境**：需要 **Node.js 20 及以上版本**。

---

## 2. 环境变量说明

| 变量 | 是否必需 | 说明 |
| --- | --- | --- |
| `TODO_WEBDAV_URL` | 是 | WebDAV 目录 URL（自动拼接 `DoLaToDo/data.json`），或完整的 `data.json` URL |
| `TODO_WEBDAV_USER` | 是 | WebDAV 登录用户名 / 邮箱 |
| `TODO_WEBDAV_PASSWORD` | 是 | WebDAV **应用密码**（按原样使用，不会自动 trim） |
| `TODO_AGENT_ID` | 否 | 写入 `updatedBy` 的 Agent 标识，默认 `agent:unknown` |
| `TODO_TIMEZONE` | 否 | 墙钟时间提醒（`YYYY-MM-DD HH:mm`）默认使用的 IANA 时区，如 `Asia/Shanghai` |
| `TODO_MCP_TOKEN` | HTTP 模式 | 启动 `--http` 时的 Bearer Token（必须非空） |
| `TODO_HTTP_PORT` | HTTP 模式 | HTTP 监听端口，默认 `8787` |

**URL 自动拼接规则**：
```text
https://dav.jianguoyun.com/dav/Todo                     -> .../Todo/DoLaToDo/data.json
https://dav.jianguoyun.com/dav/Todo/DoLaToDo/data.json -> 原样使用
```

> [!TIP]
> 在 DoLaToDo **设置 → 同步与数据 → AI Agent 接入** 中可直接检查 WebDAV 状态，并一键复制已填好地址和用户名的脱敏配置：
>
> ![软件内 AI Agent 接入弹窗](screenshots/desktop-agent-bridge.png)

---

## 3. MCP 客户端配置（stdio 模式 · 推荐）

### 方式 A：配置文件（Claude Code / Cursor / Claude Desktop / Cherry Studio）

装了桌面版的电脑，请直接用 **设置 → 同步与数据 → AI Agent 接入** 里复制的配置（`node` 加本机脚本路径，不用下载）。其他电脑用 `npx` 从 GitHub 发行版启动（没有发布到 npm）：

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

### 方式 B：Claude Code 命令行一键注册

```bash
claude mcp add dolatodo \
  --env TODO_WEBDAV_URL='https://dav.jianguoyun.com/dav/Todo' \
  --env TODO_WEBDAV_USER='you@example.com' \
  --env TODO_WEBDAV_PASSWORD='<YOUR_WEBDAV_APP_PASSWORD>' \
  --env TODO_AGENT_ID='agent:claude-code' \
  -- npx -y https://github.com/wayner6/DoLaToDo/releases/latest/download/dolatodo-mcp.tgz
```

配置后可用 `claude mcp list` 验证连接。所有 MCP 工具均返回统一 JSON 信封，失败时 `isError: true` 并携带 `error.code`。

---

## 4. Streamable HTTP 模式（远程与云端 Agent）

适合部署在服务器供云端 Agent 远程调用：

```bash
export TODO_WEBDAV_URL='https://dav.jianguoyun.com/dav/Todo'
export TODO_WEBDAV_USER='you@example.com'
export TODO_WEBDAV_PASSWORD='<YOUR_WEBDAV_APP_PASSWORD>'
export TODO_MCP_TOKEN='<随机高强度Token>'
export TODO_HTTP_PORT=8787

npx -y https://github.com/wayner6/DoLaToDo/releases/latest/download/dolatodo-mcp.tgz --http
```

- 默认绑定 `127.0.0.1:8787`，在 `/mcp` 上支持 `POST`、`GET`、`DELETE`。
- 所有请求必须携带请求头 `Authorization: Bearer <TODO_MCP_TOKEN>`（缺失或错误返回 `401`）。
- **有状态会话与双向确认**：`initialize` 请求会返回 `Mcp-Session-Id`，后续请求需带上该头；保持双向 SSE 连接，因此 HTTP 客户端也能收到创建列表/分组时的 `elicitation/create` 确认弹窗。
- **TLS 要求**：服务本身不内置 TLS；跨公网访问请放在反向代理（Caddy / Nginx）或 VPN 之后。

HTTP 客户端配置示例：

```json
{
  "mcpServers": {
    "dolatodo": {
      "type": "http",
      "url": "http://127.0.0.1:8787/mcp",
      "headers": {
        "Authorization": "Bearer ${TODO_MCP_TOKEN}"
      }
    }
  }
}
```

---

## 5. 安全与确认拦截机制

为了避免 AI 误删任务或随意创建清单，所有高风险操作在发起 WebDAV 请求前都会触发确认拦截：

```mermaid
sequenceDiagram
    actor User as 用户
    participant Client as AI 客户端（MCP）
    participant Server as dolatodo-mcp
    participant WebDAV as WebDAV data.json

    Note over Client,Server: 新建列表或分组（todo_create_list / todo_create_group）
    Client->>Server: 调用创建工具（name, groupId?）
    Server->>Client: 发送 elicitation/create 确认表单
    Client->>User: 弹出确认提示
    alt 用户同意并勾选确认
        User-->>Client: 确认创建
        Client-->>Server: 返回已确认
        Server->>WebDAV: GET + 合并 + PUT（If-Match）
        Server-->>Client: ok: true（返回新建实体）
    else 用户拒绝或客户端不支持确认弹窗
        Client-->>Server: 拒绝 / 不支持
        Server-->>Client: USER_DECLINED 或 CONFIRMATION_UNSUPPORTED（不发起任何写入）
    end
```

- **删除任务（`todo_delete_task`）**：必须显式传入 `confirm: true`（写入 `deletedAt` 软删除墓碑），否则返回 `INVALID_INPUT` 且不写入。
- **创建列表/分组（`todo_create_list` / `todo_create_group`）**：调用 MCP `elicitation/create` 表单向用户确认；若客户端不支持 elicitation 则返回 `CONFIRMATION_UNSUPPORTED`，绝不会回退为静默创建。
- **名称校验**：自动去除首尾空格、非空、最长 100 字符、在未删除实体中不区分大小写唯一。

---

## 6. MCP 工具清单（共 15 个）

| 工具名 | 参数 | 说明 |
| --- | --- | --- |
| `todo_list_lists` | 无 | 获取全部有效列表及 ID |
| `todo_list_groups` | 无 | 获取全部有效分组及 ID |
| `todo_create_list` | `name`、`groupId?` | 新建列表（先通过 elicitation 向用户确认） |
| `todo_create_group` | `name` | 新建分组（先通过 elicitation 向用户确认） |
| `todo_list_tasks` | `filter?: "all" \| "myDay" \| "today" \| "overdue" \| "completed"`、`listId?`、`search?` | 查询任务（默认 `all` 为全部未完成任务） |
| `todo_get_task` | `id` | 获取单个任务详情（含子步骤） |
| `todo_create_task` | `title`、`listId?`、`notes?`、`dueDate?`、`dueTime?`、`importance?: "normal" \| "high"`、`myDay?: boolean \| "YYYY-MM-DD"`、`steps?: string[]`、`reminderAt?: string \| number`、`reminderInMinutes?: number`、`timeZone?: string` | 创建新任务 |
| `todo_update_task` | `id` 及 `title?`、`notes?`、`dueDate?`、`dueTime?`、`importance?`、`myDay?`、`reminderAt?`、`reminderInMinutes?`、`clearReminder?`、`timeZone?` | 更新任务字段（传 `null` 清空对应可空字段） |
| `todo_complete_task` | `id`、`completed?: boolean` | 标记完成/未完成（重复任务自动生成下一周期） |
| `todo_set_my_day` | `id`、`date: "YYYY-MM-DD" \| "today" \| "tomorrow" \| null` | 添加到或移出「我的一天」 |
| `todo_add_step` | `taskId`、`title` | 添加子步骤 |
| `todo_toggle_step` | `taskId`、`stepId` | 切换子步骤勾选状态 |
| `todo_delete_step` | `taskId`、`stepId` | 删除子步骤 |
| `todo_move_task` | `id`、`listId` | 移动任务到目标列表 |
| `todo_delete_task` | `id`、`confirm: true` | 软删除任务（必须传 `confirm: true`） |

### 提醒时间输入格式

| 格式 | 示例 | 是否需要时区 |
| --- | --- | --- |
| 带偏移的 ISO 8601 或 `Z` | `2026-12-02T09:00:00+08:00` | 否 |
| epoch 毫秒时间戳 | `1796115600000` | 否 |
| 墙钟时间 | `2026-12-02 09:00` 或 `2026-12-02T09:00` | 是（`timeZone` / `--timezone` 或 `TODO_TIMEZONE`） |
| 相对时长 | `reminderInMinutes: 30` / `--remind-in 30m`（`2h`、`1d`） | 否 |

- 过去的时间会被拒绝（`INVALID_INPUT`）。
- 距离现在**不足 20 分钟**，或 App 内关闭了提醒开关（`reminderEnabled: false`）时，写入仍会成功并在 JSON 信封里附带 `warnings` 数组提示。

---

## 7. 独立 `todo` CLI 速查

全局安装后即可直接在终端使用 `todo`、`todo-mcp` 和 `dolatodo-mcp`：

```bash
npm install -g https://github.com/wayner6/DoLaToDo/releases/latest/download/dolatodo-mcp.tgz
```

配置环境变量（Bash 示例）：

```bash
export TODO_WEBDAV_URL='https://dav.jianguoyun.com/dav/Todo'
export TODO_WEBDAV_USER='you@example.com'
export TODO_WEBDAV_PASSWORD='<YOUR_WEBDAV_APP_PASSWORD>'
export TODO_AGENT_ID='agent:cli'
```

常用命令（全部支持 `--json`、`--dry-run`、`--agent <name>`）：

```bash
# 读取
todo lists --json
todo groups --json
todo tasks --myday --json            # all | --myday | --today | --overdue | --completed
todo tasks --search "周报" --json
todo task <taskId> --json

# 创建与更新
todo add "交周报" --due tomorrow --time 15:00 --importance high --myday --step "整理数据"
todo add "给妈妈打电话" --remind-in 30m
todo add "赶飞机" --remind "2026-12-10 09:00" --timezone Asia/Shanghai
todo update <taskId> --due 2026-12-12 --notes "补充会议纪要"
todo update <taskId> --no-remind
todo add "开会" --block "tomorrow 14:00-15:00"   # 安排时段，--block "" 清除
todo complete <taskId>
todo myday <taskId> --remove

# 步骤、移动、删除与新建清单
todo step add <taskId> "确认时间"
todo step toggle <taskId> <stepId>
todo move <taskId> --list list_work
todo delete <taskId> --yes           # 经用户确认后加 --yes
todo list add "工作" --confirm       # 经用户确认后加 --confirm
todo group add "生活" --confirm
```

---

## 8. 限制、安全与错误码排查

- **安全建议**：务必使用**限定范围的 WebDAV 应用密码**；凭据放在环境变量或密钥管理器中，不要提交到仓库；桥接仅支持明文 JSON 同步（不支持旧版端到端加密文档）。
- **当前不支持的操作**：附件上传、列表/分组重命名与删除、列表跨分组移动、主题样式修改、软件设置修改。
- **同步延迟**：桌面端约 5 分钟自动同步；移动端前台超过 60 秒或后台约 15 分钟同步。

### 错误码与 CLI 退出码对照表

| 错误码 | 退出码 | 典型原因 | 解决方法 |
| --- | --- | --- | --- |
| `CONFIG_MISSING` | `2` | 未设置 WebDAV 环境变量，或 URL 非 http(s) | 在 App **设置 → WebDAV 多端同步** 启用并配置 3 个 `TODO_WEBDAV_*` 变量 |
| `AUTH_FAILED` | `5` | 用户名/密码错误，或填了登录主密码 | 改用专用 **WebDAV 应用密码** 并核对用户名 |
| `NETWORK_ERROR` | `5` | 网络不通、DNS、超时（30s）或服务端非 2xx | 检查网络、代理与服务器地址可达性 |
| `REMOTE_NOT_FOUND` | `4` | 远端还没有 `data.json` | 在 DoLaToDo 中手动同步一次以创建远端文档 |
| `REMOTE_INVALID` | `4` | URL 指向了非待办 JSON 文件 | 核对 `TODO_WEBDAV_URL` 是否正确 |
| `ENCRYPTED_OR_INVALID_REMOTE` | `4` | 远端是旧版加密文档或损坏的 JSON | 关闭旧加密开关并在 App 重新同步一次明文 JSON |
| `CONFLICT` | `3` | 并发写入触发两次 HTTP 412 冲突 | 重新读取后拆小批次重试 |
| `NOT_FOUND` | `2` | 任务/列表/分组/步骤 ID 不存在或已删除 | 用 `todo_list_tasks` / `todo_list_lists` 重新获取最新 ID |
| `INVALID_INPUT` | `2` | 参数缺失、删除未带确认、提醒时间为过去或墙钟提醒缺时区 | 按错误提示补全或修正格式 |
| `USER_DECLINED` | `2` | 用户取消确认，或 CLI 未加 `--confirm` | 先征得用户同意后再带确认标志执行 |
| `CONFIRMATION_UNSUPPORTED` | `2` | MCP 客户端不支持 elicitation 确认弹窗 | 换用支持的客户端（如 Claude Code）或在 App 内直接新建列表/分组 |
| `UNAUTHORIZED` | HTTP `401` | HTTP MCP 缺少或填错 Bearer Token | 核对 `TODO_MCP_TOKEN` 与请求头 `Authorization: Bearer <token>` |
| `INTERNAL` | `1` | 未预期内部错误 | 保留完整错误日志以便排查 |
