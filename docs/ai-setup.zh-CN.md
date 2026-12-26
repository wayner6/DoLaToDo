# AI 接入入门指南（面向普通用户）

[English](ai-setup.md) · **简体中文** · [MCP 完整配置与参考 →](mcp-setup.zh-CN.md) · [iOS 侧载安装指南 →](ios-sideload.zh-CN.md)

想让你的 AI 助手（**Claude Code**、**Cursor**、**Claude Desktop**、**Cherry Studio** 或云端 Agent）直接帮你查今天要做的事、拆分任务子步骤、设置提醒或整理「我的一天」？

无需下载源码、也无需手写复杂配置，跟着下面 **3 步**，大约 3 分钟即可完成接入。

```mermaid
flowchart LR
    A["1. 在 App 中开启 WebDAV 同步<br/>（桌面端或手机端均可）"] --> B["2. 在软件内一键复制配置<br/>（设置 → AI Agent 接入）"]
    B --> C["3. 粘贴到 AI 工具并填密码<br/>（保存即可开始对话）"]
    C --> D["任务自动同步到<br/>电脑与手机"]
```

---

## 第 1 步：在 DoLaToDo 中开启 WebDAV 同步

DoLaToDo 坚持本地优先，AI 工具不会经过任何第三方中转服务器，而是通过你自己的 **WebDAV 网盘**（`DoLaToDo/data.json`）与电脑、手机同步待办。

1. 在你的 WebDAV 网盘中新建一个同步文件夹（例如 `Todo` 或 `MyTasks`）。
2. 在网盘安全设置中生成一个专用的 **应用密码**（不要直接填登录主密码）：
   - **坚果云**：登录网页版 → **账户信息 → 安全选项 → 添加应用密码**。
   - **Nextcloud / 群晖 NAS**：在安全选项中创建应用密码或专用 WebDAV 账号。
3. 打开 **DoLaToDo**（桌面端或移动端）→ **设置 → WebDAV 多端同步**，选择预设并填入：
   - **服务器地址**：例如 `https://dav.jianguoyun.com/dav/Todo`
   - **用户名**：网盘登录邮箱 / 用户名
   - **密码**：刚才生成的**应用密码**
4. 点击 **「测试连接」** 通过后，点击 **「保存并同步」**，让软件在网盘中自动生成 `DoLaToDo/data.json`。

> [!IMPORTANT]
> 运行 AI 客户端的电脑需要安装 **Node.js 20 及以上版本**（MCP 服务用它运行）。可在终端输入 `node -v` 检查版本。

---

## 第 2 步：在软件内一键复制脱敏配置

不需要手写 JSON —— DoLaToDo 已经内置了配置生成器，会自动把你的 WebDAV 地址和用户名填好，并把密码安全脱敏。

1. 在 DoLaToDo（桌面端或移动端）打开 **设置 → 同步与数据 → AI Agent 接入**。
2. 确认顶部状态为 **「WebDAV 已就绪」**（绿色）；若提示未配置，直接点击弹窗里的引导按钮返回第 1 步。
3. 按你使用的工具切换上方标签页：
   - **MCP 客户端**（推荐：适用于 Claude Code、Cursor、Claude Desktop、Cherry Studio 等）
   - **CLI / 环境变量**（适用于终端命令行或自带 Shell 的云端 Agent）
4. 点击 **「复制配置」**（手机端还支持点击「分享配置」直接发到电脑）。

![软件内 AI Agent 接入弹窗](screenshots/desktop-agent-bridge.png)

> [!TIP]
> 出于安全考虑，复制出来的配置中密码位会保留为 `"<YOUR_WEBDAV_APP_PASSWORD>"` 占位符。粘贴到 AI 客户端后再把它替换成你的真实 **WebDAV 应用密码**，切勿将真实密码提交到 Git 仓库。

---

## 第 3 步：粘贴到你的 AI 工具中

### 方式 A：MCP 客户端（推荐 — Claude Code / Cursor / Claude Desktop）

将复制好的 JSON 粘贴到客户端的 MCP 配置文件（例如 Claude Code 的 `.mcp.json` 或 Cursor 的 MCP 配置项），并将 `<YOUR_WEBDAV_APP_PASSWORD>` 替换为你的应用密码：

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

保存并重载 AI 客户端的 MCP 服务即可。

> [!NOTE]
> 从**桌面版**复制的配置里是 `"command": "node"` 和本机的脚本路径。脚本随软件附带，不用联网下载，软件更新后会一起更新。上面的 `npx` 写法用于手机上复制的配置，或没有安装桌面版的电脑，首次启动会从 GitHub 下载。

### 方式 B：命令行 / 云端 Agent

如果你希望在终端或具备 Shell 能力的云端 Agent（如 OpenClaw / Hermes）中使用：

```bash
npm install -g https://github.com/wayner6/DoLaToDo/releases/latest/download/dolatodo-mcp.tgz
```

然后粘贴从 **「CLI / 环境变量」** 标签页复制的环境变量、填入应用密码，即可运行 `todo tasks --myday` 查看待办。

> 需要配置 HTTP 模式 MCP、指定时区、查看全部 15 个 MCP 工具参数或错误码排查？请查看 [**MCP 完整配置与参考**](mcp-setup.zh-CN.md)。

---

## 第 4 步：开始用自然语言让 AI 管待办

接好之后，直接像平时聊天一样向 AI 提需求即可：

| 你可以这样对 AI 说 | AI 会帮你做什么 |
| --- | --- |
| “帮我看看今天「我的一天」还有哪些没做，有没有逾期的？” | 调用查询工具读取最新任务并整理汇报 |
| “记一个待办：明天下午 3 点交 Q4 复盘 PPT，标为重要并加到我的一天。” | 自动创建任务并设置截止时间、星标与我的一天 |
| “把「搬家准备」拆成 3 个子步骤：联系物业、打包书籍、约搬家公司。” | 在对应任务下自动添加子步骤 |
| “2 小时后提醒我提交报销单。” | 写入提醒时间，桌面与手机同步后触发本地通知 |
| “把已逾期的任务全部整理进我的一天。” | 逐条更新任务状态并回报变更摘要 |

### 安全保障与同步延迟说明

- **高风险操作必须经你确认**：删除任务、新建列表或新建分组前，系统内置确认拦截，防止 AI 误删或乱建清单。
- **绝不触碰软件设置**：AI 桥接只操作清单、分组、任务、子步骤与提醒，不会改动你的软件偏好、主题或本地备份。
- **多端同步节奏**：
  - **桌面端**：约每 **5 分钟** 自动同步一次（也可随时点击同步按钮立即刷新）。
  - **手机端**：切回前台（距上次超过 60 秒）自动同步；后台约每 15 分钟同步一次（iOS 由系统择机调度）。
  - **短时提醒提示**：由于手机需先同步才能注册本机通知，让 AI 设提醒时建议至少提前 **20–30 分钟**。

---

## 常见问题速查

| 现象 | 常见原因 | 解决方法 |
| --- | --- | --- |
| AI 提示 `CONFIG_MISSING` | 环境变量未生效或 WebDAV 地址格式有误 | 检查是否已在 App 开启同步，并核对 3 个 `TODO_WEBDAV_*` 变量 |
| AI 提示 `AUTH_FAILED` | 用户名/密码填错，或误填了网盘登录主密码 | 更换为网盘生成的专用 **WebDAV 应用密码** |
| AI 提示 `REMOTE_NOT_FOUND` | App 尚未同步过，远端还没有 `data.json` | 在 DoLaToDo 内点一次 **「立即同步」** 后重试 |
| 手机或电脑还没看到 AI 刚加的任务 | 尚未到达自动同步周期 | 在软件内手动点击同步，或稍等下一次自动同步 |

更多进阶配置（HTTP 模式、完整 MCP 工具列表、CLI 参数与全部错误码）请阅读 [**MCP 完整配置与参考**](mcp-setup.zh-CN.md)。
