# Implement: Background SVG presets integration

> Start only after `python ./.trellis/scripts/task.py start 11-30-background-svg` (status `in_progress`).

## Gate 0 — sanity

- [ ] Confirm the 14 SVGs in `.test-artifacts/themes-svg-incoming/` match preset IDs and pass the audit (1920×1200, no `<image>`, no filters).
- [ ] Confirm `sharp` can be installed (network) or fall back to `@resvg/resvg-js`.

## Step 1 — Assets in place

- [ ] Move `packages/assets/backgrounds/dolatodo-themes.zip` out of the public asset tree (`.test-artifacts/`).
- [ ] Copy the 14 SVGs to `packages/assets/backgrounds/` (keep source zip locally as backup).
- [ ] Verify desktop serving: `curl`/browser can load `/backgrounds/dawn.svg` via `npm run dev`.

Validation: `ls packages/assets/backgrounds/*.svg | wc -l` → 14.

## Step 2 — Export pipeline

- [ ] Add `sharp` to root devDependencies; `npm install`.
- [ ] Add `scripts/gen-backgrounds.mjs` (glob `backgrounds/*.svg`, render 2400×1500 WebP, quality 85).
- [ ] Run `node scripts/gen-backgrounds.mjs`; inspect output size table (target < 400 KB each).
- [ ] Commit `packages/assets/backgrounds/exports/*.webp` with the sources.

Validation: `ls packages/assets/backgrounds/exports/*.webp | wc -l` → 14; rerun script produces identical file sizes.

## Gate 1 — asset review

- [ ] View the exports (contact sheet or file preview) and confirm they match the SVG art (gradients/paths intact, no librsvg artifacts).

## Step 3 — Core metadata

- [ ] `ThemePreset.ext` includes `"svg"`; all presets set `ext: "svg"`.
- [ ] Add `tone: "light" | "dark"` to `ThemePreset` and `THEME_PRESETS`; export `presetTone(id)`.
- [ ] Simplify `presetUrl(id)` to emit `.svg`; remove the mixed jpg/webp map.
- [ ] Add `tests/backgrounds.test.ts` covering ids, file presence, SVG constraints, tone, and `presetUrl`.

Validation: `npx vitest run tests/backgrounds.test.ts`.

## Step 4 — Desktop wiring

- [ ] `MainPane`: set `themeLight` from `presetTone` for preset backgrounds (keep color logic).
- [ ] Run `npm run tauri dev`; apply all 14 presets in light and dark mode; screenshot each.
- [ ] Fix contrast (tone classification or scrim) and re-check.

Validation: desktop `tsc --noEmit`; visual screenshots under `.test-artifacts/`.

## Step 5 — Mobile wiring

- [ ] Point `PRESET_BACKGROUNDS` at `backgrounds/exports/<id>.webp`.
- [ ] Make the scrim tone-aware (light artwork gets a stronger scrim, both palettes).
- [ ] Verify in Expo Go: full-bleed background, picker thumbnails, task rows/QuickAdd readability.

Validation: `npm --prefix apps/mobile run typecheck`; device screenshots.

## Gate 2 — full regression

- [ ] All 14 presets work on desktop + mobile, existing user themes still resolve (ids unchanged).
- [ ] `npx vitest run`, desktop `tsc --noEmit`, `npm run build`, mobile `typecheck`.

## Step 6 — Cleanup

- [ ] Delete the 14 legacy `jpg`/`webp` preset files.
- [ ] Confirm no references remain: `grep -rn "backgrounds/.*\.\(jpg\|webp\)" apps packages --include=*.ts --include=*.tsx`.
- [ ] Confirm `dolatodo-themes.zip` is gone from `packages/assets` and gitignored.

## Step 7 — Spec update

- [ ] Add a "Background assets pipeline" section (source SVG → desktop direct, sharp export → mobile) to `.trellis/spec/frontend/` (new `backgrounds.md` or component guidelines).
- [ ] Document how to add/replace a preset (ids, SVG constraints, export command, tone).

## Step 8 — Commit & finish

- [ ] Commit feature changes and spec docs separately, then run `/trellis:finish-work`.

## Rollback points

- After Step 1: delete SVGs, no code touched.
- After Step 2: delete exports + `sharp`/script.
- After Step 3–5: revert the feature commit; old raster assets remain in git history until Step 6.
- Do Step 6 only after Gate 2 passes.
