import {
  resolveThemeBackgroundWith,
  type ListTheme,
} from "@dolatodo/core";
import { api } from "../adapter/api";

export {
  MYDAY_THEME_KEY,
  THEME_PRESETS,
  myDayTheme,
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

export function presetUrl(id: string): string {
  return assetUrl(`backgrounds/${id}.svg`);
}

export async function resolveThemeBackground(
  theme: ListTheme | undefined,
  ensure: (relPath: string) => Promise<boolean>,
): Promise<string | undefined> {
  if (theme?.preset) return presetUrl(theme.preset);
  return resolveThemeBackgroundWith(theme, ensure, (relPath) =>
    api.attachmentRead(relPath),
  );
}
