# Replace App Logo with Final SVG Artwork

## Goal

使用用户提供的最终版矢量图（`C:\Users\zhanglei\Downloads\gemini-svg.svg`，深蓝短臂 + 亮蓝渐变长臂 + 折痕阴影的锐角折带对勾）完全按原样替换 DoLaToDo 全端 Logo 与应用图标（共享资产、桌面端 Tauri 全套图标、移动端 Expo 图标与启动图）。

## Confirmed Facts & Constraints

- 源矢量图：`C:\Users\zhanglei\Downloads\gemini-svg.svg`（`viewBox="0 0 400 316"`，透明背景，双线性渐变折带对勾，无圆角、无底板）；用户确认**完全按原样**使用，不改造型、不加圆角或额外背景。
- 当前仓库 Logo 与图标清单：
  - `packages/assets/logo.png`（当前 `256x256`, `alpha=true`）：供 `README.md`、`README.zh-CN.md`、桌面端 `/logo.png`（`vite.config.ts` 白名单）及移动端 `APP_LOGO` 共用。
  - `apps/desktop/src-tauri/icons/`：含 `32x32.png`、`64x64.png`、`128x128.png`、`128x128@2x.png`、`icon.png`、`icon.ico`、`icon.icns`、`Square*Logo.png`、`StoreLogo.png`；**不得保留** `android/` 与 `ios/` 目录（移动端由 Expo 独立管理）。
  - `apps/mobile/assets/`：含 `icon.png`（1024×1024 不透明白底）、`adaptive-icon.png`（1024×1024 透明底安全区）、`splash-icon.png`（1024×1024 透明底），由 `scripts/gen-mobile-icons.mjs` 从 `apps/desktop/src-tauri/icons/icon.png` 生成。
- `.trellis/spec/frontend/quality-guidelines.md:34` 要求图标资产必须为原创/开源资产，不得包含微软商标素材；本次使用的是用户提供的原创矢量图。

## Requirements

1. **保存矢量源文件**：将 `C:\Users\zhanglei\Downloads\gemini-svg.svg` 原样保存至 `packages/assets/logo.svg`（方便后续溯源与高分导出，且因 `apps/desktop/vite.config.ts` 使用白名单插件，不会意外打入桌面端 `dist/`）。
2. **构图与位置对齐（参考用户上传图）**：
   - 参考图实测占位为水平宽约 `96%`、水平居中 `cx ≈ 50%`、视觉垂直居中偏上 `cy ≈ 48.5%`（补偿对勾底角视觉重心）；
   - 在方形画布中将 `400×316` 的 `gemini-svg.svg` 等比缩放到画布宽度的 **94%**（左右仅留约 3% 抗锯齿余量，确保 32×32 小图标尖角不被裁切且视觉饱满度贴合参考图），水平居中 `cx = 50%`、视觉垂直居中 `cy = 48.8%`，完全保留原 SVG 锐角折带与透明背景。
3. **生成共享 Logo (`packages/assets/logo.png`)**：按上述定位从矢量源高密度栅格化为 `256x256` 透明正方形 PNG。
4. **重新生成桌面端全套图标 (`apps/desktop/src-tauri/icons/`)**：
   - 按上述定位从矢量源渲染 `1024x1024` 透明正方形高清母图，使用 `npm run tauri icon` 生成全套 PNG、`.ico`、`.icns` 及 Windows Store Logo；
   - 删除 `tauri icon` 自动附带生成的 `apps/desktop/src-tauri/icons/android/` 与 `ios/` 目录；
   - 确保 `apps/desktop/src-tauri/icons/icon.png` 为高清方形透明 PNG（至少 512×512 或 1024×1024），供 `scripts/gen-mobile-icons.mjs` 无损缩放使用。
5. **重新生成移动端图标与启动图 (`apps/mobile/assets/`)**：运行 `node scripts/gen-mobile-icons.mjs` 更新 `icon.png`、`adaptive-icon.png`、`splash-icon.png`。
6. **视觉与构建验证**：通过图像读取逐一核验生成的共享 Logo、桌面图标、移动端图标及启动图无裁切/锯齿/透明通道错误，并验证桌面端构建产物与测试全绿。

## Out of Scope

- 不修改原 SVG 的几何形状、圆角、阴影或配色。
- 不改动 `apps/desktop/src`、`apps/mobile/src` 或 `packages/core` 的业务逻辑代码。
- 不修改任何主题壁纸（`packages/assets/backgrounds/`）。

## Acceptance Criteria

- [ ] `packages/assets/logo.svg` 与用户提供的 `gemini-svg.svg` 内容一致。
- [ ] `packages/assets/logo.png` 为 `256x256` 透明正方形 PNG，居中完整呈现新 Logo。
- [ ] `apps/desktop/src-tauri/icons/` 下的 `32x32.png`、`64x64.png`、`128x128.png`、`128x128@2x.png`、`icon.png`、`icon.ico`、`icon.icns`、`Square*.png`、`StoreLogo.png` 均已更新，且不存在 `android/` 与 `ios/` 子目录。
- [ ] `apps/mobile/assets/{icon,adaptive-icon,splash-icon}.png` 已通过 `node scripts/gen-mobile-icons.mjs` 重新生成，尺寸均为 `1024x1024`（`icon.png` 不透明白底，其余两张透明底）。
- [ ] 视觉检查确认生成图像居中、清晰、无裁切；`npm test`、`npm run build`、`cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml` 全部通过，且 `apps/desktop/dist/logo.png` 已同步更新且不含 `logo.svg`。
