# 开发说明

给在这个仓库里工作的开发者和 AI 助手。用户说明见 [README.md](README.md)。

## 检查

`npm run verify -- --coverage` 会跑完全部检查，与 CI 一致。单独运行：

```bash
npx tsc --noEmit -p packages/core/tsconfig.json
npx tsc --noEmit
npm run mobile:typecheck
npm test
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --lib
```

- 新功能和修复要在同一次提交里带测试。时间相关的测试用假时钟，不访问真实网络和用户数据目录。
- 界面改动用 `npm run tauri dev` 看；只看界面可以用 `npm run dev` 加浏览器。
- Windows 开发模式下系统不显示通知，要装上安装包才能测。

## 结构

- `packages/core` 是纯 TypeScript，不能使用 React、Tauri、`window` 等平台接口。各应用只从 `@dolatodo/core` 引入。
- 平台能力都通过 `PlatformAdapter`：电脑版 `apps/desktop/src/adapter/`，手机版 `apps/mobile/src/adapter/`。组件里不直接调用 `invoke`。
- `apps/mobile` 有自己的 `node_modules`（React 19），不要并入根目录的 workspaces（React 18）。
- `apps/mobile/android` 和 `ios` 由 `expo prebuild` 生成，不手改；原生改动写在 `app.config.ts`、`plugins/` 和 `modules/`（Expo 自动接入的原生模块）。
- `apps/mobile/index.js` 必须先引入 `expo-router/entry`，再引入 `src/sync/backgroundSync`，后台同步才会注册。

## 数据和同步

- 所有持久化改动都走 store 的 `commit`，不原地修改对象；每次改实体都要更新 `updatedAt` 和 `updatedBy`。
- 改 `order` 时另外更新 `orderUpdatedAt`，否则设备之间会反复上传。改动合并逻辑后必须跑 `sync-fuzz.test.ts`。
- 删除是软删除。彻底删除用 `scrubPurgedTask` 清空内容；30 天自动清理不刷新 `updatedAt`，否则会盖掉其他设备较晚的恢复操作。
- 新增持久化字段要同时处理 `normalizeDb` 和 `mergeDB`。
- 完成待办统一走 `completeTaskInDb`，重复任务由它生成下一次。
- 可撤销的操作用 `undoable(label, run)` 包起来。
- `db.settings` 只存在本机，不上传。密码和口令只存系统凭据库，不能放进 `DB`、`localStorage` 或日志。
- 加密状态只能通过 `syncWithEncryption` 改变。改动加密格式时，`tests/crypto-golden.test.ts` 和 Rust 的 `crypto::tests` 必须都通过。

## AI 接入

agent 启动 `dolatodo --mcp`，经 `127.0.0.1` 连到正在运行的软件，由界面进程里的 MCP 服务处理：

```text
agent ⇄ dolatodo --mcp（agent/pipe.rs）⇄ 软件（agent/mod.rs）⇄ 主窗口（apps/desktop/src/agent）→ store.applyAgentChange
```

- 软件是 `todo-data.json` 唯一的写入者。AI 助手不能直接改这个文件或网盘上的 `data.json`。
- 数据目录里的 `agent.json` 存在就表示开关已打开，里面的令牌每次启动都会更换，不能写进日志。
- 写入必须走 `applyAgentChange`，保存完成后才回复。
- `--mcp` 模式的 `stdout` 只能写 MCP 消息。
- 默认行为与界面一致：有具体时间就准时提醒；删除、新建列表和分组要用户确认。

## 桌面端

- 主窗口是唯一写数据的窗口，小组件通过事件把操作交给它。
- 创建和管理窗口的 Tauri 命令必须是 `async fn`，否则 Windows 上新窗口会一直空白。
- `setup()` 里的快捷键、托盘等可选功能失败时只记日志，不能用 `?` 返回错误，否则软件会直接退出。
- 右键菜单和弹出层用 `createPortal` 放到 `document.body`，否则会被带 `transform` 的父元素影响位置。
- 中文正文用 400 字重，标题用 600，不用 500（微软雅黑没有这个字重）。

## 文案和日志

- 界面文字同时写进 `packages/core/src/i18n/zh-CN.ts` 和 `en.ts`；Rust 里用 `crate::msg(zh, en)`。
- 设置项的名称要能自己说清楚，不另加说明段落。
- 不使用微软的图标、图片和名称。
- 日志用 `createLogger(scope)` 或 Rust `logging::{info,warn,error}`，会自动脱敏。保存和备份出错时不能静默忽略。

## 发版

1. `npm run bump X.Y.Z`，再运行 `cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml` 更新 `Cargo.lock`。
2. 在 `CHANGELOG.md` 写好这一版的内容，它会成为发布说明。
3. `npm run verify -- --coverage` 和 `npm run check:release -- --tag vX.Y.Z` 都通过后提交，打 tag `vX.Y.Z` 并推送。

GitHub Actions 会构建、签名并发布，再把安装包复制到 Gitee。复制很慢，可能要一小时；失败时用 “Publish to Gitee” 填 tag 重跑。macOS 任务分配不到机器会显示 cancelled，重跑即可。

- Gitee 把最后修改的发行版当作最新版，软件的更新检查也用这个结果。改过旧版本的说明，或给旧 tag 重跑上传后，要再修改并保存一次最新版。
- 已发布的 `v*` tag 不能覆盖或删除，有问题就发下一个补丁版本。
- `master` 上有暂不发布的提交时，从上一个 tag 建 `hotfix/vX.Y.Z` 分支修复并发布，再合回 `master`。
- 发布前要在手机上试用，可以用 “Mobile Release” 单独构建安装包，不会公开发布。

### 签名

更新文件由 `SHA256SUMS.txt.minisig` 签名，Android 安装包用固定证书签名。公开部分在 `apps/desktop/src-tauri/update-public-key.txt` 和 `apps/mobile/release-cert-sha256.txt`，不能清空，否则已安装的软件无法更新。

私钥在用户自己的 `DoLaToDo-Keys` 文件夹和 GitHub Secrets 里，不能提交，也不能交给 AI 助手。双击 `scripts/setup-release.cmd` 可以更换过期的 Gitee 令牌，已有密钥会沿用。更换更新密钥时，要先用旧密钥发布一个内置新公钥的版本；Android 证书不能更换。

`deploy/update-proxy` 是部署在 Vercel 的下载加速服务，对应 `packages/core/src/sync/updater.ts` 里的默认加速地址。
