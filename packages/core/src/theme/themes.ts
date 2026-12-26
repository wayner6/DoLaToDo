import type { MessageKey } from "../i18n";
import type { ListTheme } from "../domain/model";

export interface ListAccentOption {
  id: string;
  hex: string;
  labelKey: MessageKey;
}

/** 14 色精选 Fluent 清单标识色板（与「默认」组成完整 3×5 网格，覆盖全色系且色调协调） */
export const LIST_ACCENT_COLORS: readonly ListAccentOption[] = [
  { id: "blue", hex: "#2564cf", labelKey: "theme.accent.blue" },
  { id: "sky", hex: "#0284c7", labelKey: "theme.accent.sky" },
  { id: "cobalt", hex: "#4f5bd5", labelKey: "theme.accent.cobalt" },
  { id: "indigo", hex: "#7a68c8", labelKey: "theme.accent.indigo" },
  { id: "plum", hex: "#a65d94", labelKey: "theme.accent.plum" },
  { id: "rose", hex: "#c96285", labelKey: "theme.accent.rose" },
  { id: "berry", hex: "#d44b7a", labelKey: "theme.accent.berry" },
  { id: "coral", hex: "#c8564e", labelKey: "theme.accent.coral" },
  { id: "tangerine", hex: "#d46a34", labelKey: "theme.accent.tangerine" },
  { id: "amber", hex: "#c9853b", labelKey: "theme.accent.amber" },
  { id: "olive", hex: "#8c8630", labelKey: "theme.accent.olive" },
  { id: "emerald", hex: "#488a5d", labelKey: "theme.accent.emerald" },
  { id: "teal", hex: "#2f8a7d", labelKey: "theme.accent.teal" },
  { id: "slate", hex: "#697b8c", labelKey: "theme.accent.slate" },
] as const;

function lightenHex(hex: string, amount: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const r = Math.round(((value >> 16) & 255) + (255 - ((value >> 16) & 255)) * amount);
  const g = Math.round(((value >> 8) & 255) + (255 - ((value >> 8) & 255)) * amount);
  const b = Math.round((value & 255) + (255 - (value & 255)) * amount);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

function hexLuminance(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function resolveAccentShade(hex: string, dark: boolean): string {
  if (!dark) return hex;
  return hexLuminance(hex) < 0.52 ? lightenHex(hex, 0.36) : hex;
}

/** 清单在日历看板与侧栏中的标识色；没设置时用系统蓝 */
export function listAccentColor(
  theme: ListTheme | undefined,
  dark = false,
): string {
  if (theme?.accent && HEX_COLOR_RE.test(theme.accent)) {
    return resolveAccentShade(theme.accent, dark);
  }
  return dark ? "#58a6ff" : "#0f6cbd";
}
