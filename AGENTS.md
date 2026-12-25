<!-- TRELLIS:START -->
# Trellis Instructions

These instructions are for AI assistants working in this project.

This project is managed by Trellis. The working knowledge you need lives under `.trellis/`:

- `.trellis/workflow.md` — development phases, when to create tasks, skill routing
- `.trellis/spec/` — package- and layer-scoped coding guidelines (read before writing code in a given layer)
- `.trellis/workspace/` — per-developer journals and session traces
- `.trellis/tasks/` — active and archived tasks (PRDs, research, jsonl context)

If a Trellis command is available on your platform (e.g. `/trellis:finish-work`, `/trellis:continue`), prefer it over manual steps. Not every platform exposes every command.

If you're using Codex or another agent-capable tool, additional project-scoped helpers may live in:
- `.agents/skills/` — reusable Trellis skills
- `.codex/agents/` — optional custom subagents

Managed by Trellis. Edits outside this block are preserved; edits inside may be overwritten by a future `trellis update`.

<!-- TRELLIS:END -->

## AI todo maintenance

- 前置条件：先在 App 的 **设置 → WebDAV 多端同步** 启用 WebDAV。桥接只读写远端 `data.json`；未配置时返回 `CONFIG_MISSING` 并给出修复步骤。
- 先读后写：修改前用 `todo tasks --json` / `todo_list_tasks` 获取最新 id 与字段；禁止直接编辑远端 `data.json` 或本地 `todo-data.json`。
- 删除必须先向用户确认：CLI 加 `--yes`，MCP 传 `confirm: true`；不要修改 `settings`、`deviceId`、`lastSyncAt`。
- 创建列表/分组必须先向用户确认：MCP `todo_create_list`/`todo_create_group` 会用 elicitation 询问；CLI 需用户同意后加 `--confirm`。未确认返回 `USER_DECLINED`/`CONFIRMATION_UNSUPPORTED` 且不做任何写入。
- 合并是实体级 last-writer-wins：避免触碰用户正在编辑的任务，批量操作拆小提交。
- 完整配置、命令、MCP 与故障排查见 [docs/mcp-setup.zh-CN.md](docs/mcp-setup.zh-CN.md)（面向用户的快速入门见 [docs/ai-setup.zh-CN.md](docs/ai-setup.zh-CN.md)）。

## Release, Versioning & Hotfix

- 版本号遵循 **SemVer 2.0.0 + Monorepo 统一锁步版本**：统一使用 `npm run bump <semver>` 同步更新 8 处版本号，运行 `cargo check` 同步 `Cargo.lock`、更新 `CHANGELOG.md`，并执行 `npm run check:release -- --tag vX.Y.Z` 与 `npm run verify -- --coverage` 校验通过后再打 tag。
- **禁止覆写或删除已发布的 `v*` tag**；线上发现 Bug 统一发下一个 PATCH 版本（如 `v0.2.1 → v0.2.2`）。
- 若 `master` 上已有暂不发布的新提交，必须走 **Tag Hotfix 流程**（从线上旧 tag 切 `hotfix/vX.Y.Z` 分支修复并打 tag，再回流 `master`；新提交未 push 用 `rebase`，已 push 用 `merge`/`cherry-pick`）。完整规范与命令见 [.trellis/spec/guides/release-and-hotfix-guide.md](.trellis/spec/guides/release-and-hotfix-guide.md)。

## Logging & Testing Standards

- **日志规范**：统一使用 `@dolatodo/core` 的 `createLogger(scope)`、Rust `logging::{info,warn,error}`（自动脱敏并轮转写入 `<app_data_dir>/logs/app.log`）或 `apps/agent-bridge` 的 `stderr` 日志器；严禁记录明文密码/token、严禁污染 MCP `stdout`、严禁对持久化/备份错误使用静默 `.catch(() => {})`。详见 [.trellis/spec/frontend/logging.md](.trellis/spec/frontend/logging.md)。
- **测试与门禁**：新功能与 Bug 修复必须在同一次提交中附带单测或回归测试；`packages/core/src/{domain,sync,logging}` 启用渐进式覆盖率阈值门禁（`npm run test:coverage`），PR / 发版前统一执行 `npm run verify`。详见 [.trellis/spec/frontend/testing.md](.trellis/spec/frontend/testing.md)。
