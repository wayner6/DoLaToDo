# PRD: Background SVG presets integration

## Goal

Replace the 14 photographic background presets with the generated SVG artwork delivered by the user (`packages/assets/backgrounds/dolatodo-themes.zip`), keeping true vector rendering on desktop and high-resolution raster exports on mobile, without changing preset IDs or user data.

## Requirements

1. **Assets (all 14 preserved)**
   - Preset IDs stay unchanged: `dawn`, `sea`, `forest`, `night`, `desert`, `aurora`, `city`, `bloom`, `alpine`, `autumn`, `lake`, `sakura`, `canyon`, `nebula`.
   - The 14 SVGs are the single source of truth for preset artwork. Keep `viewBox="0 0 1920 1200"` and `preserveAspectRatio="xMidYMid slice"`.
   - The source zip must be moved out of `packages/assets` (Vite serves that directory publicly and would bundle the zip).

2. **Desktop**
   - All 14 presets render from SVG (`/backgrounds/<id>.svg`) with `background-size: cover`.
   - Preset metadata must express the asset extension (`svg`) instead of the current `jpg`/`webp` map.
   - Existing themes (lists and smart views) that reference preset IDs continue to work with no data migration.

3. **Mobile**
   - React Native `ImageBackground` cannot render SVG, so the app consumes WebP exports generated from the same SVGs.
   - Export resolution 2400×1500 (16:10, 2.5× the source), WebP quality ~85. Exports are committed alongside the sources so mobile/CI builds never depend on a generation step.
   - A repeatable script (`scripts/gen-backgrounds.mjs`) regenerates all exports from the SVG sources.
   - The background picker thumbnails and full-bleed backgrounds both use the exports.

4. **Contrast / visual quality**
   - Verify all 14 presets on desktop (light and dark mode) and mobile (scrim) for header text, frosted section pills, QuickAdd, task rows, and empty states.
   - Light-toned artwork must remain readable; add a per-preset tone (`light` / `dark`) or adjust scrim strength where needed. Do not add explanatory hint paragraphs under settings items.

5. **Cleanup and repository hygiene**
   - Remove the 14 legacy `jpg`/`webp` photographic assets after QA passes.
   - No orphan assets, no zip in the public asset tree.
   - Document the asset pipeline so adding/replacing a preset is one documented flow.

## Acceptance Criteria

- [ ] All 14 presets selectable on desktop and render vector-sharp at 1180×780, 150% DPI, and maximized; no contrast regressions in light or dark mode.
- [ ] All 14 presets render on mobile with correct scrim and thumbnails; `npm --prefix apps/mobile run typecheck` passes.
- [ ] `node scripts/gen-backgrounds.mjs` reproduces the committed WebP exports byte-for-byte (or within documented encoder tolerance).
- [ ] A test/check verifies every preset has an SVG source, an exported WebP, and a tone entry.
- [ ] `npx vitest run`, desktop `tsc --noEmit` and `npm run build` succeed.
- [ ] The legacy 14 raster files and the source zip are no longer present in the repository public assets.
- [ ] The background pipeline is documented under `.trellis/spec/frontend/`.

## Constraints

- No new preset IDs, no DB schema change, no migration.
- No runtime SVG rendering on mobile (keep `ImageBackground` + bitmap).
- Keep the settings/theme UI free of explanatory footnote hints.

## Out of scope

- Generating new artwork or changing the visual style.
- iOS/Android native packaging changes.
- Per-device dynamic artwork.
