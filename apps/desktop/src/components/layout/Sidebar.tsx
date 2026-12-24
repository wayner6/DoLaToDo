import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSystemDark } from "../../hooks/useSystemDark";
import { createPortal } from "react-dom";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  DEFAULT_LIST_ID,
  activeGroups,
  activeLists,
  displayListName,
  listAccentColor,
  profileDisplay,
  type MessageKey,
  type TaskGroup,
  type TaskList,
  type ToggleableSmartViewId,
} from "@macrohard-todo/core";
import {
  isSmartViewVisible,
  listCounts,
  listSections,
  moveGroupId,
  moveList,
  smartCounts,
  syncStatusView,
  UNGROUPED_SECTION_KEY,
} from "@macrohard-todo/core";
import { splitLeadingEmoji } from "@macrohard-todo/core";
import { focusTaskRow } from "../../utils/rowFocus";
import { useI18n } from "../../hooks/useI18n";
import { useStore } from "../../store/useStore";
import { useAvatar } from "../../hooks/useAvatar";
import { assetUrl } from "../../theme/themes";
import {
  AllIcon,
  CalendarDaysIcon,
  CalendarIcon,
  CheckSmallIcon,
  ChevronRightIcon,
  CloudIcon,
  CompletedIcon,
  EditIcon,
  FolderIcon,
  GroupIcon,
  HomeIcon,
  ListLinesIcon,
  NewGroupIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  StarOutlineIcon,
  SunIcon,
  SunriseIcon,
  TagIcon,
  TrashIcon,
  UngroupIcon,
} from "../ui/icons";
import { GroupRow } from "./GroupRow";

const SMART_ITEMS: readonly {
  id: ToggleableSmartViewId;
  labelKey: MessageKey;
  Icon: typeof StarOutlineIcon;
  color: string;
}[] = [
  {
    id: "tomorrow",
    labelKey: "view.tomorrow",
    Icon: SunriseIcon,
    color: "var(--accent)",
  },
  {
    id: "important",
    labelKey: "view.important",
    Icon: StarOutlineIcon,
    color: "var(--text-secondary)",
  },
  {
    id: "planned",
    labelKey: "view.planned",
    Icon: CalendarIcon,
    color: "var(--text-secondary)",
  },
  {
    id: "calendar",
    labelKey: "view.calendar",
    Icon: CalendarDaysIcon,
    color: "var(--accent)",
  },
  { id: "all", labelKey: "view.all", Icon: AllIcon, color: "var(--smart-red)" },
  {
    id: "completed",
    labelKey: "view.completed",
    Icon: CompletedIcon,
    color: "var(--smart-red)",
  },
];

const UNGROUPED_KEY = UNGROUPED_SECTION_KEY;

export function Sidebar({
  collapsed = false,
  onExpand,
}: {
  collapsed?: boolean;
  onExpand?: () => void;
}) {
  const { locale, t } = useI18n();
  const db = useStore((s) => s.db);
  const view = useStore((s) => s.view);
  const query = useStore((s) => s.query);
  const setQuery = useStore((s) => s.setQuery);
  const setView = useStore((s) => s.setView);
  const openSettings = useStore((s) => s.openSettings);
  const updateSettings = useStore((s) => s.updateSettings);
  const openDialog = useStore((s) => s.openDialog);
  const confirmDelete = useStore((s) => s.confirmDelete);
  const sync = useStore((s) => s.sync);
  const syncPending = useStore((s) => s.syncPending);
  const addList = useStore((s) => s.addList);
  const renameList = useStore((s) => s.renameList);
  const deleteList = useStore((s) => s.deleteList);
  const addGroup = useStore((s) => s.addGroup);
  const renameGroup = useStore((s) => s.renameGroup);
  const reorderGroups = useStore((s) => s.reorderGroups);
  const deleteGroup = useStore((s) => s.deleteGroup);
  const toggleGroupCollapsed = useStore((s) => s.toggleGroupCollapsed);
  const reorganizeLists = useStore((s) => s.reorganizeLists);
  const { avatarUrl, pickAvatar: pickAvatarFile } = useAvatar();
  const profile = profileDisplay(db);

  const allLists = useMemo(() => activeLists(db), [db]);
  const lists = useMemo(
    () => allLists.filter((l) => l.id !== DEFAULT_LIST_ID),
    [allLists],
  );
  const defaultList = useMemo(
    () => allLists.find((l) => l.id === DEFAULT_LIST_ID),
    [allLists],
  );
  const systemDark = useSystemDark();
  const isDark =
    db.settings.theme === "dark" ||
    (db.settings.theme === "system" && systemDark);
  const defaultListAccent =
    defaultList?.theme?.accent ||
    defaultList?.theme?.color ||
    defaultList?.theme?.preset
      ? listAccentColor(defaultList.theme, isDark)
      : undefined;
  const groups = useMemo(() => activeGroups(db), [db]);
  const collapsedGroups = db.settings.collapsedGroups ?? [];
  const counts = useMemo(() => smartCounts(db), [db]);
  const perList = useMemo(() => listCounts(db), [db]);

  const sections = useMemo(() => {
    const listMap = new Map(lists.map((list) => [list.id, list]));
    const toLists = (ids: string[]): TaskList[] => {
      const out: TaskList[] = [];
      for (const id of ids) {
        const list = listMap.get(id);
        if (list) out.push(list);
      }
      return out;
    };
    const built = listSections(lists, groups);
    const byGroup = new Map<string, TaskList[]>();
    for (const section of built) {
      if (section.groupId) byGroup.set(section.groupId, toLists(section.ids));
    }
    const ungrouped = built.find((section) => section.key === UNGROUPED_KEY);
    return { ungrouped: toLists(ungrouped?.ids ?? []), byGroup };
  }, [lists, groups]);

  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [autoRenameId, setAutoRenameId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [draggingGroup, setDraggingGroup] = useState<string | null>(null);
  /** 正在拖动的列表是否已属于某个分组（只有它需要「拖出分组」落点） */
  const [draggingNested, setDraggingNested] = useState(false);
  const [dragOverGroup, setDragOverGroup] = useState<string | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const addRowRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (adding) addRowRef.current?.scrollIntoView({ block: "nearest" });
  }, [adding]);

  useEffect(() => {
    if (!accountOpen) return;
    const onDown = (event: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(event.target as Node)) {
        setAccountOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setAccountOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [accountOpen]);

  const pickAvatar = async () => {
    setAccountOpen(false);
    await pickAvatarFile();
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const groupKeyFor = (id: string): string | null => {
    if (id.startsWith("group:")) return id.slice("group:".length);
    const list = lists.find((l) => l.id === id);
    if (!list) return null;
    return list.groupId && groups.some((g) => g.id === list.groupId)
      ? list.groupId
      : UNGROUPED_KEY;
  };

  const onDragStart = (event: DragStartEvent) => {
    const activeId = String(event.active.id);
    const isGroup = activeId.startsWith("group:");
    setDragging(true);
    setDraggingGroup(
      isGroup ? activeId.slice("group:".length) : null,
    );
    const activeList = isGroup
      ? undefined
      : lists.find((list) => list.id === activeId);
    setDraggingNested(
      Boolean(
        activeList?.groupId &&
          groups.some((group) => group.id === activeList.groupId),
      ),
    );
  };

  const onDragOver = (event: DragOverEvent) => {
    const overId = event.over ? String(event.over.id) : null;
    const key = overId ? groupKeyFor(overId) : null;
    // 拖动分组时，悬停在自己的区块上不显示落点高亮
    setDragOverGroup(draggingGroup && key === draggingGroup ? null : key);
  };

  const onDragCancel = () => {
    setDragging(false);
    setDraggingGroup(null);
    setDraggingNested(false);
    setDragOverGroup(null);
  };

  const onDragEnd = (event: DragEndEvent) => {
    setDragging(false);
    setDraggingGroup(null);
    setDraggingNested(false);
    setDragOverGroup(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const activeId = String(active.id);
    const overId = String(over.id);

    if (activeId.startsWith("group:")) {
      const activeGroupId = activeId.slice("group:".length);
      const overGroupId = groupKeyFor(overId);
      // 分组只能落在另一个分组上；列表会映射为其所属分组
      if (!overGroupId || overGroupId === UNGROUPED_KEY) return;
      const next = moveGroupId(
        groups.map((group) => group.id),
        activeGroupId,
        overGroupId,
      );
      if (next) reorderGroups(next);
      return;
    }

    const moved = moveList(listSections(lists, groups), activeId, overId);
    if (!moved) return;
    const entries = moved.flatMap((section) =>
      section.ids.map((id) => ({ id, groupId: section.groupId })),
    );
    reorganizeLists(entries);
  };

  const createGroup = () => {
    const id = addGroup();
    setAutoRenameId(id);
  };

  const syncView = syncStatusView({ sync, syncPending, settings: db.settings });
  const syncStatusText = !syncView
    ? t("settings.notConfigured")
    : syncView.tone === "ok" && db.settings.lastSyncAt
      ? `${t(syncView.key)} ${new Date(db.settings.lastSyncAt).toLocaleTimeString(
          locale,
          { hour: "2-digit", minute: "2-digit" },
        )}`
      : t(syncView.key);

  const addListToGroup = (groupId: string) => {
    if (collapsedGroups.includes(groupId)) toggleGroupCollapsed(groupId);
    const id = addList(t("list.untitled"), groupId);
    if (id) setView({ type: "list", id });
  };

  // Enter 与失焦都提交；空白名称视为取消
  const commitNewList = () => {
    const name = newName.trim();
    setAdding(false);
    setNewName("");
    if (!name) return;
    const id = addList(name);
    if (id) setView({ type: "list", id });
  };

  const moveListToGroup = (listId: string, groupId?: string) => {
    if (groupId && collapsedGroups.includes(groupId)) {
      toggleGroupCollapsed(groupId);
    }
    const moved = moveList(
      listSections(lists, groups),
      listId,
      `group:${groupId ?? UNGROUPED_SECTION_KEY}`,
    );
    if (!moved) return;
    const entries = moved.flatMap((section) =>
      section.ids.map((id) => ({ id, groupId: section.groupId })),
    );
    reorganizeLists(entries);
  };

  const listRow = (list: TaskList) => (
    <SortableListRow
      key={list.id}
      list={list}
      count={perList[list.id] ?? 0}
      active={view.type === "list" && view.id === list.id}
      groups={groups}
      onRename={(name) => renameList(list.id, name)}
      onDelete={() =>
        confirmDelete({
          title: t("list.deleteTitle"),
          message: t("list.deleteMessage", { name: list.name }),
          confirmLabel: t("common.delete"),
          danger: true,
          onConfirm: () => deleteList(list.id),
        })
      }
      onMoveToGroup={(groupId) => moveListToGroup(list.id, groupId)}
      onSelect={() => setView({ type: "list", id: list.id })}
    />
  );

  if (collapsed) {
    const defaultListName = defaultList
      ? displayListName(defaultList, locale)
      : t("list.defaultName");
    return (
      <aside
        className="sidebar sidebar-rail"
        aria-label={t("desktop.sidebarExpand")}
      >
        <button
          type="button"
          className="sidebar-rail-btn"
          onClick={onExpand}
          title={t("desktop.sidebarExpand")}
          aria-label={t("desktop.sidebarExpand")}
          aria-expanded={false}
        >
          <PanelLeftOpenIcon size={16} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          className="sidebar-rail-logo"
          onClick={onExpand}
          title={t("desktop.sidebarToggleShortcut")}
          aria-label={t("desktop.sidebarExpand")}
        >
          <img src={avatarUrl ?? assetUrl("logo.png")} alt="" />
        </button>
        <div className="sidebar-divider" />
        <div className="sidebar-rail-nav">
          <button
            type="button"
            className={`sidebar-rail-btn ${
              view.type === "smart" && view.id === "all" ? "active" : ""
            }`}
            onClick={() => setView({ type: "smart", id: "all" })}
            title={t("view.all")}
            aria-label={t("view.all")}
          >
            <SunIcon size={16} strokeWidth={1.5} style={{ color: "#f97316" }} />
            {counts.all > 0 ? (
              <span className="sidebar-rail-badge">
                {counts.all > 99 ? "99+" : counts.all}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            className={`sidebar-rail-btn ${
              view.type === "smart" && view.id === "calendar" ? "active" : ""
            }`}
            onClick={() => setView({ type: "smart", id: "calendar" })}
            title={t("view.calendar")}
            aria-label={t("view.calendar")}
          >
            <CalendarDaysIcon size={16} strokeWidth={1.5} style={{ color: "#0a84ff" }} />
          </button>
          <button
            type="button"
            className={`sidebar-rail-btn ${
              view.type === "smart" && view.id === "important" ? "active" : ""
            }`}
            onClick={() => setView({ type: "smart", id: "important" })}
            title={t("view.important")}
            aria-label={t("view.important")}
          >
            <StarOutlineIcon size={16} strokeWidth={1.5} style={{ color: "#f59e0b" }} />
            {counts.important > 0 ? (
              <span className="sidebar-rail-badge">
                {counts.important > 99 ? "99+" : counts.important}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            className={`sidebar-rail-btn ${
              view.type === "smart" && view.id === "tags" ? "active" : ""
            }`}
            onClick={() => setView({ type: "smart", id: "tags" })}
            title={t("view.tags")}
            aria-label={t("view.tags")}
          >
            <TagIcon size={16} strokeWidth={1.5} style={{ color: "#8b5cf6" }} />
            {counts.tags > 0 ? (
              <span className="sidebar-rail-badge">
                {counts.tags > 99 ? "99+" : counts.tags}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            className={`sidebar-rail-btn ${
              view.type === "smart" && view.id === "completed" ? "active" : ""
            }`}
            onClick={() => setView({ type: "smart", id: "completed" })}
            title={t("view.completed")}
            aria-label={t("view.completed")}
          >
            <CompletedIcon size={16} strokeWidth={1.5} style={{ color: "#10b981" }} />
          </button>
          <button
            type="button"
            className={`sidebar-rail-btn ${
              view.type === "smart" && view.id === "trash" ? "active" : ""
            }`}
            onClick={() => setView({ type: "smart", id: "trash" })}
            title={t("view.trash")}
            aria-label={t("view.trash")}
          >
            <TrashIcon size={16} strokeWidth={1.5} style={{ color: "#ef4444" }} />
            {counts.trash > 0 ? (
              <span className="sidebar-rail-badge">
                {counts.trash > 99 ? "99+" : counts.trash}
              </span>
            ) : null}
          </button>
        </div>
        <div className="sidebar-rail-spacer" />
        <button
          type="button"
          className="sidebar-rail-btn"
          onClick={() => openSettings()}
          title={t("settings.title")}
          aria-label={t("settings.title")}
        >
          <SettingsIcon size={16} strokeWidth={1.5} />
        </button>
      </aside>
    );
  }

  return (
    <aside className={`sidebar ${dragging ? "drag-active" : ""}`}>
      <div className="brand-wrap" ref={accountRef}>
        <div
          className="brand"
          role="button"
          tabIndex={0}
          onClick={() => setAccountOpen((open) => !open)}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              setAccountOpen((open) => !open);
            }
          }}
          aria-haspopup="menu"
          aria-expanded={accountOpen}
        >
          <button
            type="button"
            className={`brand-logo brand-avatar ${
              avatarUrl ? "has-photo" : "has-logo"
            }`}
            title={t("settings.changeAvatar")}
            onClick={(event) => {
              event.stopPropagation();
              void pickAvatar();
            }}
          >
            {avatarUrl ? (
              <img src={avatarUrl} alt="" />
            ) : (
              <img src={assetUrl("logo.png")} alt="" />
            )}
          </button>
          <div className="brand-text">
            <div className="brand-name">{profile.name}</div>
            {profile.subtitle ? (
              <div className="brand-sub">{profile.subtitle}</div>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          className="sidebar-collapse-btn"
          onClick={(event) => {
            event.stopPropagation();
            updateSettings({ sidebarCollapsed: true });
          }}
          title={t("desktop.sidebarToggleShortcut")}
          aria-label={t("desktop.sidebarCollapse")}
          aria-expanded={!collapsed}
        >
          <PanelLeftCloseIcon size={16} strokeWidth={1.5} />
        </button>
        {accountOpen ? (
          <div className="menu account-menu" role="menu">
            <div className="account-head">
              <div className="account-title">{profile.name}</div>
              {profile.subtitle ? (
                <div className="account-sub">{profile.subtitle}</div>
              ) : null}
            </div>
            <div className="sep" />
            <button
              role="menuitem"
              onClick={() => {
                setAccountOpen(false);
                openDialog("sync");
              }}
            >
              <CloudIcon />
              <span>{t("sync.short")}</span>
              <span className="account-status">{syncStatusText}</span>
            </button>
            <button
              role="menuitem"
              onClick={() => {
                setAccountOpen(false);
                openSettings();
              }}
            >
              <SettingsIcon />
              <span>{t("settings.title")}</span>
            </button>
          </div>
        ) : null}
      </div>

      <div className="sidebar-search">
        <div className="search-box">
          <input
            value={query}
            placeholder={t("common.search")}
            aria-label={t("common.search")}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setQuery("");
                e.currentTarget.blur();
              } else if (e.key === "ArrowDown" && focusTaskRow()) {
                e.preventDefault();
              }
            }}
          />
          <SearchIcon />
        </div>
      </div>

      <div className="sidebar-scroll">
        {/* 核心 3 入口：待办（唯一主入口） / 日历 / 优先级 */}
        <div
          className={`nav-item ${
            view.type === "smart" && view.id === "all" ? "active" : ""
          }`}
          onClick={() => setView({ type: "smart", id: "all" })}
        >
          <span className="nav-icon" style={{ color: "#f97316" }}>
            <SunIcon size={16} strokeWidth={1.5} />
          </span>
          <span className="nav-label">{t("view.all")}</span>
          {counts.all > 0 ? <span className="nav-count">{counts.all}</span> : null}
        </div>

        <div
          className={`nav-item ${
            view.type === "smart" && view.id === "calendar" ? "active" : ""
          }`}
          onClick={() => setView({ type: "smart", id: "calendar" })}
        >
          <span className="nav-icon" style={{ color: "#0a84ff" }}>
            <CalendarDaysIcon size={16} strokeWidth={1.5} />
          </span>
          <span className="nav-label">{t("view.calendar")}</span>
        </div>

        <div
          className={`nav-item ${
            view.type === "smart" && view.id === "important" ? "active" : ""
          }`}
          onClick={() => setView({ type: "smart", id: "important" })}
        >
          <span className="nav-icon" style={{ color: "#f59e0b" }}>
            <StarOutlineIcon size={16} strokeWidth={1.5} />
          </span>
          <span className="nav-label">{t("view.important")}</span>
          {counts.important > 0 ? (
            <span className="nav-count">{counts.important}</span>
          ) : null}
        </div>
        <div
          className={`nav-item ${
            view.type === "smart" && view.id === "tags" ? "active" : ""
          }`}
          onClick={() => setView({ type: "smart", id: "tags" })}
        >
          <span className="nav-icon" style={{ color: "#8b5cf6" }}>
            <TagIcon size={16} strokeWidth={1.5} />
          </span>
          <span className="nav-label">{t("view.tags")}</span>
          {counts.tags > 0 ? (
            <span className="nav-count">{counts.tags}</span>
          ) : null}
        </div>

        <div className="sidebar-divider" />

        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={onDragStart}
          onDragOver={onDragOver}
          onDragEnd={onDragEnd}
          onDragCancel={onDragCancel}
        >
          <div className="group-section ungrouped">
            <SectionDropZone
              id={`group:${UNGROUPED_KEY}`}
              // 只有拖动「已分组」的列表时才需要「拖出分组」落点；
              // 拖动分组或未分组列表时不显示，避免无效提示。
              visible={dragging && !draggingGroup && draggingNested}
              active={
                !draggingGroup &&
                draggingNested &&
                dragOverGroup === UNGROUPED_KEY
              }
            />
            <SortableContext
              items={sections.ungrouped.map((l) => l.id)}
              strategy={verticalListSortingStrategy}
            >
              {sections.ungrouped.map(listRow)}
            </SortableContext>
          </div>

          <SortableContext
            items={groups.map((group) => `group:${group.id}`)}
            strategy={verticalListSortingStrategy}
          >
            {groups.map((group) => {
              const groupLists = sections.byGroup.get(group.id) ?? [];
              return (
                <GroupRow
                  key={group.id}
                  group={group}
                  collapsed={collapsedGroups.includes(group.id)}
                  empty={groupLists.length === 0}
                  dropTarget={dragOverGroup === group.id}
                  autoRename={autoRenameId === group.id}
                  onRenameHandled={() => setAutoRenameId(null)}
                  onToggle={() => toggleGroupCollapsed(group.id)}
                  onRename={(name) => renameGroup(group.id, name)}
                  onDelete={() => {
                    if (groupLists.length === 0) {
                      confirmDelete({
                        title: t("group.deleteTitle"),
                        message: t("group.deleteMessage", { name: group.name }),
                        confirmLabel: t("common.delete"),
                        danger: true,
                        onConfirm: () => deleteGroup(group.id),
                      });
                    } else {
                      deleteGroup(group.id);
                    }
                  }}
                  onAddList={() => addListToGroup(group.id)}
                >
                  <SortableContext
                    items={groupLists.map((l) => l.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    {groupLists.map(listRow)}
                  </SortableContext>
                </GroupRow>
              );
            })}
          </SortableContext>

          {adding ? (
            <div ref={addRowRef} className="nav-item" style={{ background: "var(--hover)" }}>
              <span className="nav-icon">
                <span
                  className="nav-list-glyph"
                  style={{ color: "var(--accent)" }}
                >
                  <ListLinesIcon size={16} strokeWidth={1.5} />
                </span>
              </span>
              <input
                autoFocus
                className="step-input"
                placeholder={t("list.nameLabel")}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitNewList();
                  } else if (e.key === "Escape") {
                    setAdding(false);
                    setNewName("");
                  }
                }}
                onBlur={commitNewList}
              />
            </div>
          ) : null}
        </DndContext>

        {lists.length > 0 || groups.length > 0 || adding ? (
          <div className="sidebar-divider" />
        ) : null}

        {/* 底部存档区：已完成 + 回收站 */}
        <div
          className={`nav-item ${
            view.type === "smart" && view.id === "completed" ? "active" : ""
          }`}
          onClick={() => setView({ type: "smart", id: "completed" })}
        >
          <span className="nav-icon" style={{ color: "#10b981" }}>
            <CompletedIcon size={16} strokeWidth={1.5} />
          </span>
          <span className="nav-label">{t("view.completed")}</span>
        </div>

        <div
          className={`nav-item ${
            view.type === "smart" && view.id === "trash" ? "active" : ""
          }`}
          onClick={() => setView({ type: "smart", id: "trash" })}
        >
          <span className="nav-icon" style={{ color: "#ef4444" }}>
            <TrashIcon size={16} strokeWidth={1.5} />
          </span>
          <span className="nav-label">{t("view.trash")}</span>
          {counts.trash > 0 ? (
            <span className="nav-count">{counts.trash}</span>
          ) : null}
        </div>
      </div>

      <div className="sidebar-footer">
        {syncView ? (
          <button
            type="button"
            className={`sidebar-sync tone-${syncView.tone}`}
            title={sync.error ?? t("sync.short")}
            onClick={() => openDialog("sync")}
          >
            <CloudIcon size={13} strokeWidth={1.6} />
            <span role="status">{syncStatusText}</span>
          </button>
        ) : null}
        <div className="sidebar-new-row">
          <button
            className="sidebar-action"
            onClick={() => {
              setNewName("");
              setAdding(true);
            }}
          >
            <PlusIcon />
            <span>{t("list.new")}</span>
          </button>
          <button
            className="sidebar-action icon-only"
            title={t("group.createNew")}
            aria-label={t("group.createNew")}
            onClick={createGroup}
          >
            <NewGroupIcon strokeWidth={1.5} />
          </button>
          <button
            className="sidebar-action icon-only"
            title={`${t("settings.title")} (Ctrl+,)`}
            aria-label={t("settings.title")}
            onClick={() => openSettings()}
          >
            <SettingsIcon size={16} strokeWidth={1.6} />
          </button>
        </div>
      </div>
    </aside>
  );
}

function SectionDropZone({
  id,
  visible,
  active,
}: {
  id: string;
  visible: boolean;
  active: boolean;
}) {
  const { setNodeRef } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      className={`group-drop-zone ${visible ? "can-drop" : ""} ${active ? "over" : ""}`}
      aria-hidden
    />
  );
}

function SortableListRow({
  list,
  count,
  active,
  groups,
  onSelect,
  onRename,
  onDelete,
  onMoveToGroup,
}: {
  list: TaskList;
  count: number;
  active: boolean;
  groups: TaskGroup[];
  onSelect: () => void;
  onRename: (name: string) => void;
  onDelete: () => void;
  onMoveToGroup: (groupId?: string) => void;
}) {
  const { t } = useI18n();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: list.id });
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [submenuTop, setSubmenuTop] = useState(-4);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(list.name);
  const menuRef = useRef<HTMLDivElement>(null);
  const flyoutRef = useRef<HTMLDivElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!moveOpen || !flyoutRef.current || !submenuRef.current) return;
    const flyRect = flyoutRef.current.getBoundingClientRect();
    const subHeight = submenuRef.current.offsetHeight;
    const margin = 8;
    const desiredTop = flyRect.top - 4;
    const clampedTop = Math.max(
      margin,
      Math.min(desiredTop, window.innerHeight - subHeight - margin),
    );
    setSubmenuTop(clampedTop - flyRect.top);
  }, [moveOpen, groups.length, list.groupId]);
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.45 : 1,
  };

  useEffect(() => {
    if (!menuPos) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuPos(null);
        setMoveOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuPos(null);
        setMoveOpen(false);
      } else if (event.key === "Delete") {
        setMenuPos(null);
        setMoveOpen(false);
        onDelete();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuPos, onDelete]);

  const closeMenu = () => {
    setMenuPos(null);
    setMoveOpen(false);
  };

  const startRename = () => {
    setDraft(list.name);
    setEditing(true);
    closeMenu();
  };

  const finishRename = (commit: boolean) => {
    setEditing(false);
    if (!commit) return;
    const value = draft.trim();
    if (value && value !== list.name) onRename(value);
  };

  const display = splitLeadingEmoji(list.name);
  const iconEmoji = display.emoji ?? list.theme?.emoji;
  const label = display.emoji ? display.text || display.emoji : list.name;

  return (
    <>
      <div
        ref={setNodeRef}
        style={style}
        className={`nav-item ${active ? "active" : ""}`}
        onClick={onSelect}
        onContextMenu={(event) => {
          event.preventDefault();
          const width = 240;
          const height = 200;
          setMoveOpen(false);
          setMenuPos({
            x: Math.min(event.clientX, window.innerWidth - width),
            y: Math.min(event.clientY, window.innerHeight - height),
          });
        }}
        {...attributes}
        {...listeners}
      >
        <span className="nav-icon">
          {iconEmoji ? (
            <span className="nav-emoji">{iconEmoji}</span>
          ) : (
            <span
              className="nav-list-glyph"
              style={{
                color: listAccentColor(
                  list.theme,
                  document.documentElement.dataset.theme === "dark",
                ),
              }}
            >
              <ListLinesIcon size={16} strokeWidth={1.5} />
            </span>
          )}
        </span>
        {editing ? (
          <input
            className="nav-rename-input"
            autoFocus
            value={draft}
            aria-label={t("list.nameLabel")}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => finishRename(true)}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                finishRename(true);
              } else if (e.key === "Escape") {
                e.stopPropagation();
                finishRename(false);
              }
            }}
          />
        ) : (
          <span className="nav-label">{label}</span>
        )}
        <span className="nav-trailing">
          <span className="nav-count-slot">
            {count > 0 ? <span className="nav-count">{count}</span> : null}
          </span>
        </span>
      </div>

      {menuPos
        ? createPortal(
            <div
              ref={menuRef}
              className="menu list-menu"
              role="menu"
              aria-label={t("list.menuAria", { name: list.name })}
              style={{ position: "fixed", left: menuPos.x, top: menuPos.y }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
            >
              <button role="menuitem" onClick={startRename}>
                <EditIcon /> {t("list.rename")}
              </button>
              {groups.length > 0 ? (
                <div
                  ref={flyoutRef}
                  className="list-menu-flyout"
                  onMouseEnter={() => setMoveOpen(true)}
                  onMouseLeave={() => setMoveOpen(false)}
                >
                  <button
                    role="menuitem"
                    aria-haspopup="menu"
                    aria-expanded={moveOpen}
                    onClick={() => setMoveOpen((open) => !open)}
                  >
                    <FolderIcon /> {t("list.moveToEllipsis")}
                    <span className="menu-caret">
                      <ChevronRightIcon size={16} strokeWidth={1.5} />
                    </span>
                  </button>
                  {moveOpen ? (
                    <div
                      ref={submenuRef}
                      className="menu list-submenu"
                      style={{ top: submenuTop }}
                      role="menu"
                      aria-label={t("list.moveToGroup")}
                    >
                      {groups.map((group) => {
                        const current = list.groupId === group.id;
                        return (
                          <button
                            key={group.id}
                            role="menuitemradio"
                            aria-checked={current}
                            onClick={() => {
                              closeMenu();
                              if (!current) onMoveToGroup(group.id);
                            }}
                          >
                            <GroupIcon />
                            <span>{group.name}</span>
                            {current ? (
                              <span className="menu-check">
                                <CheckSmallIcon size={14} strokeWidth={2} />
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                      {list.groupId ? (
                        <button
                          role="menuitem"
                          onClick={() => {
                            closeMenu();
                            onMoveToGroup(undefined);
                          }}
                        >
                          <UngroupIcon /> {t("list.removeFromGroup")}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
              <div className="sep" />
              <button
                role="menuitem"
                className="danger"
                onClick={() => {
                  closeMenu();
                  onDelete();
                }}
              >
                <TrashIcon /> {t("list.delete")}
                <span className="menu-hint">Delete</span>
              </button>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
