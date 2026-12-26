<div align="center">
  <img src="packages/assets/logo.png" alt="DoLaToDo" width="84" height="84" />
  <h1>DoLaToDo</h1>
  <p>
    <strong>本地优先、全端同步的毛玻璃现代待办应用</strong><br />
    macOS 风格通透质感 · 极简三入口工作流 · 5 星优先级 · WebDAV 改动即同步 · 悬浮小组件 · AI Agent 接入
  </p>

  <p>
    <a href="README.md">English</a> · <strong>简体中文</strong> · <a href="https://github.com/wayner6/DoLaToDo/releases">下载安装包</a> · <a href="CHANGELOG.md">更新日志</a>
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

> 本项目为独立开源项目，基于 [MacroHard Todo](https://github.com/lei-ctyh/MacroHardTodo)（MIT 许可）深度重构与持续演进，与 Microsoft 无任何关联。界面线性图标采用开源图标库 [Lucide](https://lucide.dev/)（ISC 许可）。

---

## 界面预览

### 桌面端主界面（浅色毛玻璃模式）

极简三入口侧边栏（待办 · 日历 · 优先级）搭配底部归档区（已完成 · 回收站），支持 5 颗星优先级评分、悬浮式快捷添加栏与批量多选操作。

![DoLaToDo 桌面端浅色主界面](docs/screenshots/desktop-todos-light.png)

### 桌面端深色模式

深度适配暗色毛玻璃画布与柔和光影层次，支持 5 种画布氛围色、3 档毛玻璃通透度与 6 种全局强调色自由组合。

![DoLaToDo 桌面端深色主界面](docs/screenshots/desktop-todos-dark.png)

### macOS 风格设置中心

统一采用 macOS 风格分段控件、毛玻璃弹出菜单与圆润药丸开关，支持外观定制、悬浮小组件、通知提醒、本地备份中心与 WebDAV 多端同步。

![DoLaToDo 设置中心](docs/screenshots/desktop-settings-light.png)

---

## 为什么选择 DoLaToDo

**DoLaToDo** 采用 Monorepo 架构，基于 **Tauri v2 + React + Rust**（桌面端）、**Expo / React Native**（移动端）与 **Node CLI + MCP Server**（AI Agent 桥接）构建，致力于带来干净、顺手、真正属于你自己的全端待办体验：

- **本地优先，永不丢数据**：所有待办、附件、自定义背景与每日快照全部保存在本地设备，断网秒开、无账号门槛，支持一键导出/导入本地备份。
- **极简不重复的逻辑**：剔除冗余概念，只保留「待办 / 日历 / 优先级」三大核心视图与「已完成 / 回收站」归档区，桌面端与手机端体验完全统一。
- **全端覆盖 + AI 协同**：共享同一套 TypeScript 领域内核，覆盖 Windows、macOS、Linux、Android、iOS，以及 Claude Code、Cursor 等外部 AI 助手。
- **自主可控的改动即同步**：支持任意 WebDAV 网盘（坚果云 / Nextcloud / 群晖等），修改待办后自动即时同步，并可选开启 MHT1 端到端加密（任务和附件一起加密）。

---

## 下载与安装

前往 [**GitHub Releases**](https://github.com/wayner6/DoLaToDo/releases) 直接下载桌面端与移动端安装包：

| 平台 | 推荐安装包 | 备选产物 / 说明 |
| --- | --- | --- |
| **Windows (x64)** | `*_x64-setup.exe`（NSIS 中文安装向导，无需管理员权限） | `*_windows_x64_portable.zip`（免安装压缩包） |
| **macOS (Apple Silicon)** | `*_aarch64.dmg` | — |
| **macOS (Intel)** | `*_x64.dmg` | — |
| **Linux (x64)** | `*.AppImage`（通用，支持 `.zsync` 增量更新） | `*.deb`（Debian / Ubuntu） |
| **Android** | `*_android.apk`（独立正式包） | 下载后直接安装（允许安装未知来源应用） |
| **iOS** | `*_ios_unsigned.ipa`（未签名 IPA） | 使用 Sideloadly / AltStore 免费 Apple ID 7 天签名侧载 |

> **系统安全拦截与签名提示**：开源项目暂未购买商业代码签名证书。
> - **Windows**：首次运行若弹出 SmartScreen「Windows 已保护你的电脑」，点击 **「更多信息」→「仍要运行」** 即可。后续升级支持应用内一键下载并自动静默覆盖更新。
> - **macOS**：若提示「无法验证开发者」，请前往 **「系统设置 → 隐私与安全性」** 点击 **「仍要打开」**。
> - **iOS 侧载安装**：使用免费 Apple ID 通过 Sideloadly / AltStore 安装、7 天无损续签与后台同步说明见 [**iOS 侧载安装指南**](docs/ios-sideload.zh-CN.md)。
> - 所有正式版产物均由 GitHub Actions 公开源码自动构建，可在 Release 附件中查看 `SHA256SUMS.txt` 校验文件完整性。

---

## 核心功能

### 极简视图、5 星优先级与效率工具
- **极简三入口 + 归档区**：
  - **☀️ 待办**：默认首页与唯一添加入口；支持默认「未分类」列表、无限自定义列表、可折叠分组（双端拖拽排序）与开头 emoji 自动图标。
  - **🗓️ 日历**：月视图 / 周时间轴 / 连续列表，内置中国农历、法定节假日与调休角标，桌面端支持拖拽改期。
  - **⭐ 优先级**：支持 **0–5 颗星** 自由打星，自动按 5★→1★ 排序，重要事项一目了然。
  - **☑️ 已完成 & 🗑️ 回收站**：独立归档已完成记录；删除的待办进入回收站保留 30 天，支持随时一键恢复或彻底清空。
- **批量多选操作（桌面端）**：点击顶部「批量管理」即可多选待办，悬浮操作条支持一键全选、批量完成、批量调星、批量移动列表或删除。
- **完整待办属性**：子步骤（进度显示、拖拽调序、提升为独立待办）、截止日期与具体时间、多自定义提醒、重复规则（每天 / 工作日 / **中国法定工作日含调休补班** / 每周 / 每月 / 每年 / 自定义间隔）、标签、本地附件与 Markdown 备注。

### macOS 毛玻璃外观与悬浮小组件
- **通透毛玻璃视觉系统**：支持浅色 / 深色 / 跟随系统主题，内置 5 种画布氛围色、3 档毛玻璃通透度、6 种全局强调色、字号与列表密度调节，以及 14 套原创矢量壁纸与自定义背景图。
- **悬浮小组件（Desktop & Android）**：桌面端支持独立悬浮窗，可切换「普通窗口 / 置顶悬浮 / 贴在桌面底层」，支持透明度调节（全透明自动反色确保清晰可读）、迷你月历与托盘一键显隐；Android 同步支持桌面小组件。
- **双语国际化与平滑交互**：内置简体中文 / English 双语切换，提供完成提示音与移动端触觉震动反馈。

### 数据主权、多端同步与自动更新
- **本地备份中心**：桌面端自动保留最近 21 天每日快照，可在 **设置 → 同步与数据** 中一键恢复任意历史快照，并支持手动导出/导入本地 JSON 与 CSV 备份。
- **WebDAV 改动即同步**：原生支持坚果云、Nextcloud、群晖等任意 WebDAV 服务，修改待办后自动即时触发同步；采用实体级时间戳合并（`updatedAt` + 设备 ID 决胜）、删除墓碑、`If-Match` 冲突重试，支持可选 **MHT1 端到端加密**（任务和附件一起加密）与移动端后台定时同步。
- **内置加速源 & 自动更新**：应用内检查更新时自动选用最快的下载源并强制校验 SHA-256 指纹；Windows 端支持后台静默更新并自动重启。
- **Microsoft To Do 一键迁移**：基于 Microsoft Graph 设备码只读授权，支持多清单预览勾选与重复导入自动去重。
- **AI Agent 桥接（CLI / MCP）**：通过 MCP 或 `todo` CLI 经 WebDAV 接入 Claude Code、Cursor 或云端 Agent；详细教程见 [**AI 接入入门**](docs/ai-setup.zh-CN.md) 与 [**MCP 完整配置**](docs/mcp-setup.zh-CN.md)。

---

## 快捷键速查（桌面端）

| 快捷键 | 作用域 | 功能 |
| --- | --- | --- |
| `Ctrl + Alt + T` | 全局（最小化到托盘也生效） | 唤起窗口并聚焦快速添加栏 |
| `Ctrl + Alt + W` | 全局 | 显示或隐藏桌面小组件 |
| `Ctrl + N` | 主窗口 | 聚焦快速添加栏 |
| `Ctrl + F` | 主窗口 | 搜索全部列表和已完成 |
| `↑` / `↓` | 任务列表 | 在任务之间移动 |
| `Enter` | 当前任务 | 打开或关闭详情 |
| `空格` | 当前待办 | 标记已完成 / 未完成 |
| `Ctrl + D` | 当前或选中的待办 | 标记已完成 / 未完成 |
| `Ctrl + Z` | 主窗口 | 撤销上一次完成、删除、移动或改期 |
| `Ctrl + B` | 主窗口 | 收起或展开侧栏 |
| `Ctrl + ,` | 主窗口 | 打开设置 |
| `Delete` | 选中待办或右键菜单中 | 移入回收站（按设置触发确认） |
| `Enter` | 各类行内输入 | 提交新建或重命名 |
| `Esc` | 弹窗 / 详情 / 编辑态 | 依次关闭弹窗、详情面板或取消编辑 |

---

## 数据存储位置（桌面端）

应用完全使用本地文件存储（卸载或覆盖升级不会删除你的数据；内部目录名保留原兼容路径以保障老版本无痛升级）：

| 平台 | 默认数据目录 |
| --- | --- |
| **Windows** | `%APPDATA%\com.dolatodo.app\` |
| **macOS** | `~/Library/Application Support/com.dolatodo.app/` |
| **Linux** | `~/.local/share/com.dolatodo.app/` |

目录内容：
- `todo-data.json`：主数据文件
- `backups/todo-YYYY-MM-DD.json`：最近 21 天的每日自动备份
- `attachments/`：本地附件、自定义头像与背景图
- `logs/app.log`：脱敏轮转运行日志（以及异常启动时的 `startup.log`）

---

## WebDAV 同步配置（以坚果云为例）

1. 在坚果云中新建同步目录（例如 `MyTasks`）。
2. 登录坚果云网页版 → **账户信息 → 安全选项 → 添加应用密码**。
3. 在应用内打开 **设置 → 同步与数据 → WebDAV 多端同步**，选择「坚果云」预设：
   - **地址**：`https://dav.jianguoyun.com/dav/MyTasks`
   - **用户名**：坚果云登录邮箱
   - **密码**：上一步生成的应用密码
4. 点击 **「测试连接」** 通过后点击 **「保存并同步」**（同步时会自动创建 `DoLaToDo/data.json`，此后任意改动均会自动即时同步）。

---

## 从 Microsoft To Do 迁移

桌面端内置 **4 步可视化迁移向导**（**设置 → 同步与数据 → 从微软 To Do 迁移**），无需手动重新录入，即可把原有 Microsoft To Do 中的清单与待办完整迁到本地。

### 配置与迁移步骤（一次性获取 Microsoft Entra 客户端 ID）

1. 登录 [Azure Portal](https://portal.azure.com) → **Microsoft Entra ID → 应用注册 → 新注册**。
2. 名称随意；受支持的账户类型选 **「仅个人 Microsoft 账户」** 或 **「任何组织目录 + 个人账户」**，重定向 URI 留空，点击 **注册**。
3. 复制生成的 **应用程序（客户端）ID**。
4. 进入左侧 **身份验证** → 开启 **允许公共客户端流** → 保存。
5. 进入左侧 **API 权限** → 添加权限 → **Microsoft Graph → 委托的权限** → 勾选 `Tasks.Read` → 添加。
6. 回到桌面端 **设置 → 同步与数据 → 从微软 To Do 迁移**，粘贴客户端 ID，按引导完成浏览器设备码授权、勾选要导入的清单并确认导入即可。

---

## AI Agent 快速接入（MCP & CLI）

无需拉取源码，复制一段配置即可让 Claude Code、Cursor 或云端 Agent 经 WebDAV 协同维护你的待办（请先在应用内开启 **WebDAV 多端同步**，也可在 **设置 → 同步与数据 → AI Agent 接入** 中直接复制脱敏配置，桌面版自带所需脚本）：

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
<summary>独立 <code>todo</code> CLI 命令行快速上手</summary>

```bash
npm install -g https://github.com/wayner6/DoLaToDo/releases/latest/download/dolatodo-mcp.tgz

export TODO_WEBDAV_URL='https://dav.jianguoyun.com/dav/Todo'
export TODO_WEBDAV_USER='you@example.com'
export TODO_WEBDAV_PASSWORD='<YOUR_WEBDAV_APP_PASSWORD>'

todo tasks --json
todo add "评审 Q4 路线图" --due tomorrow --importance high
todo add "给家里打电话" --remind-in 30m
```

</details>

> 删除待办、新建列表或分组均内置确认机制以防 AI 误操作。零门槛图文教程见 [**AI 接入入门指南**](docs/ai-setup.zh-CN.md)，HTTP MCP 模式、提醒调度与全部工具参考见 [**MCP 完整配置与参考**](docs/mcp-setup.zh-CN.md)。

---

## 本地开发与构建

### 环境要求

- **Node.js** 20+
- **Rust** stable 工具链（桌面端 Tauri 构建需要）
- **Windows**：Visual Studio Build Tools（C++ 桌面开发工作负载 + Windows SDK）与 WebView2（Windows 11 已自带）
- **macOS**：Xcode Command Line Tools
- **Linux (Ubuntu/Debian)**：`libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf libsecret-1-dev`

### 常用命令

```bash
# 安装根工作区依赖（core / desktop / agent-bridge）
npm install

# 启动桌面端本地开发（Vite HMR + Tauri 窗口）
npm run tauri dev

# 一次性运行全仓单测（Vitest projects：core / desktop / assets / agent-bridge）
npm test

# 全端类型检查（core 隔离 / 桌面端 / agent-bridge / 移动端）
npx tsc --noEmit -p packages/core/tsconfig.json
npx tsc --noEmit
npm run agent:typecheck
npm run mobile:typecheck

# 构建桌面安装包 / AI Agent 桥接产物
npm run tauri build
npm run agent:build

# 安装并启动移动端开发服务（独立 node_modules）
npm --prefix apps/mobile install
npm run mobile:start

# 一键执行与 CI 对齐的全量质量门禁（版本校验 + 全端类型检查 + 覆盖率单测 + 构建 + Rust 检查）
npm run verify -- --coverage

# 统一升级版本号（同步所有 package.json / tauri.conf.json / Cargo.toml / app.config.ts）
npm run bump 0.6.0
```

### 目录结构

```text
DoLaToDo/
├── tsconfig.base.json           跨包共享 TypeScript 严格基线配置
├── vitest.config.ts             Vitest projects 统一编排 core / desktop / assets / agent-bridge
├── packages/
│   ├── core/                    @dolatodo/core — 跨端纯 TS 领域内核
│   │   ├── src/{domain,store,sync,theme,i18n}/
│   │   └── tests/               核心单元测试
│   └── assets/                  应用主 Logo（logo.png）与双源壁纸 backgrounds/{desktop,mobile,exports}
├── apps/
│   ├── desktop/                 @dolatodo/desktop — Tauri v2 + React 18 + Vite
│   │   ├── src/{adapter,hooks,store,sync,theme,utils,components/{layout,task,dialogs,settings,ui}}/
│   │   ├── tests/               桌面端 Store 单元测试
│   │   └── src-tauri/           Rust 后端（本地存储、系统钥匙串、WebDAV、Graph、托盘、角标、自动更新）
│   ├── mobile/                  @dolatodo/mobile — Expo SDK 58 + React 19（Android & iOS）
│   │   ├── app/                 Expo Router 文件路由页面
│   │   └── src/{adapter,components,hooks,notifications,store,sync,theme,utils}/
│   └── agent-bridge/            dolatodo-mcp — CLI（todo）与 MCP 服务器（dolatodo-mcp / todo-mcp）
│       ├── src/                 WebDAV 传输、待办变更、提醒调度、CLI 与 MCP 实现
│       └── tests/               Agent Bridge 单元测试
├── tests/                       跨包背景资产管道测试
├── docs/                        用户教程（ai-setup、mcp-setup、ios-sideload）与界面截图
└── scripts/                     版本同步、移动图标与壁纸生成脚本
```

---

## 许可证与致谢

- 代码遵循 [MIT License](LICENSE) 开源。
- 界面图标：[Lucide](https://lucide.dev/)（ISC License）。
- 致谢上游开源项目 [MacroHard Todo](https://github.com/lei-ctyh/MacroHardTodo)。
