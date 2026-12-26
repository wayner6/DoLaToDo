
export {
  THEME_PRESETS,
  parseGradientStops,
  resolveThemeBackgroundWith,
  smartTheme,
  smartThemeKey,
  themeAccent,
  themeFallback,
  type ThemePreset,
} from "@dolatodo/core";

const BASE_URL = import.meta.env.BASE_URL || "/";

export function assetUrl(relPath: string): string {
  return `${BASE_URL}${relPath.replace(/^\/+/, "")}`;
}
