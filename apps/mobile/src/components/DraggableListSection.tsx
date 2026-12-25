import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import {
  ChevronDown,
  ChevronRight,
  ListTodo,
  MoreHorizontal,
} from "lucide-react-native";
import {
  UNGROUPED_SECTION_KEY,
  listAccentColor,
  splitLeadingEmoji,
  type ListSection,
  type TaskGroup,
  type TaskList,
} from "@dolatodo/core";
import { useI18n } from "../hooks/useI18n";
import { usePalette } from "../theme/colors";
import { GroupIcon } from "./GroupIcon";

type Palette = ReturnType<typeof usePalette>;

const ROW_HEIGHT = 48;
/** 目标判定模式：0=原位/无 1=挤出空位重排 2=移入其他分组 */
const DROP_NONE = 0;
const DROP_REORDER = 1;
const DROP_INTO_GROUP = 2;

type GroupBlockMap = Record<string, { start: number; end: number }>;

/**
 * 分组拖拽时整块让位的位移：
 * - 被拖分组整体隐藏（交给浮层展示）
 * - 向下拖动时，被拖块与目标块之间的行整体上移一个块高，目标块后空出落点
 * - 向上拖动时，目标块与被拖块之间的行整体下移一个块高，目标块前空出落点
 */
function groupBlockShift(
  index: number,
  active: number,
  target: number,
  rowMeta: { isGroup: number; groupId: string }[],
  blockMap: GroupBlockMap,
): { y: number; hidden: boolean } {
  "worklet";
  if (active < 0 || target < 0) return { y: 0, hidden: false };
  const activeId = rowMeta[active]?.groupId ?? "";
  const targetId = rowMeta[target]?.groupId ?? "";
  const activeBlock = blockMap[activeId];
  const targetBlock = blockMap[targetId];
  if (!activeBlock || !targetBlock) return { y: 0, hidden: false };

  const myId = rowMeta[index]?.groupId ?? "";
  if (myId === activeId) return { y: 0, hidden: true };

  const height = (activeBlock.end - activeBlock.start + 1) * ROW_HEIGHT;
  if (active < target) {
    if (index > activeBlock.end && index <= targetBlock.end) {
      return { y: -height, hidden: false };
    }
  } else if (active > target) {
    if (index >= targetBlock.start && index < activeBlock.start) {
      return { y: height, hidden: false };
    }
  }
  return { y: 0, hidden: false };
}

type FlatRow =
  | {
      kind: "list";
      key: string;
      list: TaskList;
      groupId?: string;
    }
  | {
      kind: "group";
      key: string;
      group: TaskGroup;
      isCollapsed: boolean;
      childCount: number;
    };

interface DraggingInfo {
  fromIndex: number;
  list: TaskList;
  nested: boolean;
  count: number;
}

interface DraggableListSectionProps {
  sections: ListSection[];
  listMap: Map<string, TaskList>;
  groupMap: Map<string, TaskGroup>;
  collapsed: Set<string>;
  listTaskCounts: Map<string, number>;
  onOpenList: (listId: string) => void;
  onToggleGroup: (groupId: string) => void;
  onOpenGroupMenu: (group: TaskGroup, hasLists: boolean) => void;
  onDragStateChange: (dragging: boolean) => void;
  onReorder: (nextSections: ListSection[], expandGroupId?: string) => void;
  onReorderGroups: (activeId: string, overId: string) => void;
}

export function DraggableListSection({
  sections,
  listMap,
  groupMap,
  collapsed,
  listTaskCounts,
  onOpenList,
  onToggleGroup,
  onOpenGroupMenu,
  onDragStateChange,
  onReorder,
  onReorderGroups,
}: DraggableListSectionProps) {
  const palette = usePalette();
  const [dragging, setDragging] = useState<DraggingInfo | null>(null);
  const [groupDragging, setGroupDragging] = useState(false);
  const [groupDragInfo, setGroupDragInfo] = useState<{
    index: number;
    group: TaskGroup;
  } | null>(null);

  const flatRows = useMemo<FlatRow[]>(() => {
    const out: FlatRow[] = [];
    for (const section of sections) {
      if (section.key === UNGROUPED_SECTION_KEY) {
        for (const listId of section.ids) {
          const list = listMap.get(listId);
          if (list) {
            out.push({ kind: "list", key: `list:${list.id}`, list });
          }
        }
        continue;
      }
      const group = section.groupId ? groupMap.get(section.groupId) : undefined;
      if (!group) continue;
      const isCollapsed = collapsed.has(group.id);
      out.push({
        kind: "group",
        key: `group:${group.id}`,
        group,
        isCollapsed,
        childCount: section.ids.length,
      });
      if (!isCollapsed) {
        for (const listId of section.ids) {
          const list = listMap.get(listId);
          if (list) {
            out.push({
              kind: "list",
              key: `list:${list.id}`,
              list,
              groupId: group.id,
            });
          }
        }
      }
    }
    return out;
  }, [sections, listMap, groupMap, collapsed]);

  // 传给 UI 线程 worklet：记录每一行对应的分组 id（列表为其所属 groupId，分组标题为自身 id）
  const rowMeta = useMemo(
    () =>
      flatRows.map((r) =>
        r.kind === "group"
          ? { isGroup: 1, groupId: r.group.id }
          : { isGroup: 0, groupId: r.groupId ?? "" },
      ),
    [flatRows],
  );

  // 每个分组在扁平行中的块范围（标题 + 展开的子列表），用于整块让位
  const groupBlockMap = useMemo<GroupBlockMap>(() => {
    const map: GroupBlockMap = {};
    let currentId: string | null = null;
    let start = -1;
    flatRows.forEach((row, i) => {
      if (row.kind === "group") {
        if (currentId) map[currentId] = { start, end: i - 1 };
        currentId = row.group.id;
        start = i;
      }
    });
    if (currentId) map[currentId] = { start, end: flatRows.length - 1 };
    return map;
  }, [flatRows]);

  const activeIdx = useSharedValue(-1);
  const hoverIdx = useSharedValue(-1);
  const dragY = useSharedValue(0);
  const dropKind = useSharedValue(DROP_NONE);
  const dropGroupIdx = useSharedValue(-1);
  // 分组拖拽：自身下标与将作为移动目标的分组下标
  const groupActiveIdx = useSharedValue(-1);
  const groupOverIdx = useSharedValue(-1);
  const groupDragY = useSharedValue(0);

  // React 提交新顺序后的同一帧重置共享值，视觉位置无缝衔接、零回弹闪烁
  useLayoutEffect(() => {
    if (!dragging) {
      activeIdx.value = -1;
      hoverIdx.value = -1;
      dragY.value = 0;
      dropKind.value = DROP_NONE;
      dropGroupIdx.value = -1;
    }
  }, [dragging, activeIdx, hoverIdx, dragY, dropKind, dropGroupIdx]);

  useLayoutEffect(() => {
    if (!groupDragging) {
      groupActiveIdx.value = -1;
      groupOverIdx.value = -1;
      groupDragY.value = 0;
    }
  }, [groupDragging, groupActiveIdx, groupOverIdx, groupDragY]);

  const handleDragStart = useCallback(
    (index: number) => {
      const row = flatRows[index];
      if (!row || row.kind !== "list") return;
      onDragStateChange(true);
      setDragging({
        fromIndex: index,
        list: row.list,
        nested: Boolean(row.groupId),
        count: listTaskCounts.get(row.list.id) ?? 0,
      });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
        () => {},
      );
    },
    [flatRows, listTaskCounts, onDragStateChange],
  );

  const handleStepHaptic = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
  }, []);

  const handleDragCancel = useCallback(() => {
    onDragStateChange(false);
    setDragging(null);
  }, [onDragStateChange]);

  const handleDragEnd = useCallback(
    (from: number, kind: number, targetHover: number, groupIdx: number) => {
      onDragStateChange(false);
      const activeRow = flatRows[from];
      if (!activeRow || activeRow.kind !== "list") {
        setDragging(null);
        return;
      }

      const activeId = activeRow.list.id;
      const nextSections = sections.map((s) => ({ ...s, ids: [...s.ids] }));
      const sourceSection = nextSections.find((s) => s.ids.includes(activeId));
      if (!sourceSection) {
        setDragging(null);
        return;
      }

      let changed = false;
      let expandGroupId: string | undefined;

      if (kind === DROP_INTO_GROUP && groupIdx >= 0) {
        const groupRow = flatRows[groupIdx];
        if (groupRow && groupRow.kind === "group") {
          const targetSection = nextSections.find(
            (s) => s.groupId === groupRow.group.id,
          );
          if (targetSection && targetSection !== sourceSection) {
            sourceSection.ids = sourceSection.ids.filter((id) => id !== activeId);
            targetSection.ids.push(activeId);
            changed = true;
            if (groupRow.isCollapsed) {
              expandGroupId = groupRow.group.id;
            }
          }
        }
      } else if (
        kind === DROP_REORDER &&
        targetHover >= 0 &&
        targetHover !== from
      ) {
        // 按挤出空位后的新序列确定归属区块与插入索引
        const reordered = [...flatRows];
        const [moved] = reordered.splice(from, 1);
        reordered.splice(targetHover, 0, moved);

        let targetKey = UNGROUPED_SECTION_KEY;
        let targetCollapsed = false;
        for (let i = targetHover - 1; i >= 0; i--) {
          const r = reordered[i];
          if (r.kind === "group") {
            targetKey = r.group.id;
            targetCollapsed = r.isCollapsed;
            break;
          }
        }

        const targetSection = nextSections.find((s) => s.key === targetKey);
        if (targetSection) {
          let insertIdx = 0;
          if (targetCollapsed) {
            insertIdx = targetSection.ids.length;
          } else {
            for (let i = 0; i < targetHover; i++) {
              const r = reordered[i];
              if (
                r.kind === "list" &&
                r.list.id !== activeId &&
                (r.groupId ?? UNGROUPED_SECTION_KEY) === targetKey
              ) {
                insertIdx++;
              }
            }
          }

          const oldIdx = sourceSection.ids.indexOf(activeId);
          if (sourceSection !== targetSection || oldIdx !== insertIdx) {
            sourceSection.ids.splice(oldIdx, 1);
            targetSection.ids.splice(
              Math.min(insertIdx, targetSection.ids.length),
              0,
              activeId,
            );
            changed = true;
            if (targetCollapsed && targetSection.groupId) {
              expandGroupId = targetSection.groupId;
            }
          }
        }
      }

      if (changed) {
        onReorder(nextSections, expandGroupId);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
          () => {},
        );
      }
      setDragging(null);
    },
    [flatRows, sections, onDragStateChange, onReorder],
  );

  const handleGroupDragStart = useCallback(
    (index: number) => {
      const row = flatRows[index];
      if (!row || row.kind !== "group") return;
      onDragStateChange(true);
      setGroupDragging(true);
      setGroupDragInfo({ index, group: row.group });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
        () => {},
      );
    },
    [flatRows, onDragStateChange],
  );

  const handleGroupDragEnd = useCallback(
    (from: number, over: number) => {
      onDragStateChange(false);
      setGroupDragging(false);
      setGroupDragInfo(null);
      const activeRow = flatRows[from];
      const overRow = over >= 0 ? flatRows[over] : undefined;
      if (
        activeRow?.kind !== "group" ||
        overRow?.kind !== "group" ||
        activeRow.group.id === overRow.group.id
      ) {
        return;
      }
      onReorderGroups(activeRow.group.id, overRow.group.id);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => {},
      );
    },
    [flatRows, onDragStateChange, onReorderGroups],
  );

  const handleGroupDragCancel = useCallback(() => {
    onDragStateChange(false);
    setGroupDragging(false);
    setGroupDragInfo(null);
  }, [onDragStateChange]);

  const subtleAccentBorder = palette.dark
    ? "rgba(79, 138, 255, 0.36)"
    : "rgba(37, 100, 207, 0.3)";

  // 挤出空位里的落点指示槽（淡色槽位 + 居中细蓝线，一眼看清即将插入的位置）
  const targetSlotStyle = useAnimatedStyle(() => {
    if (
      activeIdx.value < 0 ||
      dropKind.value !== DROP_REORDER ||
      hoverIdx.value < 0
    ) {
      return { opacity: 0 };
    }
    return {
      opacity: 1,
      transform: [
        { translateY: withTiming(hoverIdx.value * ROW_HEIGHT, { duration: 150 }) },
      ],
    };
  });

  // 跟随手指的拖动卡片（更克制的圆角与轻边框，不缩放不晃动）
  const floatingStyle = useAnimatedStyle(() => {
    if (activeIdx.value < 0) {
      return { opacity: 0 };
    }
    return {
      opacity: 0.96,
      transform: [{ translateY: activeIdx.value * ROW_HEIGHT + dragY.value }],
    };
  });

  // 分组拖拽复用列表的落点槽；高度取被拖分组整块高度，位置落在让位后的空槽
  const groupTargetSlotStyle = useAnimatedStyle(() => {
    const active = groupActiveIdx.value;
    const target = groupOverIdx.value;
    if (active < 0 || target < 0) {
      return { opacity: 0 };
    }
    const activeId = rowMeta[active]?.groupId ?? "";
    const targetId = rowMeta[target]?.groupId ?? "";
    const activeBlock = groupBlockMap[activeId];
    const targetBlock = groupBlockMap[targetId];
    if (!activeBlock || !targetBlock) {
      return { opacity: 0 };
    }
    const height = (activeBlock.end - activeBlock.start + 1) * ROW_HEIGHT;
    const gapStart =
      active < target
        ? (targetBlock.end + 1) * ROW_HEIGHT - height
        : targetBlock.start * ROW_HEIGHT;
    return {
      opacity: 1,
      height,
      transform: [{ translateY: withTiming(gapStart, { duration: 150 }) }],
    };
  });

  const groupFloatingStyle = useAnimatedStyle(() => {
    if (groupActiveIdx.value < 0) {
      return { opacity: 0 };
    }
    return {
      opacity: 0.96,
      transform: [
        {
          translateY: groupActiveIdx.value * ROW_HEIGHT + groupDragY.value,
        },
      ],
    };
  });

  const rowCount = flatRows.length;
  const floatingSplit = dragging ? splitLeadingEmoji(dragging.list.name) : null;

  return (
    <View style={styles.container}>
      {/* 空位落点指示线（置于其他行挤开后的空槽内） */}
      <Animated.View
        pointerEvents="none"
        style={[styles.targetSlotWrap, targetSlotStyle]}
      >
        <View
          style={[
            styles.targetSlotBox,
            {
              backgroundColor: palette.dark
                ? "rgba(79, 138, 255, 0.08)"
                : "rgba(37, 100, 207, 0.06)",
              borderColor: subtleAccentBorder,
            },
          ]}
        >
          <View
            style={[
              styles.targetLine,
              {
                backgroundColor: palette.dark
                  ? "rgba(79, 138, 255, 0.65)"
                  : "rgba(37, 100, 207, 0.55)",
              },
            ]}
          />
        </View>
      </Animated.View>

      {flatRows.map((row, index) =>
        row.kind === "group" ? (
          <GroupHeaderRow
            key={row.key}
            index={index}
            rowCount={rowCount}
            rowMeta={rowMeta}
            group={row.group}
            isCollapsed={row.isCollapsed}
            activeIdx={activeIdx}
            hoverIdx={hoverIdx}
            dropKind={dropKind}
            dropGroupIdx={dropGroupIdx}
            groupActiveIdx={groupActiveIdx}
            groupOverIdx={groupOverIdx}
            groupDragY={groupDragY}
            groupBlockMap={groupBlockMap}
            subtleAccentBorder={subtleAccentBorder}
            palette={palette}
            onToggle={() => onToggleGroup(row.group.id)}
            onOpenMenu={() => onOpenGroupMenu(row.group, row.childCount > 0)}
            onGroupDragStart={handleGroupDragStart}
            onGroupDragEnd={handleGroupDragEnd}
            onGroupDragCancel={handleGroupDragCancel}
            onStepHaptic={handleStepHaptic}
          />
        ) : (
          <DraggableListRow
            key={row.key}
            index={index}
            rowCount={rowCount}
            list={row.list}
            nested={Boolean(row.groupId)}
            count={listTaskCounts.get(row.list.id) ?? 0}
            isBeingDragged={dragging?.list.id === row.list.id}
            rowMeta={rowMeta}
            groupActiveIdx={groupActiveIdx}
            groupOverIdx={groupOverIdx}
            groupBlockMap={groupBlockMap}
            activeIdx={activeIdx}
            hoverIdx={hoverIdx}
            dragY={dragY}
            dropKind={dropKind}
            dropGroupIdx={dropGroupIdx}
            palette={palette}
            onPress={() => onOpenList(row.list.id)}
            onDragStart={handleDragStart}
            onStepHaptic={handleStepHaptic}
            onDragEnd={handleDragEnd}
            onDragCancel={handleDragCancel}
          />
        ),
      )}

      {/* 分组拖拽落点：分组行不会让位，所以槽画在行上层 */}
      <Animated.View
        pointerEvents="none"
        style={[styles.targetSlotWrap, groupTargetSlotStyle]}
      >
        <View
          style={[
            styles.targetSlotBox,
            {
              backgroundColor: palette.dark
                ? "rgba(79, 138, 255, 0.12)"
                : "rgba(37, 100, 207, 0.08)",
              borderColor: subtleAccentBorder,
            },
          ]}
        />
      </Animated.View>

      {/* 跟随手指的拖动卡片 */}
      {dragging ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.floatingRow,
            {
              backgroundColor: palette.card,
              borderColor: subtleAccentBorder,
            },
            floatingStyle,
          ]}
        >
          <View
            style={[
              styles.floatingInner,
              dragging.nested && styles.nestedRow,
            ]}
          >
            <View style={styles.navLeft}>
              {floatingSplit?.emoji || dragging.list.theme?.emoji ? (
                <Text style={styles.listEmoji}>
                  {floatingSplit?.emoji ?? dragging.list.theme?.emoji}
                </Text>
              ) : (
                <ListTodo
                  size={dragging.nested ? 19 : 20}
                  color={listAccentColor(dragging.list.theme, palette.dark)}
                />
              )}
              <Text
                numberOfLines={1}
                style={[
                  styles.navLabel,
                  { color: palette.text, fontWeight: "500" },
                ]}
              >
                {floatingSplit?.text || dragging.list.name}
              </Text>
            </View>
            {dragging.count > 0 ? (
              <Text style={[styles.countText, { color: palette.textMuted }]}>
                {dragging.count}
              </Text>
            ) : null}
          </View>
        </Animated.View>
      ) : null}

      {/* 分组拖拽浮层（与列表拖拽同一卡片样式） */}
      {groupDragging && groupDragInfo ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.floatingRow,
            {
              backgroundColor: palette.card,
              borderColor: subtleAccentBorder,
            },
            groupFloatingStyle,
          ]}
        >
          <View style={styles.floatingInner}>
            <View style={styles.navLeft}>
              <GroupIcon size={19} color={palette.textSecondary} />
              <Text
                numberOfLines={1}
                style={[
                  styles.navLabel,
                  { color: palette.text, fontWeight: "600" },
                ]}
              >
                {groupDragInfo.group.name}
              </Text>
            </View>
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

interface DraggableListRowProps {
  index: number;
  rowCount: number;
  list: TaskList;
  nested: boolean;
  count: number;
  isBeingDragged: boolean;
  rowMeta: { isGroup: number; groupId: string }[];
  groupActiveIdx: SharedValue<number>;
  groupOverIdx: SharedValue<number>;
  groupBlockMap: GroupBlockMap;
  activeIdx: SharedValue<number>;
  hoverIdx: SharedValue<number>;
  dragY: SharedValue<number>;
  dropKind: SharedValue<number>;
  dropGroupIdx: SharedValue<number>;
  palette: Palette;
  onPress: () => void;
  onDragStart: (index: number) => void;
  onStepHaptic: () => void;
  onDragEnd: (
    from: number,
    kind: number,
    targetHover: number,
    groupIdx: number,
  ) => void;
  onDragCancel: () => void;
}

function DraggableListRow({
  index,
  rowCount,
  list,
  nested,
  count,
  isBeingDragged,
  rowMeta,
  groupActiveIdx,
  groupOverIdx,
  groupBlockMap,
  activeIdx,
  hoverIdx,
  dragY,
  dropKind,
  dropGroupIdx,
  palette,
  onPress,
  onDragStart,
  onStepHaptic,
  onDragEnd,
  onDragCancel,
}: DraggableListRowProps) {
  const split = splitLeadingEmoji(list.name);
  const emoji = split.emoji ?? list.theme?.emoji;
  const text = split.text;

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activateAfterLongPress(220)
        .onStart(() => {
          activeIdx.value = index;
          hoverIdx.value = index;
          dragY.value = 0;
          dropKind.value = DROP_NONE;
          dropGroupIdx.value = -1;
          scheduleOnRN(onDragStart, index);
        })
        .onUpdate((e) => {
          dragY.value = e.translationY;

          const totalH = rowCount * ROW_HEIGHT;
          const centerY = Math.max(
            0,
            Math.min(
              totalH - 1,
              index * ROW_HEIGHT + ROW_HEIGHT / 2 + e.translationY,
            ),
          );

          const overRow = Math.min(
            rowCount - 1,
            Math.max(0, Math.floor(centerY / ROW_HEIGHT)),
          );
          const offsetInRow = centerY - overRow * ROW_HEIGHT;
          const overMeta = rowMeta[overRow];
          const myGroupId = rowMeta[index]?.groupId ?? "";

          // 停留在【其他分组】标题中间区域 → 进入「移入分组」态，保持该分组标题不动
          if (
            overMeta &&
            overMeta.isGroup === 1 &&
            overMeta.groupId !== myGroupId &&
            offsetInRow >= 10 &&
            offsetInRow <= ROW_HEIGHT - 10
          ) {
            const changed =
              dropKind.value !== DROP_INTO_GROUP ||
              dropGroupIdx.value !== overRow;
            dropKind.value = DROP_INTO_GROUP;
            dropGroupIdx.value = overRow;
            // 让空槽停在分组紧邻一侧，分组本身不移位
            hoverIdx.value =
              index < overRow
                ? Math.max(0, overRow - 1)
                : Math.min(rowCount - 1, overRow + 1);
            if (changed) {
              scheduleOnRN(onStepHaptic);
            }
            return;
          }

          // 带滞回死区的目标槽位计算，避免跨边界微颤来回顶动
          let nextHover = overRow;
          if (dropKind.value === DROP_REORDER && hoverIdx.value >= 0) {
            const prevCenter = hoverIdx.value * ROW_HEIGHT + ROW_HEIGHT / 2;
            if (Math.abs(centerY - prevCenter) < ROW_HEIGHT * 0.62) {
              nextHover = hoverIdx.value;
            }
          }

          const nextKind = nextHover === index ? DROP_NONE : DROP_REORDER;
          const changed =
            dropKind.value !== nextKind || hoverIdx.value !== nextHover;
          dropKind.value = nextKind;
          dropGroupIdx.value = -1;
          hoverIdx.value = nextHover;
          if (changed) {
            scheduleOnRN(onStepHaptic);
          }
        })
        .onEnd(() => {
          scheduleOnRN(
            onDragEnd,
            index,
            dropKind.value,
            hoverIdx.value,
            dropGroupIdx.value,
          );
        })
        .onFinalize((_, success) => {
          if (!success && activeIdx.value === index) {
            scheduleOnRN(onDragCancel);
          }
        }),
    [
      index,
      rowCount,
      rowMeta,
      activeIdx,
      hoverIdx,
      dragY,
      dropKind,
      dropGroupIdx,
      onDragStart,
      onStepHaptic,
      onDragEnd,
      onDragCancel,
    ],
  );

  // 其他行平滑上下顶让出空位；松手（active < 0）时立刻归零，配合 React 新顺序做到零闪烁
  const shiftStyle = useAnimatedStyle(() => {
    const groupActive = groupActiveIdx.value;
    if (groupActive >= 0) {
      const shift = groupBlockShift(
        index,
        groupActive,
        groupOverIdx.value,
        rowMeta,
        groupBlockMap,
      );
      return {
        transform: [{ translateY: withTiming(shift.y, { duration: 165 }) }],
        opacity: shift.hidden ? 0 : 1,
      };
    }
    const active = activeIdx.value;
    if (active < 0 || active === index) {
      return { transform: [{ translateY: 0 }] };
    }
    const hover = hoverIdx.value;
    let shift = 0;
    if (active < hover && index > active && index <= hover) {
      shift = -ROW_HEIGHT;
    } else if (active > hover && index >= hover && index < active) {
      shift = ROW_HEIGHT;
    }
    return {
      transform: [{ translateY: withTiming(shift, { duration: 165 }) }],
    };
  });

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        style={[
          styles.rowWrap,
          shiftStyle,
          isBeingDragged && { opacity: 0 },
        ]}
      >
        <Pressable
          style={[styles.navRow, nested && styles.nestedRow]}
          onPress={onPress}
        >
          <View style={styles.navLeft}>
            {emoji ? (
              <Text style={styles.listEmoji}>{emoji}</Text>
            ) : (
              <ListTodo
                size={nested ? 19 : 20}
                color={listAccentColor(list.theme, palette.dark)}
              />
            )}
            <Text
              numberOfLines={1}
              style={[styles.navLabel, { color: palette.text }]}
            >
              {text || list.name}
            </Text>
          </View>
          <View style={styles.rowRight}>
            <View
              style={[
                styles.accentDot,
                {
                  backgroundColor: listAccentColor(
                    list.theme,
                    palette.dark,
                  ),
                },
              ]}
            />
            <View style={styles.countSlot}>
              {count > 0 ? (
                <Text style={[styles.countText, { color: palette.textMuted }]}>
                  {count}
                </Text>
              ) : null}
            </View>
          </View>
        </Pressable>
      </Animated.View>
    </GestureDetector>
  );
}

interface GroupHeaderRowProps {
  index: number;
  rowCount: number;
  rowMeta: { isGroup: number; groupId: string }[];
  group: TaskGroup;
  isCollapsed: boolean;
  activeIdx: SharedValue<number>;
  hoverIdx: SharedValue<number>;
  dropKind: SharedValue<number>;
  dropGroupIdx: SharedValue<number>;
  groupActiveIdx: SharedValue<number>;
  groupOverIdx: SharedValue<number>;
  groupDragY: SharedValue<number>;
  groupBlockMap: GroupBlockMap;
  subtleAccentBorder: string;
  palette: Palette;
  onToggle: () => void;
  onOpenMenu: () => void;
  onGroupDragStart: (index: number) => void;
  onGroupDragEnd: (from: number, over: number) => void;
  onGroupDragCancel: () => void;
  onStepHaptic: () => void;
}

function GroupHeaderRow({
  index,
  rowCount,
  rowMeta,
  group,
  isCollapsed,
  activeIdx,
  hoverIdx,
  dropKind,
  dropGroupIdx,
  groupActiveIdx,
  groupOverIdx,
  groupDragY,
  groupBlockMap,
  subtleAccentBorder,
  palette,
  onToggle,
  onOpenMenu,
  onGroupDragStart,
  onGroupDragEnd,
  onGroupDragCancel,
  onStepHaptic,
}: GroupHeaderRowProps) {
  const { t } = useI18n();

  // 长按分组标题 220ms 后开始拖动；目标为覆盖行上方最近的分组
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activateAfterLongPress(220)
        .onStart(() => {
          groupActiveIdx.value = index;
          groupOverIdx.value = -1;
          groupDragY.value = 0;
          scheduleOnRN(onGroupDragStart, index);
        })
        .onUpdate((e) => {
          groupDragY.value = e.translationY;
          const totalH = rowCount * ROW_HEIGHT;
          const centerY = Math.max(
            0,
            Math.min(
              totalH - 1,
              index * ROW_HEIGHT + ROW_HEIGHT / 2 + e.translationY,
            ),
          );
          const overRow = Math.min(
            rowCount - 1,
            Math.max(0, Math.floor(centerY / ROW_HEIGHT)),
          );
          let target = -1;
          for (let i = overRow; i >= 0; i--) {
            if (rowMeta[i]?.isGroup === 1) {
              target = i;
              break;
            }
          }
          if (target === index) target = -1;
          if (groupOverIdx.value !== target) {
            groupOverIdx.value = target;
            scheduleOnRN(onStepHaptic);
          }
        })
        .onEnd(() => {
          scheduleOnRN(onGroupDragEnd, index, groupOverIdx.value);
        })
        .onFinalize((_, success) => {
          if (!success && groupActiveIdx.value === index) {
            scheduleOnRN(onGroupDragCancel);
          }
        }),
    [
      index,
      rowCount,
      rowMeta,
      groupActiveIdx,
      groupOverIdx,
      groupDragY,
      onGroupDragStart,
      onGroupDragEnd,
      onGroupDragCancel,
      onStepHaptic,
    ],
  );

  const animatedStyle = useAnimatedStyle(() => {
    const groupActive = groupActiveIdx.value;
    if (groupActive >= 0) {
      // 被拖分组交给浮层展示；其他分组块整体让位
      const shift = groupBlockShift(
        index,
        groupActive,
        groupOverIdx.value,
        rowMeta,
        groupBlockMap,
      );
      return {
        transform: [{ translateY: withTiming(shift.y, { duration: 165 }) }],
        opacity: shift.hidden ? 0 : 1,
        backgroundColor: "transparent",
        borderColor: "transparent",
      };
    }

    const active = activeIdx.value;
    const isDropGroup =
      dropKind.value === DROP_INTO_GROUP && dropGroupIdx.value === index;

    if (active < 0) {
      return {
        transform: [{ translateY: 0 }],
        opacity: 1,
        backgroundColor: "transparent",
        borderColor: "transparent",
      };
    }

    const hover = hoverIdx.value;
    let shift = 0;
    if (!isDropGroup) {
      if (active < hover && index > active && index <= hover) {
        shift = -ROW_HEIGHT;
      } else if (active > hover && index >= hover && index < active) {
        shift = ROW_HEIGHT;
      }
    }

    return {
      transform: [{ translateY: withTiming(shift, { duration: 165 }) }],
      opacity: 1,
      backgroundColor: isDropGroup
        ? palette.dark
          ? "rgba(79, 138, 255, 0.14)"
          : "rgba(37, 100, 207, 0.08)"
        : "transparent",
      borderColor: isDropGroup ? subtleAccentBorder : "transparent",
    };
  });

  const badgeStyle = useAnimatedStyle(() => {
    const active =
      dropKind.value === DROP_INTO_GROUP && dropGroupIdx.value === index;
    return {
      opacity: withTiming(active ? 1 : 0, { duration: 100 }),
    };
  });

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.groupRowWrap, animatedStyle]}>
        <Pressable style={styles.groupNavRow} onPress={onToggle}>
          <View style={styles.navLeft}>
            <GroupIcon size={19} color={palette.textSecondary} />
            <Text
              numberOfLines={1}
              style={[
                styles.navLabel,
                { color: palette.text, fontWeight: "600" },
              ]}
            >
              {group.name}
            </Text>
          </View>
          <View style={styles.groupRight}>
            <Animated.View
              pointerEvents="none"
              style={[
                styles.dropBadge,
                { backgroundColor: palette.accent },
                badgeStyle,
              ]}
            >
              <Text style={styles.dropBadgeText}>
                {t("group.moveIntoBadge")}
              </Text>
            </Animated.View>
            <Pressable
              style={styles.groupMoreBtn}
              onPress={(e) => {
                e.stopPropagation();
                onOpenMenu();
              }}
              hitSlop={10}
              accessibilityLabel={t("group.manageAria", { name: group.name })}
            >
              <MoreHorizontal size={18} color={palette.textMuted} />
            </Pressable>
            <View style={styles.groupChevron}>
              {isCollapsed ? (
                <ChevronRight size={18} color={palette.textMuted} />
              ) : (
                <ChevronDown size={18} color={palette.textMuted} />
              )}
            </View>
          </View>
        </Pressable>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "relative",
  },
  rowWrap: {
    height: ROW_HEIGHT,
    justifyContent: "center",
  },
  groupRowWrap: {
    height: ROW_HEIGHT,
    justifyContent: "center",
    marginHorizontal: 10,
    borderRadius: 6,
    borderWidth: 1,
  },
  navRow: {
    height: ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
  },
  groupNavRow: {
    height: ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 9,
  },
  nestedRow: {
    paddingLeft: 42,
  },
  navLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    flex: 1,
    paddingRight: 8,
  },
  navLabel: {
    fontSize: 16.5,
    flexShrink: 1,
  },
  listEmoji: {
    fontSize: 20,
    width: 22,
    textAlign: "center",
  },
  countText: {
    fontSize: 14,
  },
  groupRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  dropBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 5,
  },
  dropBadgeText: {
    color: "#ffffff",
    fontSize: 11.5,
    fontWeight: "600",
  },
  groupMoreBtn: {
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
  groupChevron: {
    paddingVertical: 6,
  },
  targetSlotWrap: {
    position: "absolute",
    top: 0,
    left: 10,
    right: 10,
    height: ROW_HEIGHT,
    justifyContent: "center",
    paddingVertical: 4,
    zIndex: 0,
  },
  targetSlotBox: {
    flex: 1,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  targetLine: {
    height: 2,
    borderRadius: 1,
  },
  floatingRow: {
    position: "absolute",
    top: 0,
    left: 10,
    right: 10,
    height: ROW_HEIGHT,
    borderRadius: 6,
    borderWidth: 1,
    zIndex: 100,
    elevation: 5,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    justifyContent: "center",
  },
  floatingInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 9,
  },
  rowRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  countSlot: {
    minWidth: 20,
    alignItems: "flex-end",
  },
  accentDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
});
