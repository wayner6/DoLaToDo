import { useEffect, useState } from "react";
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LiquidGlassSurface } from "./LiquidGlassSurface";
import {
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Folder,
  FolderMinus,
  Palette,
  Trash2,
} from "lucide-react-native";
import {
  DEFAULT_LIST_ID,
  LIST_ACCENT_COLORS,
  getSortOptions,
  type ListTheme,
  type SortKey,
  type TaskGroup,
} from "@dolatodo/core";
import { useI18n } from "../hooks/useI18n";
import { usePalette } from "../theme/colors";
import { NameCard } from "./NameCard";

interface ViewMenuSheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  isCustomList: boolean;
  listId?: string;
  currentSort: SortKey;
  currentTheme?: ListTheme;
  groups?: TaskGroup[];
  currentGroupId?: string;
  confirmBeforeDelete?: boolean;
  initialMode?: SubMode;
  onSelectSort: (sort: SortKey) => void;
  onSelectTheme: (theme: ListTheme | undefined) => void;
  onRenameList?: (name: string) => void;
  onMoveToGroup?: (groupId: string | undefined) => void;
  onDeleteList?: () => void;
}

type SubMode = "main" | "rename" | "sort" | "theme" | "group";

export function ViewMenuSheet({
  visible,
  onClose,
  title,
  isCustomList,
  listId,
  currentSort,
  currentTheme,
  groups = [],
  currentGroupId,
  confirmBeforeDelete = true,
  initialMode = "main",
  onSelectSort,
  onSelectTheme,
  onRenameList,
  onMoveToGroup,
  onDeleteList,
}: ViewMenuSheetProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const palette = usePalette();
  const { locale, t } = useI18n();
  const [mode, setMode] = useState<SubMode>(initialMode);
  const [draftName, setDraftName] = useState(title);

  useEffect(() => {
    if (visible) setMode(initialMode);
  }, [visible, initialMode]);

  const applyListAccent = (nextAccent: string | undefined) => {
    const merged: ListTheme = {
      ...(currentTheme ?? {}),
      accent: nextAccent,
    };
    if (!nextAccent) delete merged.accent;
    const hasAny = Boolean(
      merged.preset || merged.image || merged.color || merged.emoji || merged.accent,
    );
    onSelectTheme(hasAny ? merged : undefined);
  };

  const canManageList = Boolean(
    isCustomList && listId && listId !== DEFAULT_LIST_ID,
  );
  const sortOptions = getSortOptions(locale);
  const currentGroupName = groups.find((g) => g.id === currentGroupId)?.name;
  const currentSortLabel =
    sortOptions.find((o) => o.key === currentSort)?.label ?? t("sort.manualShort");

  const closeAll = () => {
    setMode("main");
    onClose();
  };

  const openRename = () => {
    setDraftName(title);
    setMode("rename");
  };

  const commitRename = () => {
    const trimmed = draftName.trim();
    if (trimmed && onRenameList) onRenameList(trimmed);
    closeAll();
  };

  const confirmDelete = () => {
    if (!confirmBeforeDelete) {
      closeAll();
      onDeleteList?.();
      return;
    }
    Alert.alert(
      t("list.deleteTitle"),
      t("list.deleteMessage", { name: title }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("common.delete"),
          style: "destructive",
          onPress: () => {
            closeAll();
            onDeleteList?.();
          },
        },
      ],
    );
  };

  const headerLabel =
    mode === "sort"
      ? t("sort.label")
      : mode === "theme"
        ? t("theme.change")
        : mode === "group"
          ? t("list.moveToGroup")
          : t("list.options");

  if (mode === "rename") {
    return (
      <Modal
        visible={visible}
        transparent
        animationType="fade"
        onRequestClose={closeAll}
      >
        <Pressable
          style={[styles.backdrop, styles.backdropCentered]}
          onPress={closeAll}
        >
          <NameCard
            title={t("list.rename")}
            value={draftName}
            onChangeText={setDraftName}
            placeholder={t("list.renamePlaceholder")}
            cancelLabel={t("common.cancel")}
            confirmLabel={t("common.save")}
            onSubmit={commitRename}
            onCancel={() => setMode("main")}
          />
        </Pressable>
      </Modal>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={closeAll}
    >
      <Pressable style={styles.backdrop} onPress={closeAll}>
        <Pressable
          style={{ width: "100%" }}
          onPress={(e) => e.stopPropagation()}
        >
          <LiquidGlassSurface
            glassStyle="regular"
            fallbackBackgroundColor={palette.card}
            style={[
              styles.sheet,
              {
                paddingBottom: insets.bottom + 24,
                maxHeight: Math.round(windowHeight * 0.75),
                overflow: "hidden",
              },
            ]}
          >
          <View style={[styles.handle, { backgroundColor: palette.border }]} />
          <View style={styles.headerRow}>
            {mode !== "main" && initialMode === "main" ? (
              <Pressable
                style={styles.headerLeft}
                onPress={() => setMode("main")}
                hitSlop={10}
              >
                <ChevronLeft size={22} color={palette.accent} />
              </Pressable>
            ) : (
              <View style={styles.headerLeft} />
            )}
            <Text style={[styles.headerTitle, { color: palette.text }]}>
              {headerLabel}
            </Text>
            <Pressable
              style={styles.headerRight}
              onPress={closeAll}
              hitSlop={10}
            >
              <Text style={{ color: palette.accent, fontSize: 16, fontWeight: "600" }}>
                {t("common.done")}
              </Text>
            </Pressable>
          </View>

          {mode === "sort" ? (
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.subListBody}
            >
              {sortOptions.map((opt) => {
                const active = currentSort === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    style={({ pressed }) => [
                      styles.menuRow,
                      pressed && { backgroundColor: palette.bgGrouped },
                    ]}
                    onPress={() => {
                      onSelectSort(opt.key);
                      closeAll();
                    }}
                  >
                    <Text
                      style={[
                        styles.menuRowText,
                        { color: active ? palette.accent : palette.text, flex: 1 },
                      ]}
                    >
                      {opt.label}
                    </Text>
                    {active ? (
                      <Check size={19} color={palette.accent} strokeWidth={2.5} />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : mode === "theme" ? (
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.themeBody}
            >
              {listId ? (
                <View style={styles.accentSection}>
                  <Text
                    style={[
                      styles.sectionTitle,
                      { color: palette.textSecondary, marginBottom: 8 },
                    ]}
                  >
                    {t("theme.listAccent")}
                  </Text>
                  <View style={styles.accentGrid}>
                    <Pressable
                      style={[
                        styles.accentTile,
                        styles.accentTileNone,
                        {
                          backgroundColor: palette.bgGrouped,
                          borderColor: !currentTheme?.accent
                            ? palette.accent
                            : palette.border,
                          borderStyle: !currentTheme?.accent ? "solid" : "dashed",
                          borderWidth: !currentTheme?.accent ? 2 : 1,
                        },
                      ]}
                      onPress={() => applyListAccent(undefined)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: !currentTheme?.accent }}
                    >
                      <Text
                        style={[
                          styles.accentNoneText,
                          {
                            color: !currentTheme?.accent
                              ? palette.accent
                              : palette.textSecondary,
                          },
                        ]}
                      >
                        {t("theme.listAccentAuto")}
                      </Text>
                    </Pressable>
                    {LIST_ACCENT_COLORS.map((opt) => {
                      const selected =
                        currentTheme?.accent?.toLowerCase() ===
                        opt.hex.toLowerCase();
                      return (
                        <Pressable
                          key={opt.id}
                          style={[
                            styles.accentTile,
                            { backgroundColor: opt.hex },
                            selected && {
                              borderWidth: 2,
                              borderColor: palette.accent,
                            },
                          ]}
                          onPress={() =>
                            applyListAccent(selected ? undefined : opt.hex)
                          }
                          accessibilityRole="radio"
                          accessibilityState={{ checked: selected }}
                          accessibilityLabel={t(opt.labelKey)}
                        >
                          {selected ? (
                            <Check size={14} color="#ffffff" strokeWidth={3} />
                          ) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}
            </ScrollView>
          ) : mode === "group" ? (
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.subListBody}
            >
              {currentGroupId ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.menuRow,
                    pressed && { backgroundColor: palette.bgGrouped },
                  ]}
                  onPress={() => {
                    onMoveToGroup?.(undefined);
                    closeAll();
                  }}
                >
                  <FolderMinus size={20} color={palette.textSecondary} />
                  <Text style={[styles.menuRowText, { color: palette.text, flex: 1 }]}>
                    {t("list.removeFromGroup")}
                  </Text>
                </Pressable>
              ) : null}
              {groups.map((g) => {
                const selected = g.id === currentGroupId;
                return (
                  <Pressable
                    key={g.id}
                    style={({ pressed }) => [
                      styles.menuRow,
                      pressed && { backgroundColor: palette.bgGrouped },
                    ]}
                    onPress={() => {
                      onMoveToGroup?.(g.id);
                      closeAll();
                    }}
                  >
                    <Folder size={20} color={palette.accent} />
                    <Text
                      style={[styles.menuRowText, { color: palette.text, flex: 1 }]}
                    >
                      {g.name}
                    </Text>
                    {selected ? (
                      <Check size={19} color={palette.accent} strokeWidth={2.5} />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : (
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.subListBody}
            >
              {canManageList ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.menuRow,
                    pressed && { backgroundColor: palette.bgGrouped },
                  ]}
                  onPress={openRename}
                >
                  <Edit3 size={20} color={palette.textSecondary} />
                  <Text style={[styles.menuRowText, { color: palette.text, flex: 1 }]}>
                    {t("list.rename")}
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                style={({ pressed }) => [
                  styles.menuRow,
                  pressed && { backgroundColor: palette.bgGrouped },
                ]}
                onPress={() => setMode("sort")}
              >
                <ArrowUpDown size={20} color={palette.textSecondary} />
                <Text style={[styles.menuRowText, { color: palette.text, flex: 1 }]}>
                  {t("sort.label")}
                </Text>
                <Text style={[styles.menuRowValue, { color: palette.textMuted }]}>
                  {currentSortLabel}
                </Text>
                <ChevronRight size={18} color={palette.textMuted} />
              </Pressable>

              {listId ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.menuRow,
                    pressed && { backgroundColor: palette.bgGrouped },
                  ]}
                  onPress={() => setMode("theme")}
                >
                  <Palette size={20} color={palette.textSecondary} />
                  <Text style={[styles.menuRowText, { color: palette.text, flex: 1 }]}>
                    {t("theme.listAccent")}
                  </Text>
                  <ChevronRight size={18} color={palette.textMuted} />
                </Pressable>
              ) : null}

              {canManageList && groups.length > 0 && onMoveToGroup ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.menuRow,
                    pressed && { backgroundColor: palette.bgGrouped },
                  ]}
                  onPress={() => setMode("group")}
                >
                  <Folder size={20} color={palette.textSecondary} />
                  <Text style={[styles.menuRowText, { color: palette.text, flex: 1 }]}>
                    {t("list.moveToGroup")}
                  </Text>
                  {currentGroupName ? (
                    <Text
                      style={[styles.menuRowValue, { color: palette.textMuted }]}
                      numberOfLines={1}
                    >
                      {currentGroupName}
                    </Text>
                  ) : null}
                  <ChevronRight size={18} color={palette.textMuted} />
                </Pressable>
              ) : null}

              {canManageList ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.menuRow,
                    pressed && { backgroundColor: palette.bgGrouped },
                  ]}
                  onPress={confirmDelete}
                >
                  <Trash2 size={20} color={palette.danger} />
                  <Text style={[styles.menuRowText, { color: palette.danger, flex: 1 }]}>
                    {t("list.delete")}
                  </Text>
                </Pressable>
              ) : null}
            </ScrollView>
          )}
          </LiquidGlassSurface>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "flex-end",
  },
  backdropCentered: {
    justifyContent: "center",
  },
  sheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingTop: 10,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 10,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 12,
  },
  headerLeft: {
    width: 48,
    alignItems: "flex-start",
  },
  headerRight: {
    width: 48,
    alignItems: "flex-end",
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: "600",
  },
  subListBody: {
    paddingBottom: 8,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingHorizontal: 20,
    paddingVertical: 15,
  },
  menuRowText: {
    fontSize: 16.5,
  },
  menuRowValue: {
    fontSize: 14.5,
    maxWidth: 110,
  },
  themeBody: {
    paddingHorizontal: 18,
    paddingTop: 4,
    paddingBottom: 16,
  },
  sectionTitle: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  accentSection: {
    marginBottom: 16,
  },
  accentGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  accentTile: {
    width: "18%",
    height: 30,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  accentTileNone: {
    paddingHorizontal: 4,
  },
  accentNoneText: {
    fontSize: 12,
    fontWeight: "500",
  },
});
