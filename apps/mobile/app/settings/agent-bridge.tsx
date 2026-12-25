import { useMemo, useState } from "react";
import {
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Info,
  Share2,
} from "lucide-react-native";
import {
  AGENT_BRIDGE_DOCS_URL,
  buildAgentEnvSnippet,
  buildAgentMcpSnippet,
  getAgentBridgeReadiness,
} from "@dolatodo/core";
import { useI18n } from "../../src/hooks/useI18n";
import { useMobileStore } from "../../src/store/useMobileStore";
import { usePalette } from "../../src/theme/colors";

type GuideTab = "mcp" | "cli";

export default function AgentBridgeScreen() {
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const { t } = useI18n();
  const settings = useMobileStore((s) => s.db.settings);

  const [tab, setTab] = useState<GuideTab>("mcp");

  const readiness = useMemo(
    () => getAgentBridgeReadiness(settings),
    [settings.webdavUrl, settings.webdavUser, settings.webdavEncrypt],
  );

  const snippet = useMemo(
    () =>
      tab === "mcp"
        ? buildAgentMcpSnippet(settings)
        : buildAgentEnvSnippet(settings),
    [tab, settings.webdavUrl, settings.webdavUser],
  );

  const statusText =
    readiness.status === "ready"
      ? t("agentGuide.readyBanner")
      : readiness.status === "encrypted_unsupported"
        ? t("agentGuide.encryptedBanner")
        : t("agentGuide.needSyncBanner");

  const statusColor =
    readiness.status === "ready"
      ? palette.accent
      : readiness.status === "encrypted_unsupported"
        ? palette.danger
        : palette.warnText;

  const statusBg =
    readiness.status === "missing_webdav" ? palette.warnBg : palette.card;

  const handleShare = async () => {
    try {
      await Share.share({
        title: t("agentGuide.title"),
        message: snippet,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const handleOpenDocs = () => {
    void Linking.openURL(AGENT_BRIDGE_DOCS_URL);
  };

  return (
    <View style={[styles.container, { backgroundColor: palette.bgGrouped }]}>
      <View
        style={[
          styles.header,
          {
            backgroundColor: palette.card,
            borderBottomColor: palette.border,
            paddingTop: Platform.OS === "ios" ? 16 : insets.top + 12,
          },
        ]}
      >
        <Pressable
          style={styles.leftBtn}
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityLabel={t("settings.backToSettingsAria")}
        >
          <ChevronLeft size={24} color={palette.accent} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: palette.text }]}>
          {t("agentGuide.title")}
        </Text>
        <Pressable
          style={styles.rightBtn}
          onPress={() => router.back()}
          hitSlop={10}
        >
          <Text style={[styles.doneText, { color: palette.accent }]}>
            {t("common.done")}
          </Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 28 },
        ]}
      >
        {/* Status card */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: statusBg,
              borderColor: palette.border,
            },
          ]}
        >
          <View style={styles.statusRow}>
            {readiness.status === "ready" ? (
              <CheckCircle2 size={18} color={palette.accent} />
            ) : (
              <AlertTriangle size={18} color={statusColor} />
            )}
            <Text style={[styles.statusText, { color: statusColor }]}>
              {statusText}
            </Text>
          </View>

          {readiness.status !== "ready" ? (
            <Pressable
              style={({ pressed }) => [
                styles.actionRow,
                { borderTopColor: palette.border },
                pressed && { opacity: 0.7 },
              ]}
              onPress={() => router.push("/sync")}
            >
              <Text style={[styles.actionLink, { color: palette.accent }]}>
                {t("agentGuide.configureWebdav")}
              </Text>
              <ChevronRight size={18} color={palette.accent} />
            </Pressable>
          ) : null}
        </View>

        {/* 2-tab segmented switcher */}
        <View
          style={[
            styles.segmented,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}
        >
          <Pressable
            style={[
              styles.segmentedItem,
              tab === "mcp" && { backgroundColor: palette.accent },
            ]}
            onPress={() => setTab("mcp")}
          >
            <Text
              style={[
                styles.segmentedText,
                {
                  color: tab === "mcp" ? "#ffffff" : palette.textSecondary,
                },
              ]}
            >
              {t("agentGuide.tabMcp")}
            </Text>
          </Pressable>
          <Pressable
            style={[
              styles.segmentedItem,
              tab === "cli" && { backgroundColor: palette.accent },
            ]}
            onPress={() => setTab("cli")}
          >
            <Text
              style={[
                styles.segmentedText,
                {
                  color: tab === "cli" ? "#ffffff" : palette.textSecondary,
                },
              ]}
            >
              {t("agentGuide.tabCli")}
            </Text>
          </Pressable>
        </View>

        {/* Code snippet card */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: palette.card,
              borderColor: palette.border,
            },
          ]}
        >
          <View
            style={[styles.codeHead, { borderBottomColor: palette.border }]}
          >
            <Text style={[styles.codeLabel, { color: palette.textSecondary }]}>
              {tab === "mcp"
                ? t("agentGuide.mcpLabel")
                : t("agentGuide.cliLabel")}
            </Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <Text
              selectable
              style={[styles.codeText, { color: palette.text }]}
            >
              {snippet}
            </Text>
          </ScrollView>
        </View>

        {/* Password redaction note */}
        <View style={styles.noteRow}>
          <Info size={14} color={palette.textMuted} />
          <Text style={[styles.noteText, { color: palette.textMuted }]}>
            {t("agentGuide.passwordNote")}
          </Text>
        </View>

        {/* Primary Share + Full Docs actions */}
        <Pressable
          style={({ pressed }) => [
            styles.primaryBtn,
            { backgroundColor: palette.accent },
            pressed && { opacity: 0.85 },
          ]}
          onPress={() => void handleShare()}
        >
          <Share2 size={16} color="#ffffff" />
          <Text style={styles.primaryBtnText}>
            {t("agentGuide.shareConfig")}
          </Text>
        </Pressable>

        <View
          style={[
            styles.card,
            {
              backgroundColor: palette.card,
              borderColor: palette.border,
              marginTop: 12,
            },
          ]}
        >
          <Pressable
            style={({ pressed }) => [
              styles.docsRow,
              pressed && { backgroundColor: palette.bgGrouped },
            ]}
            onPress={handleOpenDocs}
          >
            <ExternalLink size={17} color={palette.accent} />
            <Text style={[styles.docsText, { color: palette.text }]}>
              {t("agentGuide.openDocs")}
            </Text>
            <ChevronRight size={18} color={palette.textMuted} />
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  leftBtn: {
    width: 48,
    alignItems: "flex-start",
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: "600",
  },
  rightBtn: {
    width: 48,
    alignItems: "flex-end",
  },
  doneText: {
    fontSize: 16,
    fontWeight: "600",
  },
  content: {
    padding: 16,
  },
  card: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 14,
  },
  statusText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  actionLink: {
    fontSize: 15,
    fontWeight: "600",
  },
  segmented: {
    flexDirection: "row",
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 3,
    marginTop: 14,
    marginBottom: 14,
    gap: 4,
  },
  segmentedItem: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 7,
    alignItems: "center",
  },
  segmentedText: {
    fontSize: 13,
    fontWeight: "600",
  },
  codeHead: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  codeLabel: {
    fontSize: 12,
    fontWeight: "600",
  },
  codeText: {
    padding: 14,
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
    fontSize: 12,
    lineHeight: 19,
  },
  noteRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 2,
  },
  noteText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 46,
    borderRadius: 12,
    marginTop: 16,
  },
  primaryBtnText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "600",
  },
  docsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  docsText: {
    flex: 1,
    fontSize: 15,
    fontWeight: "500",
  },
});
