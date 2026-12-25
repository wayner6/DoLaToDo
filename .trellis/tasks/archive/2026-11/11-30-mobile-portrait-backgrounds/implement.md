# Implement: Mobile portrait background presets

> Start only after `python ./.trellis/scripts/task.py start 11-30-mobile-portrait-backgrounds`.

## Step 1 — Assets

- [ ] Move `packages/dolatodo-themes-mobile.zip` to `.test-artifacts/`.
- [ ] Copy the 14 portrait SVGs to `packages/assets/backgrounds/mobile/`.
- [ ] Verify: 14 files, `viewBox="0 0 1080 1920"`, no `<image>`/`<filter>`.

## Step 2 — Generation script

- [ ] Update `scripts/gen-backgrounds.mjs`: source = `backgrounds/mobile/*.svg`, target = 1800×3200, density = `72 * 1800 / 1080`, quality 85, max size 500 KB.
- [ ] Run `node scripts/gen-backgrounds.mjs`.
- [ ] Verify outputs are 1800×3200 WebP and sizes are reasonable (< 500 KB each).

## Step 3 — Tests

- [ ] Update `tests/backgrounds.test.ts`:
  - desktop source `backgrounds/<id>.svg` → viewBox 1920×1200
  - mobile source `backgrounds/mobile/<id>.svg` → viewBox 1080×1920
  - both have no `<image>`/`<filter>`
  - `exports/<id>.webp` exists and has a RIFF/WEBP header
- [ ] Run `npx vitest run tests/backgrounds.test.ts`.

## Gate — visual QA

- [ ] Generate a portrait contact sheet from `exports/*.webp` at phone aspect (e.g. 1080×1920 thumbs).
- [ ] Confirm dawn's sun, night's moon, city skyline, etc. are visible and not near the edges.
- [ ] Confirm desktop still renders the landscape sources (spot-check 2–3 presets).

## Step 4 — Spec

- [ ] Update `.trellis/spec/frontend/backgrounds.md`: dual-source layout (`<id>.svg` landscape for desktop, `mobile/<id>.svg` portrait for mobile), export size, generation command.

## Step 5 — Validation & commit

- [ ] `npx vitest run`, desktop `tsc --noEmit`, mobile `typecheck`.
- [ ] `npm --prefix apps/mobile run typecheck`; bundle check via `npx expo export` if assets changed.
- [ ] Commit feature + spec separately; run `/trellis:finish-work`.

## Rollback

- Revert the commit; desktop landscape assets are untouched. Delete `backgrounds/mobile/` and regenerate exports from the landscape sources if needed.
