## Summary

<!-- Describe what changed and why. -->

## Verification

- [ ] `npm run check:release` passes (version manifests, `Cargo.lock`, and `CHANGELOG.md` consistent)
- [ ] TypeScript checks pass (`packages/core`, desktop/root, `agent-bridge`, `mobile`)
- [ ] `npm test` passes (new logic or bug fixes include unit/integration/regression tests)
- [ ] Rust checks pass (`cargo fmt --check`, `cargo check`, `cargo test --lib` when Rust changed)

## Engineering Standards

- [ ] Logging uses `@dolatodo/core` (`createLogger`) or Rust `logging::{info,warn,error}` — no raw secrets/credentials/tokens in logs, no `stdout` logging in `apps/agent-bridge`
- [ ] New persisted fields handled in `normalizeDb` and `mergeDB`
- [ ] Any MHT1 encryption change passes `tests/crypto-golden.test.ts` and Rust `crypto::tests`
- [ ] New user-facing copy localized in both `zh-CN` and `en`
