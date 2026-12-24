import { useMemo, useState } from "react";
import {
  Alert,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LiquidGlassSurface } from "../src/components/LiquidGlassSurface";
import {
  AlertTriangle,
  Calendar,
  CalendarDays,
  CheckCircle2,
  Cloud,
  Edit3,
  FolderMinus,
  FolderPlus,
  Home,
  Infinity as InfinityIcon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Star,
  Sun,
  Sunrise,
  Tag,
  Trash2,
  X,
} from "lucide-react-native";
import {
  DEFAULT_LIST_ID,
  activeGroups,
  activeLists,
  displayListName,
  isSmartViewVisible,
  listAccentColor,
  listCounts,
  listSections,
  moveGroupId,
  profileDisplay,
  smartCounts,
  type ListSection,
  type MessageKey,
  type SmartViewId,
  type TaskGroup,
  type ToggleableSmartViewId,
  syncStatusView,
} from "@macrohard-todo/core";
import { ActionSheet } from "../src/components/ActionSheet";
import { DraggableListSection } from "../src/components/DraggableListSection";
import { GlassCanvas } from "../src/components/GlassCanvas";
import { NameCard } from "../src/components/NameCard";
import { useI18n } from "../src/hooks/useI18n";
import { useMobileStore } from "../src/store/useMobileStore";
import { useAvatar } from "../src/hooks/useAvatar";
import { APP_LOGO } from "../src/theme/backgrounds";
import { usePalette } from "../src/theme/colors";

const SMART_ITEMS: {
  id: SmartViewId;
  labelKey: MessageKey;
  color: string;
  toggleable?: ToggleableSmartViewId;
}[] = [
  { id: "myday", labelKey: "view.myday", color: "#d9534f" },
  { id: "tomorrow", labelKey: "view.tomorrow", color: "#2564cf", toggleable: "tomorrow" },
  { id: "important", labelKey: "view.important", color: "#c239b3", toggleable: "important" },
  { id: "planned", labelKey: "view.planned", color: "#0f766e", toggleable: "planned" },
  { id: "calendar", labelKey: "view.calendar", color: "#2564cf", toggleable: "calendar" },
  { id: "all", labelKey: "view.all", color: "#4f46e5", toggleable: "all" },
  { id: "completed", labelKey: "view.completed", color: "#64748b", toggleable: "completed" },
];

function SmartIcon({ id, color }: { id: SmartViewId; color: string }) {
  switch (id) {
    case "myday":
      return <Sun size={21} color={color} />;
    case "tomorrow":
      return <Sunrise size={21} color={color} />;
    case "important":
      return <Star size={21} color={color} />;
    case "planned":
      return <Calendar size={21} color={color} />;
    case "calendar":
      return <CalendarDays size={21} color={color} />;
    case "all":
      return <InfinityIcon size={21} color={color} />;
    case "completed":
      return <CheckCircle2 size={21} color={color} />;
    case "trash":
      return <Trash2 size={21} color={color} />;
  }
}

export default function ListsHomeScreen() {
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const { locale, t } = useI18n();
  const db = useMobileStore((s) => s.db);
  const sync = useMobileStore((s) => s.sync);
  const syncPending = useMobileStore((s) => s.syncPending);
  const syncView = syncStatusView({ sync, syncPending, settings: db.settings });
  const loadWarning = useMobileStore((s) => s.loadWarning);
  const [warningDismissed, setWarningDismissed] = useState(false);
  const syncNow = useMobileStore((s) => s.syncNow);
  const addList = useMobileStore((s) => s.addList);
  const addGroup = useMobileStore((s) => s.addGroup);
  const renameGroup = useMobileStore((s) => s.renameGroup);
  const deleteGroup = useMobileStore((s) => s.deleteGroup);
  const reorganizeLists = useMobileStore((s) => s.reorganizeLists);
  const reorderGroups = useMobileStore((s) => s.reorderGroups);
  const toggleGroupCollapsed = useMobileStore((s) => s.toggleGroupCollapsed);
  const { avatarUri } = useAvatar();

  const [isDraggingList, setIsDraggingList] = useState(false);
  const [createKind, setCreateKind] = useState<"list" | "group" | null>(null);
  const [createInGroupId, setCreateInGroupId] = useState<string | undefined>(
    undefined,
  );
  const [draftName, setDraftName] = useState("");
  const [editingGroup, setEditingGroup] = useState<TaskGroup | null>(null);
  const [manageGroup, setManageGroup] = useState<{
    group: TaskGroup;
    hasLists: boolean;
  } | null>(null);

  const profile = useMemo(() => profileDisplay(db), [db]);
  const counts = useMemo(() => smartCounts(db), [db]);

  const listTaskCounts = useMemo(() => {
    const counts = listCounts(db);
    return new Map<string, number>(Object.entries(counts));
  }, [db]);

  const defaultList = useMemo(
    () => activeLists(db).find((l) => l.id === DEFAULT_LIST_ID),
    [db],
  );
  const customLists = useMemo(
    () => activeLists(db).filter((l) => l.id !== DEFAULT_LIST_ID),
    [db],
  );
  const groups = useMemo(() => activeGroups(db), [db]);
  const listMap = useMemo(
    () => new Map(customLists.map((l) => [l.id, l])),
    [customLists],
  );
  const groupMap = useMemo(
    () => new Map(groups.map((g) => [g.id, g])),
    [groups],
  );
  const sections = useMemo(
    () => listSections(customLists, groups),
    [customLists, groups],
  );
  const collapsed = useMemo(
    () => new Set(db.settings.collapsedGroups ?? []),
    [db.settings.collapsedGroups],
  );

  const handleCreateSubmit = () => {
    const trimmed = draftName.trim();
    if (!trimmed) return;
    if (editingGroup) {
      renameGroup(editingGroup.id, trimmed);
      setEditingGroup(null);
      setDraftName("");
      return;
    }
    if (createKind === "list") {
      const targetGroup = createInGroupId;
      const id = addList(trimmed, targetGroup);
      if (targetGroup && collapsed.has(targetGroup)) {
        toggleGroupCollapsed(targetGroup);
      }
      setCreateKind(null);
      setCreateInGroupId(undefined);
      setDraftName("");
      if (id) router.push(`/list/list:${id}`);
    } else if (createKind === "group") {
      addGroup(trimmed);
      setCreateKind(null);
      setDraftName("");
    }
  };

  const closeNameDialog = () => {
    setCreateKind(null);
    setCreateInGroupId(undefined);
    setEditingGroup(null);
  };

  const handleReorder = (nextSections: ListSection[], expandGroupId?: string) => {
    const entries = nextSections.flatMap((section) =>
      section.ids.map((listId) => ({ id: listId, groupId: section.groupId })),
    );
    reorganizeLists(entries);
    if (expandGroupId && collapsed.has(expandGroupId)) {
      toggleGroupCollapsed(expandGroupId);
    }
  };

  const handleReorderGroups = (activeId: string, overId: string) => {
    const next = moveGroupId(
      groups.map((group) => group.id),
      activeId,
      overId,
    );
    if (next) reorderGroups(next);
  };

  const confirmDeleteGroup = (group: TaskGroup, hasLists: boolean) => {
    // 非空分组「取消分组列表」与 PC 端一致，不破坏任何列表，直接执行
    if (hasLists || !db.settings.confirmBeforeDelete) {
      deleteGroup(group.id);
      return;
    }
    Alert.alert(
      t("group.deleteTitle"),
      t("group.deleteMessage", { name: group.name }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("common.delete"),
          style: "destructive",
          onPress: () => deleteGroup(group.id),
        },
      ],
    );
  };

  const handleRefresh = () => {
    if (!db.settings.webdavUrl || !db.settings.webdavUser) {
      Alert.alert(t("sync.notConfiguredTitle"), t("sync.notConfiguredBody"), [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("sync.goConfigure"), onPress: () => router.push("/sync") },
      ]);
      return;
    }
    void syncNow();
  };

  return (
    <GlassCanvas
      style={[
        styles.container,
        { paddingTop: insets.top },
      ]}
    >
      {/* 顶部用户栏 + 搜索 */}
      <View style={styles.topBar}>
        <Pressable
          style={styles.profileBtn}
          onPress={() => router.push("/settings")}
          accessibilityLabel={t("settings.openSettingsAria")}
        >
          <View
            style={[
              styles.avatar,
              avatarUri
                ? { borderColor: palette.border, backgroundColor: palette.bgGrouped }
                : { borderWidth: 0, borderRadius: 8, backgroundColor: "transparent" },
            ]}
          >
            <Image
              source={avatarUri ? { uri: avatarUri } : APP_LOGO}
              style={styles.avatarImg}
              resizeMode={avatarUri ? "cover" : "contain"}
            />
          </View>
          <View style={styles.profileTextWrap}>
            <Text
              style={[styles.profileName, { color: palette.text }]}
              numberOfLines={1}
            >
              {profile.name}
            </Text>
            {syncView?.tone === "busy" ? (
              <Text style={[styles.syncHint, { color: palette.accent }]}>
                {t(syncView.key)}
              </Text>
            ) : syncView && sync.error ? (
              <Pressable onPress={() => router.push("/sync")} hitSlop={6}>
                <Text
                  style={[
                    styles.syncHint,
                    {
                      color:
                        syncView.tone === "error" ? palette.danger : palette.textSecondary,
                    },
                  ]}
                >
                  {t(syncView.key)}
                </Text>
              </Pressable>
            ) : profile.subtitle ? (
              <Text
                style={[styles.syncHint, { color: palette.textSecondary }]}
                numberOfLines={1}
              >
                {profile.subtitle}
              </Text>
            ) : null}
          </View>
        </Pressable>

        <View style={styles.topActions}>
          <Pressable
            style={styles.searchBtn}
            onPress={() => {
              if (!db.settings.webdavUrl || !db.settings.webdavUser) {
                router.push("/sync");
              } else if (!sync.running) {
                void syncNow();
              }
            }}
            onLongPress={() => router.push("/sync")}
            hitSlop={10}
            accessibilityLabel={t("sync.openOrSyncAria")}
          >
            {db.settings.webdavUrl && db.settings.webdavUser ? (
              <RefreshCw
                size={20}
                color={sync.error ? palette.danger : palette.accent}
              />
            ) : (
              <Cloud size={21} color={palette.textSecondary} />
            )}
          </Pressable>

          <Pressable
            style={styles.searchBtn}
            onPress={() => router.push("/search")}
            hitSlop={10}
            accessibilityLabel={t("task.searchAria")}
          >
            <Search size={22} color={palette.accent} />
          </Pressable>

          <Pressable
            style={styles.searchBtn}
            onPress={() => router.push("/settings")}
            hitSlop={10}
            accessibilityLabel={t("settings.openSettingsAria")}
          >
            <Settings size={21} color={palette.textSecondary} />
          </Pressable>
        </View>
      </View>

      {/* 数据文件损坏恢复提示 */}
      {loadWarning && !warningDismissed ? (
        <View
          style={[
            styles.warningBanner,
            { backgroundColor: palette.warnBg, borderColor: palette.border },
          ]}
        >
          <AlertTriangle size={16} color={palette.warnText} />
          <Text style={[styles.warningText, { color: palette.warnText }]}>
            {loadWarning}
          </Text>
          <Pressable
            onPress={() => setWarningDismissed(true)}
            hitSlop={8}
            accessibilityLabel={t("common.close")}
          >
            <X size={15} color={palette.warnText} />
          </Pressable>
        </View>
      ) : null}

      <ScrollView
        style={styles.scroll}
        scrollEnabled={!isDraggingList}
        contentContainerStyle={{ paddingBottom: 24 }}
        refreshControl={
          <RefreshControl refreshing={sync.running} onRefresh={handleRefresh} />
        }
      >
        {/* 核心 3 入口：待办 / 日历 / 优先级（与桌面端完全统一） */}
        <Pressable
          style={styles.navRow}
          onPress={() => router.push("/list/smart:all")}
        >
          <View style={styles.navLeft}>
            <Sun size={21} color="#f97316" />
            <Text style={[styles.navLabel, { color: palette.text }]}>
              {t("view.all")}
            </Text>
          </View>
          {(counts.all ?? 0) > 0 ? (
            <Text style={[styles.countText, { color: palette.textMuted }]}>
              {counts.all}
            </Text>
          ) : null}
        </Pressable>

        <Pressable
          style={styles.navRow}
          onPress={() => router.push("/list/smart:calendar")}
        >
          <View style={styles.navLeft}>
            <CalendarDays size={21} color="#0a84ff" />
            <Text style={[styles.navLabel, { color: palette.text }]}>
              {t("view.calendar")}
            </Text>
          </View>
        </Pressable>

        <Pressable
          style={styles.navRow}
          onPress={() => router.push("/list/smart:important")}
        >
          <View style={styles.navLeft}>
            <Star size={21} color="#f59e0b" />
            <Text style={[styles.navLabel, { color: palette.text }]}>
              {t("view.important")}
            </Text>
          </View>
          {(counts.important ?? 0) > 0 ? (
            <Text style={[styles.countText, { color: palette.textMuted }]}>
              {counts.important}
            </Text>
          ) : null}
        </Pressable>

        <Pressable
          style={styles.navRow}
          onPress={() => router.push("/list/smart:tags")}
        >
          <View style={styles.navLeft}>
            <Tag size={21} color="#8b5cf6" />
            <Text style={[styles.navLabel, { color: palette.text }]}>
              {t("view.tags")}
            </Text>
          </View>
          {(counts.tags ?? 0) > 0 ? (
            <Text style={[styles.countText, { color: palette.textMuted }]}>
              {counts.tags}
            </Text>
          ) : null}
        </Pressable>

        <View style={[styles.divider, { backgroundColor: palette.border }]} />

        {/* 自定义列表与分组（长按列表拖动排序或移入/移出分组） */}
        <DraggableListSection
          sections={sections}
          listMap={listMap}
          groupMap={groupMap}
          collapsed={collapsed}
          listTaskCounts={listTaskCounts}
          onOpenList={(listId) => router.push(`/list/list:${listId}`)}
          onToggleGroup={toggleGroupCollapsed}
          onOpenGroupMenu={(group, hasLists) =>
            setManageGroup({ group, hasLists })
          }
          onDragStateChange={setIsDraggingList}
          onReorder={handleReorder}
          onReorderGroups={handleReorderGroups}
        />

        {customLists.length > 0 || groups.length > 0 ? (
          <View style={[styles.divider, { backgroundColor: palette.border }]} />
        ) : null}

        {/* 底部存档区：已完成 + 回收站 */}
        <Pressable
          style={styles.navRow}
          onPress={() => router.push("/list/smart:completed")}
        >
          <View style={styles.navLeft}>
            <CheckCircle2 size={21} color="#10b981" />
            <Text style={[styles.navLabel, { color: palette.text }]}>
              {t("view.completed")}
            </Text>
          </View>
        </Pressable>

        <Pressable
          style={styles.navRow}
          onPress={() => router.push("/list/smart:trash")}
        >
          <View style={styles.navLeft}>
            <Trash2 size={21} color="#ef4444" />
            <Text style={[styles.navLabel, { color: palette.text }]}>
              {t("view.trash")}
            </Text>
          </View>
          {(counts.trash ?? 0) > 0 ? (
            <Text style={[styles.countText, { color: palette.textMuted }]}>
              {counts.trash}
            </Text>
          ) : null}
        </Pressable>
      </ScrollView>

      {/* 固定底部操作栏：+ 新建列表 | 新建分组 */}
      <LiquidGlassSurface
        glassStyle="regular"
        fallbackBackgroundColor={palette.bg}
        style={[
          styles.bottomBar,
          {
            borderTopColor: palette.border,
            paddingBottom: Math.max(insets.bottom, 12),
          },
        ]}
      >
        <Pressable
          style={styles.newListBtn}
          onPress={() => {
            setDraftName("");
            setCreateInGroupId(undefined);
            setCreateKind("list");
          }}
        >
          <Plus size={22} color={palette.accent} />
          <Text style={[styles.newListText, { color: palette.accent }]}>
            {t("list.new")}
          </Text>
        </Pressable>

        <Pressable
          style={styles.newGroupBtn}
          onPress={() => {
            setDraftName("");
            setCreateInGroupId(undefined);
            setCreateKind("group");
          }}
          hitSlop={10}
          accessibilityLabel={t("group.new")}
        >
          <FolderPlus size={22} color={palette.accent} />
        </Pressable>
      </LiquidGlassSurface>

      {/* 分组右侧 ••• 管理菜单 */}
      <ActionSheet
        visible={Boolean(manageGroup)}
        title={manageGroup?.group.name}
        onClose={() => setManageGroup(null)}
        items={
          manageGroup
            ? [
                {
                  key: "new-list",
                  label: t("group.newListInGroup"),
                  icon: <Plus size={19} color={palette.textSecondary} />,
                  onPress: () => {
                    setDraftName("");
                    setCreateInGroupId(manageGroup.group.id);
                    setCreateKind("list");
                  },
                },
                {
                  key: "rename",
                  label: t("group.rename"),
                  icon: <Edit3 size={19} color={palette.textSecondary} />,
                  onPress: () => {
                    setDraftName(manageGroup.group.name);
                    setEditingGroup(manageGroup.group);
                  },
                },
                {
                  key: "delete",
                  label: manageGroup.hasLists
                    ? t("group.ungroupLists")
                    : t("group.deleteEmpty"),
                  icon: manageGroup.hasLists ? (
                    <FolderMinus size={19} color={palette.textSecondary} />
                  ) : (
                    <Trash2 size={19} color={palette.danger} />
                  ),
                  danger: !manageGroup.hasLists,
                  dividerBefore: true,
                  onPress: () =>
                    confirmDeleteGroup(manageGroup.group, manageGroup.hasLists),
                },
              ]
            : []
        }
      />

      {/* 新建 / 重命名 列表或分组弹窗 */}
      <Modal
        visible={createKind !== null || editingGroup !== null}
        transparent
        animationType="fade"
        onRequestClose={closeNameDialog}
      >
        <Pressable style={styles.modalBackdrop} onPress={closeNameDialog}>
          <NameCard
            title={
              editingGroup
                ? t("group.rename")
                : createKind === "group"
                  ? t("group.new")
                  : t("list.new")
            }
            value={draftName}
            onChangeText={setDraftName}
            placeholder={
              editingGroup || createKind === "group"
                ? t("group.newPlaceholder")
                : t("list.newPlaceholder")
            }
            cancelLabel={t("common.cancel")}
            confirmLabel={editingGroup ? t("common.save") : t("common.create")}
            onSubmit={handleCreateSubmit}
            onCancel={closeNameDialog}
          />
        </Pressable>
      </Modal>
    </GlassCanvas>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  profileBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minWidth: 0,
  },
  profileTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  warningBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 14,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  warningText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
  },
  avatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  avatarImg: {
    width: "100%",
    height: "100%",
  },
  profileName: {
    fontSize: 18,
    fontWeight: "600",
  },
  syncHint: {
    fontSize: 11.5,
  },
  topActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  searchBtn: {
    padding: 4,
  },
  scroll: { flex: 1 },
  navRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 13,
  },
  navLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
  navLabel: {
    fontSize: 16.5,
  },
  countText: {
    fontSize: 14,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 18,
    marginVertical: 8,
  },
  bottomBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  newListBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  newListText: {
    fontSize: 16,
    fontWeight: "500",
  },
  newGroupBtn: {
    padding: 4,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
  },
});
