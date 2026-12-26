import { t, type Locale, type MessageKey } from "../i18n";
import type { DB, ListTheme, SmartViewId } from "../domain/model";

export interface ThemePreset {
  id: string;
  name: string;
  labelKey: MessageKey;
  ext?: "jpg" | "webp" | "svg";
  /** 背景图的明暗基调，用于桌面文字配色与移动端 scrim 强度 */
  tone: "light" | "dark";
  /** 该预置壁纸的主色调（hex），用于日历看板与侧栏清单色条推导 */
  accent: string;
}

export interface ListAccentOption {
  id: string;
  hex: string;
  labelKey: MessageKey;
}

/** 独立于背景主题的 14 色精选 Fluent 清单标识色板（与「默认」组成完整 3×5 网格，覆盖全色系且色调协调） */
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

export const THEME_PRESETS: ThemePreset[] = [
  { id: "dawn", name: "破晓", labelKey: "theme.preset.dawn", ext: "svg", tone: "dark", accent: "#d97742" },
  { id: "sea", name: "海面", labelKey: "theme.preset.sea", ext: "svg", tone: "light", accent: "#0e7490" },
  { id: "forest", name: "森林", labelKey: "theme.preset.forest", ext: "svg", tone: "light", accent: "#2d7a4f" },
  { id: "night", name: "星夜", labelKey: "theme.preset.night", ext: "svg", tone: "dark", accent: "#4f5bd5" },
  { id: "desert", name: "沙丘", labelKey: "theme.preset.desert", ext: "svg", tone: "light", accent: "#c97b36" },
  { id: "aurora", name: "极光", labelKey: "theme.preset.aurora", ext: "svg", tone: "dark", accent: "#0d9488" },
  { id: "city", name: "城市", labelKey: "theme.preset.city", ext: "svg", tone: "light", accent: "#475569" },
  { id: "bloom", name: "花园", labelKey: "theme.preset.bloom", ext: "svg", tone: "light", accent: "#c2396a" },
  { id: "alpine", name: "雪山", labelKey: "theme.preset.alpine", ext: "svg", tone: "light", accent: "#2563eb" },
  { id: "autumn", name: "秋林", labelKey: "theme.preset.autumn", ext: "svg", tone: "light", accent: "#c2571a" },
  { id: "lake", name: "湖光", labelKey: "theme.preset.lake", ext: "svg", tone: "light", accent: "#0284c7" },
  { id: "sakura", name: "樱暮", labelKey: "theme.preset.sakura", ext: "svg", tone: "dark", accent: "#d65a8a" },
  { id: "canyon", name: "峡谷", labelKey: "theme.preset.canyon", ext: "svg", tone: "dark", accent: "#b45309" },
  { id: "nebula", name: "星云", labelKey: "theme.preset.nebula", ext: "svg", tone: "dark", accent: "#7c3aed" },
];

export function themePresetName(preset: ThemePreset, locale?: Locale): string {
  return t(preset.labelKey, undefined, locale);
}

/** 预置背景的明暗基调；未知 id 按深色处理（与旧照片主题的文字配色一致） */
export function presetTone(id: string): "light" | "dark" {
  return THEME_PRESETS.find((preset) => preset.id === id)?.tone ?? "dark";
}

export function presetUrl(id: string): string {
  return `/backgrounds/${id}.svg`;
}

/** 智能视图主题在 db.shared 中的键 */
export function smartThemeKey(id: SmartViewId): string {
  return `theme:${id}`;
}

export function smartTheme(db: DB, id: SmartViewId): ListTheme | undefined {
  return (db.shared[smartThemeKey(id)]?.value ?? undefined) as ListTheme | undefined;
}

function darkenHex(hex: string, amount: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const r = Math.round(((value >> 16) & 255) * (1 - amount));
  const g = Math.round(((value >> 8) & 255) * (1 - amount));
  const b = Math.round((value & 255) * (1 - amount));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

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

/**
 * 主题强调色（星标、已完成勾选圆点、添加步骤等）：
 * 浅色模式取颜色主题最深色标 / 图片主题中性灰 `#687681`；
 * 深色模式自动提亮低亮度色标，图片主题对应提亮为中性浅灰蓝 `#94a1ac`（不回退成默认亮蓝）。
 */
export function themeAccent(
  theme: ListTheme | undefined,
): { base: string; hover: string; darkBase: string; darkHover: string } | undefined {
  if (!theme) return undefined;
  let base: string | undefined;
  let darkBase: string | undefined;
  if (theme.color) {
    const stops = theme.color.match(/#[0-9a-fA-F]{6}/g);
    base = stops?.length ? stops[stops.length - 1] : undefined;
    if (base) {
      darkBase = hexLuminance(base) < 0.52 ? lightenHex(base, 0.36) : base;
    }
  } else if (theme.preset || theme.image) {
    base = "#687681";
    darkBase = "#94a1ac";
  }
  if (!base || !darkBase) return undefined;
  return {
    base,
    hover: darkenHex(base, 0.14),
    darkBase,
    darkHover: lightenHex(darkBase, 0.12),
  };
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function resolveAccentShade(hex: string, dark: boolean): string {
  if (!dark) return hex;
  return hexLuminance(hex) < 0.52 ? lightenHex(hex, 0.36) : hex;
}

/**
 * 清单在日历看板与侧栏中的标识色：
 * 1. 优先使用显式设置的独立 `theme.accent`（与页面纯白/壁纸背景解耦）
 * 2. 其次从纯色背景 `theme.color` 提取最深色标
 * 3. 其次使用内置壁纸预设 `theme.preset` 对应的真实主色调
 * 4. 自定义图片回退中性灰蓝；无主题回退系统蓝
 */
export function listAccentColor(
  theme: ListTheme | undefined,
  dark = false,
): string {
  if (theme?.accent && HEX_COLOR_RE.test(theme.accent)) {
    return resolveAccentShade(theme.accent, dark);
  }
  if (theme?.color) {
    const accent = themeAccent(theme);
    if (accent) return dark ? accent.darkBase : accent.base;
  }
  if (theme?.preset) {
    const preset = THEME_PRESETS.find((p) => p.id === theme.preset);
    if (preset) return resolveAccentShade(preset.accent, dark);
  }
  if (theme?.image) {
    return dark ? "#94a1ac" : "#687681";
  }
  return dark ? "#58a6ff" : "#0f6cbd";
}

/** 解析颜色主题的起止色标（供移动端 LinearGradient 直接渲染） */
export function parseGradientStops(color: string | undefined): [string, string, ...string[]] | undefined {
  if (!color) return undefined;
  const stops = color.match(/#[0-9a-fA-F]{6}/g);
  if (!stops || stops.length === 0) return undefined;
  if (stops.length === 1) return [stops[0], stops[0]];
  return stops as [string, string, ...string[]];
}

const MAX_IMAGE_CACHE = 24;
const imageCache = new Map<string, string>();

/** 解析主题背景：预设返回静态资源地址，自定义图片转成 data URL（并支持跨设备按需下载） */
export async function resolveThemeBackgroundWith(
  theme: ListTheme | undefined,
  ensure: (relPath: string) => Promise<boolean>,
  readAttachment: (relPath: string) => Promise<string>,
): Promise<string | undefined> {
  if (!theme) return undefined;
  if (theme.preset) return presetUrl(theme.preset);
  if (theme.image) {
    const key = theme.image.relPath;
    const hit = imageCache.get(key);
    if (hit) return hit;
    const ok = await ensure(key);
    if (!ok) return undefined;
    try {
      const base64 = await readAttachment(key);
      const url = `data:${theme.image.mime || "image/png"};base64,${base64}`;
      if (imageCache.size >= MAX_IMAGE_CACHE) {
        const oldestKey = imageCache.keys().next().value;
        if (oldestKey !== undefined) imageCache.delete(oldestKey);
      }
      imageCache.set(key, url);
      return url;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** 主题对应的兜底渐变色（图片加载失败或纯 emoji 时使用） */
export function themeFallback(theme: ListTheme | undefined): string {
  switch (theme?.preset) {
    case "dawn":
      return "linear-gradient(135deg,#1b2a5b,#8b4a86 50%,#f08a6b)";
    case "sea":
      return "linear-gradient(135deg,#075985,#0ea5e9 60%,#67e8f9)";
    case "forest":
      return "linear-gradient(135deg,#052e16,#166534 60%,#4ade80)";
    case "night":
      return "linear-gradient(135deg,#020617,#1e293b 60%,#334155)";
    case "desert":
      return "linear-gradient(135deg,#7c2d12,#d97706 60%,#fde68a)";
    case "aurora":
      return "linear-gradient(135deg,#0f172a,#4c1d95 50%,#059669)";
    case "city":
      return "linear-gradient(135deg,#1e1b4b,#4338ca 60%,#f472b6)";
    case "bloom":
      return "linear-gradient(135deg,#831843,#db2777 55%,#fbcfe8)";
    case "alpine":
      return "linear-gradient(135deg,#0f2544,#2c537a 55%,#7aa6c2)";
    case "autumn":
      return "linear-gradient(135deg,#3b1628,#8c2f39 50%,#d96b38)";
    case "lake":
      return "linear-gradient(135deg,#0b1d33,#1e496b 55%,#4e8fa6)";
    case "sakura":
      return "linear-gradient(135deg,#2b1e4a,#6b3e75 50%,#cf7ca0)";
    case "canyon":
      return "linear-gradient(135deg,#2c1638,#7c3052 50%,#d4654e)";
    case "nebula":
      return "linear-gradient(135deg,#040714,#1e1b4b 55%,#4c1d95)";
    default:
      return "linear-gradient(135deg,#274b86,#6b3f78)";
  }
}
