import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  Rect,
  Stop,
} from "react-native-svg";
import { usePalette } from "../theme/colors";

export type EmptyIllustrationKind =
  | "calendar"
  | "myday"
  | "tomorrow"
  | "important"
  | "planned"
  | "completed"
  | "all"
  | "list";

interface EmptyStateViewProps {
  kind: EmptyIllustrationKind;
  title: string;
  description?: string;
  /** full-page 列表页（支持彩色/图片背景磨砂卡片）；inline 局部面板（如日历下方列表） */
  variant?: "card" | "inline";
  /** 局部面板空间有限时启用紧凑尺寸（如日历月视图下方 ~240dp 区域） */
  compact?: boolean;
  /** 列表页是否存在彩色/图片壁纸，开启后遵循微软 To Do 规范包裹半透明磨砂卡片 */
  frosted?: boolean;
  /** 磨砂卡片上的前景色是否为深色（对应浅色背景主题） */
  lightSurface?: boolean;
  /** 主题强调色 */
  accentColor?: string;
  /** 可选轻量主操作按钮 */
  actionLabel?: string;
  actionIcon?: ReactNode;
  onAction?: () => void;
}

interface SpotColors {
  paperBg: string;
  paperBack: string;
  paperStroke: string;
  line: string;
  accent: string;
  warm: string;
  warmSoft: string;
  onAccent: string;
}

function FluentSpotIllustration({
  kind,
  size,
  colors,
}: {
  kind: EmptyIllustrationKind;
  size: number;
  colors: SpotColors;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 88 88" fill="none">
      <Defs>
        <LinearGradient id="accentGrad" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0%" stopColor={colors.accent} stopOpacity="1" />
          <Stop offset="100%" stopColor={colors.accent} stopOpacity="0.72" />
        </LinearGradient>
        <LinearGradient id="warmGrad" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0%" stopColor={colors.warm} stopOpacity="1" />
          <Stop offset="100%" stopColor={colors.warm} stopOpacity="0.65" />
        </LinearGradient>
      </Defs>

      {kind === "calendar" ? (
        <>
          {/* 轻斜后页 */}
          <Rect
            x="22"
            y="22"
            width="46"
            height="44"
            rx="8"
            transform="rotate(-5 45 44)"
            fill={colors.paperBack}
          />
          {/* 主日历卡 */}
          <Rect
            x="20"
            y="23"
            width="46"
            height="44"
            rx="8"
            fill={colors.paperBg}
            stroke={colors.paperStroke}
            strokeWidth="1.5"
          />
          {/* 日历顶栏 */}
          <Path
            d="M20 31C20 26.5817 23.5817 23 28 23H58C62.4183 23 66 26.5817 66 31V35H20V31Z"
            fill="url(#accentGrad)"
          />
          {/* 顶部装订环 */}
          <Rect x="31" y="18" width="4" height="9" rx="2" fill={colors.accent} />
          <Rect x="51" y="18" width="4" height="9" rx="2" fill={colors.accent} />
          {/* 日期点阵 */}
          <Circle cx="30" cy="44" r="2.2" fill={colors.line} />
          <Circle cx="40" cy="44" r="2.2" fill={colors.line} />
          <Circle cx="50" cy="44" r="2.2" fill={colors.line} />
          <Circle cx="30" cy="53" r="2.2" fill={colors.line} />
          <Circle cx="40" cy="53" r="2.2" fill={colors.accent} opacity={0.45} />
          {/* 右下角完成角标 */}
          <Circle cx="60" cy="60" r="10.5" fill="url(#accentGrad)" />
          <Path
            d="M55.5 60.2L58.6 63.2L64.8 56.8"
            stroke={colors.onAccent}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* 细星点 */}
          <Circle cx="15" cy="27" r="2" fill={colors.accent} opacity={0.55} />
          <Circle cx="73" cy="34" r="1.6" fill={colors.accent} opacity={0.4} />
        </>
      ) : kind === "myday" ? (
        <>
          {/* 顶部太阳（我的一天标志语义） */}
          <Circle cx="55" cy="28" r="11" fill="url(#warmGrad)" />
          <Path
            d="M55 12V14.5M55 41.5V44M39 28H41.5M68.5 28H71M43.7 16.7L45.5 18.5M64.5 37.5L66.3 39.3M66.3 16.7L64.5 18.5"
            stroke={colors.warm}
            strokeWidth="2.2"
            strokeLinecap="round"
            opacity={0.85}
          />
          {/* 前景待办卡片 */}
          <Rect
            x="18"
            y="31"
            width="46"
            height="38"
            rx="8"
            fill={colors.paperBg}
            stroke={colors.paperStroke}
            strokeWidth="1.5"
          />
          <Circle
            cx="28"
            cy="44"
            r="4"
            stroke={colors.accent}
            strokeWidth="2"
          />
          <Rect x="36" y="42" width="20" height="4" rx="2" fill={colors.line} />
          <Circle
            cx="28"
            cy="56"
            r="4"
            stroke={colors.line}
            strokeWidth="1.8"
          />
          <Rect
            x="36"
            y="54"
            width="14"
            height="4"
            rx="2"
            fill={colors.line}
            opacity={0.75}
          />
          <Circle cx="72" cy="52" r="2" fill={colors.accent} opacity={0.5} />
        </>
      ) : kind === "tomorrow" ? (
        <>
          {/* 地平线晨曦弧 */}
          <Path
            d="M26 38C26 28.0589 34.0589 20 44 20C53.9411 20 62 28.0589 62 38"
            fill={colors.warmSoft}
          />
          <Path
            d="M32 38C32 31.3726 37.3726 26 44 26C50.6274 26 56 31.3726 56 38"
            fill="url(#warmGrad)"
          />
          <Path
            d="M44 13V16M27 21L29.5 23.5M61 21L58.5 23.5"
            stroke={colors.warm}
            strokeWidth="2.2"
            strokeLinecap="round"
            opacity={0.85}
          />
          {/* 明日规划卡 */}
          <Rect
            x="19"
            y="38"
            width="50"
            height="31"
            rx="8"
            fill={colors.paperBg}
            stroke={colors.paperStroke}
            strokeWidth="1.5"
          />
          <Rect x="27" y="48" width="24" height="4" rx="2" fill={colors.accent} opacity={0.75} />
          <Rect x="27" y="56" width="32" height="3.5" rx="1.75" fill={colors.line} />
          <Circle cx="73" cy="31" r="2" fill={colors.accent} opacity={0.45} />
        </>
      ) : kind === "important" ? (
        <>
          <Rect
            x="21"
            y="24"
            width="46"
            height="44"
            rx="9"
            fill={colors.paperBg}
            stroke={colors.paperStroke}
            strokeWidth="1.5"
          />
          <Path
            d="M44 33L47.3 39.8L54.8 40.9L49.4 46.1L50.7 53.5L44 50L37.3 53.5L38.6 46.1L33.2 40.9L40.7 39.8L44 33Z"
            fill="url(#accentGrad)"
          />
          <Circle cx="18" cy="33" r="2" fill={colors.accent} opacity={0.5} />
          <Circle cx="71" cy="54" r="2.2" fill={colors.warm} opacity={0.7} />
        </>
      ) : kind === "planned" ? (
        <>
          <Rect
            x="20"
            y="22"
            width="46"
            height="44"
            rx="8"
            fill={colors.paperBg}
            stroke={colors.paperStroke}
            strokeWidth="1.5"
          />
          <Rect x="28" y="32" width="16" height="4" rx="2" fill={colors.accent} opacity={0.8} />
          <Rect x="28" y="41" width="28" height="3.5" rx="1.75" fill={colors.line} />
          <Rect x="28" y="49" width="20" height="3.5" rx="1.75" fill={colors.line} opacity={0.75} />
          <Circle cx="61" cy="58" r="10" fill="url(#accentGrad)" />
          <Path
            d="M61 53.5V58L64.2 60"
            stroke={colors.onAccent}
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : kind === "completed" ? (
        <>
          <Circle
            cx="44"
            cy="44"
            r="22"
            fill={colors.paperBg}
            stroke={colors.paperStroke}
            strokeWidth="1.5"
          />
          <Circle cx="44" cy="44" r="15" fill="url(#accentGrad)" />
          <Path
            d="M37.5 44.3L42 48.8L51 39.5"
            stroke={colors.onAccent}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle cx="20" cy="28" r="2.2" fill={colors.accent} opacity={0.55} />
          <Circle cx="69" cy="32" r="1.8" fill={colors.warm} opacity={0.8} />
          <Circle cx="65" cy="64" r="2" fill={colors.accent} opacity={0.45} />
        </>
      ) : (
        <>
          {/* 任务 / 全部 / 自定义清单：叠层清单卡 */}
          <Rect
            x="24"
            y="20"
            width="44"
            height="46"
            rx="8"
            transform="rotate(4 46 43)"
            fill={colors.paperBack}
          />
          <Rect
            x="20"
            y="22"
            width="46"
            height="46"
            rx="8"
            fill={colors.paperBg}
            stroke={colors.paperStroke}
            strokeWidth="1.5"
          />
          <Circle cx="30" cy="35" r="3.8" fill="url(#accentGrad)" />
          <Rect x="38" y="33" width="20" height="4" rx="2" fill={colors.line} />
          <Circle
            cx="30"
            cy="46"
            r="3.8"
            stroke={colors.line}
            strokeWidth="1.8"
          />
          <Rect x="38" y="44" width="16" height="4" rx="2" fill={colors.line} opacity={0.8} />
          <Circle
            cx="30"
            cy="57"
            r="3.8"
            stroke={colors.line}
            strokeWidth="1.8"
          />
          <Rect x="38" y="55" width="12" height="4" rx="2" fill={colors.line} opacity={0.65} />
          <Circle cx="72" cy="28" r="2" fill={colors.accent} opacity={0.5} />
        </>
      )}
    </Svg>
  );
}

export function EmptyStateView({
  kind,
  title,
  description,
  variant = "card",
  compact = false,
  frosted = false,
  lightSurface = false,
  accentColor,
  actionLabel,
  actionIcon,
  onAction,
}: EmptyStateViewProps) {
  const palette = usePalette();
  const accent = accentColor ?? palette.accent;
  const isDarkFrost = variant === "card" && frosted && !lightSurface;
  const isLightFrost = variant === "card" && frosted && lightSurface;

  const spotSize =
    variant === "inline" ? (compact ? 50 : 66) : 76;

  const spotColors: SpotColors = isDarkFrost
    ? {
        paperBg: "rgba(255, 255, 255, 0.94)",
        paperBack: "rgba(255, 255, 255, 0.28)",
        paperStroke: "rgba(255, 255, 255, 0.35)",
        line: "#cfd6e0",
        accent,
        warm: "#f6c358",
        warmSoft: "rgba(246, 195, 88, 0.24)",
        onAccent: "#ffffff",
      }
    : palette.dark
      ? {
          paperBg: "#2c2f36",
          paperBack: "rgba(255, 255, 255, 0.08)",
          paperStroke: "rgba(255, 255, 255, 0.12)",
          line: "#555a64",
          accent,
          warm: "#f0b429",
          warmSoft: "rgba(240, 180, 41, 0.20)",
          onAccent: "#ffffff",
        }
      : {
          paperBg: "#ffffff",
          paperBack: "rgba(15, 108, 189, 0.10)",
          paperStroke: "rgba(15, 108, 189, 0.14)",
          line: "#d2d8e2",
          accent,
          warm: "#f2a93b",
          warmSoft: "rgba(242, 169, 59, 0.20)",
          onAccent: "#ffffff",
        };

  if (variant === "inline") {
    return (
      <View
        style={[
          styles.inlineWrap,
          compact ? styles.inlineCompact : styles.inlineSpacious,
        ]}
      >
        <FluentSpotIllustration kind={kind} size={spotSize} colors={spotColors} />
        <Text
          style={[
            styles.inlineTitle,
            compact && styles.inlineTitleCompact,
            { color: palette.textSecondary },
          ]}
        >
          {title}
        </Text>
        {description ? (
          <Text style={[styles.inlineDesc, { color: palette.textMuted }]}>
            {description}
          </Text>
        ) : null}
        {actionLabel && onAction ? (
          <Pressable
            style={({ pressed }) => [
              styles.inlineActionBtn,
              {
                backgroundColor: palette.dark
                  ? "rgba(71, 158, 245, 0.18)"
                  : "rgba(15, 108, 189, 0.10)",
              },
              pressed && { opacity: 0.78 },
            ]}
            onPress={onAction}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
          >
            {actionIcon}
            <Text style={[styles.inlineActionText, { color: accent }]}>
              {actionLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  const titleColor = isDarkFrost
    ? "#ffffff"
    : isLightFrost
      ? "#1b1a19"
      : palette.text;
  const descColor = isDarkFrost
    ? "rgba(255, 255, 255, 0.84)"
    : isLightFrost
      ? "rgba(27, 26, 25, 0.72)"
      : palette.textSecondary;

  return (
    <View style={styles.pageCenter}>
      <View
        style={[
          styles.cardBox,
          isDarkFrost && styles.cardDarkFrost,
          isLightFrost && styles.cardLightFrost,
        ]}
      >
        <FluentSpotIllustration kind={kind} size={spotSize} colors={spotColors} />
        <Text style={[styles.cardTitle, { color: titleColor }]}>{title}</Text>
        {description ? (
          <Text style={[styles.cardDesc, { color: descColor }]}>
            {description}
          </Text>
        ) : null}
        {actionLabel && onAction ? (
          <Pressable
            style={({ pressed }) => [
              styles.cardActionBtn,
              {
                backgroundColor: isDarkFrost
                  ? "rgba(255, 255, 255, 0.94)"
                  : palette.dark
                    ? "rgba(79, 140, 255, 0.20)"
                    : "rgba(37, 100, 207, 0.12)",
              },
              pressed && { opacity: 0.82 },
            ]}
            onPress={onAction}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
          >
            {actionIcon}
            <Text style={[styles.cardActionText, { color: accent }]}>
              {actionLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  inlineWrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  inlineCompact: {
    paddingVertical: 14,
    gap: 8,
  },
  inlineSpacious: {
    paddingVertical: 28,
    gap: 10,
  },
  inlineTitle: {
    fontSize: 15,
    fontWeight: "500",
    textAlign: "center",
  },
  inlineTitleCompact: {
    fontSize: 14,
  },
  inlineDesc: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  inlineActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 4,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 6,
  },
  inlineActionText: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  pageCenter: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    paddingBottom: 32,
  },
  cardBox: {
    width: "100%",
    maxWidth: 300,
    alignItems: "center",
    paddingVertical: 26,
    paddingHorizontal: 22,
    borderRadius: 16,
    gap: 8,
  },
  cardDarkFrost: {
    backgroundColor: "rgba(18, 28, 48, 0.34)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
  },
  cardLightFrost: {
    backgroundColor: "rgba(255, 255, 255, 0.80)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(0, 0, 0, 0.06)",
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: "600",
    textAlign: "center",
    marginTop: 4,
  },
  cardDesc: {
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: "center",
  },
  cardActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
  },
  cardActionText: {
    fontSize: 14,
    fontWeight: "600",
  },
});
