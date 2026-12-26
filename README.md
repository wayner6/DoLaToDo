<div align="center">
  <img src="packages/assets/logo.png" alt="DoLaToDo" width="84" height="84" />
  <h1>DoLaToDo</h1>
  <p>数据存在自己设备上的待办软件，支持 Windows、macOS、Linux、Android 和 iOS</p>
  <p>
    <strong>简体中文</strong> · <a href="README.en.md">English</a> ·
    <a href="https://github.com/wayner6/DoLaToDo/releases/latest">下载</a> ·
    <a href="CHANGELOG.md">更新日志</a>
  </p>
</div>

- **不用注册**：待办和附件都存在本机，断网也能用。
- **多设备同步**：用自己的 WebDAV 网盘（坚果云、Nextcloud、群晖等），改动后自动同步，可以开启端到端加密。
- **待办和日历在一起**：截止时间、时段、提醒、重复（含中国法定工作日）、步骤、标签、附件和 0～5 星优先级。
- **让 AI 帮你记**：把一段提示词发给电脑上的 AI 助手，之后说一句话就能加待办。
- **桌面小组件**：Windows、macOS、Linux 和 Android 都有。
- 界面支持简体中文和英文。

## 下载

在 [GitHub](https://github.com/wayner6/DoLaToDo/releases/latest) 下载，中国大陆用户可以用 [Gitee](https://gitee.com/wayne3602/DoLaToDo/releases)。

| 系统 | 文件 |
| --- | --- |
| Windows | `*_x64-setup.exe`，或免安装的 `*_windows_x64_portable.zip` |
| macOS | M 系列芯片选 `*_aarch64.dmg`，Intel 选 `*_x64.dmg` |
| Linux | `*.AppImage` 或 `*.deb` |
| Android | `*_android.apk` |
| iOS | `*_ios_unsigned.ipa`，需要自己签名，见下文 |

安装包没有购买商业证书，第一次打开时系统会拦截：

- **Windows**：点“更多信息 → 仍要运行”。
- **macOS**：在“系统设置 → 隐私与安全性”点“仍要打开”。

以后的新版本可以在软件内更新。

### iOS 安装

1. 在电脑上安装 [Sideloadly](https://sideloadly.io/)，用数据线连接 iPhone。
2. 把 `.ipa` 拖进 Sideloadly，输入 Apple ID，点 Start。免费账号即可。
3. 在 iPhone 的“设置 → 通用 → VPN 与设备管理”里信任自己的 Apple ID；系统提示时，再打开“隐私与安全性 → 开发者模式”。

免费账号的签名 7 天到期。到期后用同一个 Apple ID 重新安装一次即可，**不要先删除软件**，否则数据会丢失。

## 同步

1. 在网盘里新建一个文件夹，并生成应用密码。坚果云在“账户信息 → 安全选项 → 添加应用密码”。
2. 在软件里打开“设置 → 同步与数据 → WebDAV 同步”，填写地址（例如 `https://dav.jianguoyun.com/dav/MyTasks`）、用户名和应用密码。
3. 测试连接，然后保存。其他设备填同样的内容。

开启端到端加密后，待办和附件上传前都会加密。每台设备要用同一个口令，口令丢失后无法找回。iOS 只能连接 `https://` 地址。

## AI 接入

1. 在电脑版打开“设置 → 同步与数据 → AI 接入”，打开“允许这台电脑上的 AI 读写待办”。建议同时打开开机自启，软件会在托盘里运行。
2. 点“复制提示词”，发给电脑上的 AI 助手（Claude Code、Codex、Cursor 等），它会自己完成配置。
3. 直接说，例如“帮我加个待办：明天下午3点交报告”。

AI 的改动由软件在本机写入，立即显示，可以按 `Ctrl+Z` 撤销。设置了同步就会同步到其他设备。只接受本机连接，关掉开关后立即失效。

AI 不能自己配置时，手动添加一个 MCP 服务，命令填软件路径，参数填 `--mcp`。软件更新或重装后如果连不上，重开一次对话，或者重新复制提示词。

## 从 Microsoft To Do 导入

电脑版的“设置 → 同步与数据 → 从微软 To Do 迁移”可以选择清单导入，重复导入会自动去重。需要先准备一个客户端 ID：

1. 登录 [Azure Portal](https://portal.azure.com)，进入“Microsoft Entra ID → 应用注册 → 新注册”，账户类型选包含个人 Microsoft 账户的选项，重定向 URI 留空。
2. 在“身份验证”里打开“允许公共客户端流”。
3. 在“API 权限”里添加 Microsoft Graph 的委托权限 `Tasks.Read`。
4. 复制“应用程序（客户端）ID”，填到软件里。

## 数据位置

| 系统 | 目录 |
| --- | --- |
| Windows | `%APPDATA%\com.dolatodo.app` |
| macOS | `~/Library/Application Support/com.dolatodo.app` |
| Linux | `~/.local/share/com.dolatodo.app` |

`todo-data.json` 是全部待办，`attachments` 是附件，`backups` 是最近 21 天的每日备份。密码保存在系统的凭据管理器里，不在这些文件中。

## 开发

需要 Node.js 20 以上、Rust stable，以及 [Tauri 的系统依赖](https://tauri.app/start/prerequisites/)。

```bash
npm install
npm run tauri dev                  # 电脑版
npm test                           # 测试
npm run verify                     # 提交前的全部检查
npm run tauri build                # 生成安装包

npm --prefix apps/mobile install   # 手机版单独安装依赖
npm run mobile:start
```

```text
apps/desktop    电脑版：Tauri 2、React 18，Rust 后端在 src-tauri
apps/mobile     手机版：Expo、React Native
packages/core   共用逻辑：数据模型、存储、同步、加密、中英文文案
packages/assets 应用图标
deploy          软件更新的下载加速服务
scripts         版本号、发版和图标脚本
tests           跨模块测试
```

开发约定和发版步骤见 [AGENTS.md](AGENTS.md)。

## 许可

[MIT](LICENSE)。本项目由 [MacroHard Todo](https://github.com/lei-ctyh/MacroHardTodo) 发展而来，图标来自 [Lucide](https://lucide.dev/)。与 Microsoft 没有关联。
