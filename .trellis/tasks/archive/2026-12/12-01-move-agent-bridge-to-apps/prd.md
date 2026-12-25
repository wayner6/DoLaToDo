# PRD: Move the agent bridge to apps/agent-bridge

## Goal

Relocate `tools/todo-agent` to `apps/agent-bridge` so the deployable AI client/service lives under `apps/` alongside the other runnable deliverables. No runtime behavior change.

## Requirements

- Move all tracked files with `git mv`; keep the package name `@dolatodo/agent` and both bins (`todo`, `todo-mcp`).
- Root `package.json` workspaces: use explicit `apps/desktop` + `apps/agent-bridge`; remove `tools/*`. Do not use `apps/*` because `apps/mobile` is intentionally outside the root workspace.
- Refresh `package-lock.json` with a root `npm install`; verify the workspace symlink and both bins.
- Update live references:
  - `docs/ai-agent-bridge.md`
  - `.trellis/spec/frontend/state-management.md`
  - `.claude/skills/todo-maintenance/SKILL.md`
  - `AGENTS.md` if it contains a path
  - root scripts if convenient (`agent:build` / `agent:test` / `agent:typecheck`)
- Remove the now-empty `tools/` directory.
- Do not rewrite archived task histories.

## Acceptance criteria

- [ ] `apps/agent-bridge` contains the package, source, tests, scripts and config.
- [ ] `npm --prefix apps/agent-bridge run typecheck`, `test`, `build` pass.
- [ ] `node apps/agent-bridge/dist/cli.js --help` and `node apps/agent-bridge/dist/mcp.js --help` exit 0.
- [ ] `npx vitest run` passes and picks up the moved tests.
- [ ] `node_modules/.bin/todo` and `node_modules/.bin/todo-mcp` exist after `npm install`.
- [ ] No live (non-archive, non-node_modules, non-dist) references to `tools/todo-agent` remain.
- [ ] No changes under `packages/core`, `apps/desktop`, `apps/mobile`.

## Out of scope

- Splitting the package into agent-core/cli/mcp packages.
- Rewriting archived Trellis task paths.
- Runtime or API changes.
