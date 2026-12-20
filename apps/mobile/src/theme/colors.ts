import { useMemo } from "react";
import { useColorScheme } from "react-native";
import type {
  AccentColorPreset,
  FontSizePreset,
  GlassBackdrop,
  GlassIntensity,
  UiDensity,
} from "@macrohard-todo/core";
import { useMobileStore } from "../store/useMobileStore";

export interface MobilePalette {
  dark: boolean;
  bg: string;
  bgGrouped: string;
  card: string;
  border: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentSoft: string;
  danger: string;
  swipeMyDay: string;
  swipeMove: string;
  swipeDelete: string;
  warnBg: string;
  warnText: string;
  /** Frosted Glass Translucent design tokens */
  gradientColors: readonly [string, string, string];
  glassCardBorder: string;
  fontScale: number;
  cardPaddingV: number;
  cardGap: number;
}

const LIGHT_BACKDROPS: Record<
  GlassBackdrop,
  { bg: string; grouped: string; gradient: readonly [string, string, string] }
> = {
  mist: {
    bg: "#eaf2fc",
    grouped: "#e4edf9",
    gradient: ["#eef4fc", "#e3ecfa", "#edf2fb"],
  },
  aurora: {
    bg: "#f2effe",
    grouped: "#ece8fc",
    gradient: ["#f3f0ff", "#edf4ff", "#f8f0fb"],
  },
  warm: {
    bg: "#faf4ec",
    grouped: "#f5ede2",
    gradient: ["#fbf6ee", "#f5ede2", "#faf4ec"],
  },
  sage: {
    bg: "#edf9f4",
    grouped: "#e6f4f0",
    gradient: ["#eefaf5", "#e6f4f1", "#eef7f6"],
  },
  minimal: {
    bg: "#f2f4f7",
    grouped: "#e9edf3",
    gradient: ["#f3f5f8", "#eaedf3", "#f2f4f7"],
  },
};

const DARK_BACKDROPS: Record<
  GlassBackdrop,
  { bg: string; grouped: string; gradient: readonly [string, string, string] }
> = {
  mist: {
    bg: "#0d1424",
    grouped: "#0b1120",
    gradient: ["#0b1120", "#101a30", "#111827"],
  },
  aurora: {
    bg: "#120f24",
    grouped: "#110d1f",
    gradient: ["#110d1f", "#181330", "#111320"],
  },
  warm: {
    bg: "#191512",
    grouped: "#171310",
    gradient: ["#171310", "#1f1915", "#181412"],
  },
  sage: {
    bg: "#0c1917",
    grouped: "#0b1715",
    gradient: ["#0b1715", "#10211f", "#0c1718"],
  },
  minimal: {
    bg: "#14171c",
    grouped: "#121418",
    gradient: ["#121418", "#171a20", "#14171c"],
  },
};

const ACCENTS_LIGHT: Record<AccentColorPreset, { main: string; soft: string }> = {
  sapphire: { main: "#0a84ff", soft: "rgba(10, 132, 255, 0.13)" },
  emerald: { main: "#10b981", soft: "rgba(16, 185, 129, 0.14)" },
  violet: { main: "#7c3aed", soft: "rgba(124, 58, 237, 0.14)" },
  amber: { main: "#d97706", soft: "rgba(217, 119, 6, 0.14)" },
  rose: { main: "#e11d48", soft: "rgba(225, 29, 72, 0.13)" },
  teal: { main: "#0d9488", soft: "rgba(13, 148, 136, 0.14)" },
};

const ACCENTS_DARK: Record<AccentColorPreset, { main: string; soft: string }> = {
  sapphire: { main: "#5aa3ff", soft: "rgba(90, 163, 255, 0.18)" },
  emerald: { main: "#34d399", soft: "rgba(52, 211, 153, 0.18)" },
  violet: { main: "#a78bfa", soft: "rgba(167, 139, 250, 0.18)" },
  amber: { main: "#fbbf24", soft: "rgba(251, 191, 36, 0.18)" },
  rose: { main: "#fb7185", soft: "rgba(251, 113, 133, 0.18)" },
  teal: { main: "#2dd4bf", soft: "rgba(45, 212, 191, 0.18)" },
};

function resolveCardSurface(dark: boolean, intensity: GlassIntensity): string {
  if (dark) {
    if (intensity === "subtle") return "rgba(30, 41, 59, 0.88)";
    if (intensity === "vivid") return "rgba(26, 36, 54, 0.56)";
    return "rgba(30, 41, 59, 0.72)";
  }
  if (intensity === "subtle") return "rgba(255, 255, 255, 0.92)";
  if (intensity === "vivid") return "rgba(255, 255, 255, 0.66)";
  return "rgba(255, 255, 255, 0.80)";
}

function resolveFontScale(size: FontSizePreset): number {
  if (size === "small") return 0.92;
  if (size === "large") return 1.1;
  return 1;
}

function resolveDensity(density: UiDensity): { padV: number; gap: number } {
  if (density === "compact") return { padV: 9, gap: 4 };
  if (density === "spacious") return { padV: 16, gap: 9 };
  return { padV: 13, gap: 7 };
}

export function usePalette(): MobilePalette {
  const pref = useMobileStore((s) => s.db.settings.theme);
  const backdrop = useMobileStore(
    (s) => s.db.settings.glassBackdrop ?? "mist",
  );
  const intensity = useMobileStore(
    (s) => s.db.settings.glassIntensity ?? "balanced",
  );
  const accentKey = useMobileStore(
    (s) => s.db.settings.accentColor ?? "sapphire",
  );
  const fontSize = useMobileStore((s) => s.db.settings.fontSize ?? "medium");
  const density = useMobileStore(
    (s) => s.db.settings.uiDensity ?? "comfortable",
  );
  const system = useColorScheme();
  const isDark = pref === "dark" || (pref === "system" && system === "dark");

  return useMemo(() => {
    const bd = isDark
      ? (DARK_BACKDROPS[backdrop] ?? DARK_BACKDROPS.mist)
      : (LIGHT_BACKDROPS[backdrop] ?? LIGHT_BACKDROPS.mist);
    const ac = isDark
      ? (ACCENTS_DARK[accentKey] ?? ACCENTS_DARK.sapphire)
      : (ACCENTS_LIGHT[accentKey] ?? ACCENTS_LIGHT.sapphire);
    const dens = resolveDensity(density);
    return {
      dark: isDark,
      bg: bd.bg,
      bgGrouped: bd.grouped,
      card: resolveCardSurface(isDark, intensity),
      border: isDark ? "rgba(255, 255, 255, 0.11)" : "rgba(15, 23, 42, 0.08)",
      glassCardBorder: isDark
        ? "rgba(255, 255, 255, 0.12)"
        : "rgba(15, 23, 42, 0.09)",
      text: isDark ? "#f1f5f9" : "#151c27",
      textSecondary: isDark ? "#a8b5c8" : "#4a5568",
      textMuted: isDark ? "#75849a" : "#7b8698",
      accent: ac.main,
      accentSoft: ac.soft,
      danger: isDark ? "#fb7185" : "#e11d48",
      swipeMyDay: ac.main,
      swipeMove: isDark ? "#f59e0b" : "#f59e0b",
      swipeDelete: isDark ? "#fb7185" : "#e11d48",
      warnBg: isDark ? "rgba(120, 88, 20, 0.35)" : "rgba(254, 243, 199, 0.86)",
      warnText: isDark ? "#fcd34d" : "#92400e",
      gradientColors: bd.gradient,
      fontScale: resolveFontScale(fontSize),
      cardPaddingV: dens.padV,
      cardGap: dens.gap,
    };
  }, [isDark, backdrop, intensity, accentKey, fontSize, density]);
}
