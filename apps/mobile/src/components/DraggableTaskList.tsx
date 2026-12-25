import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { StyleSheet, View } from "react-native";
import * as Haptics from "expo-haptics";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { Task } from "@dolatodo/core";
import { usePalette } from "../theme/colors";

interface RowLayout {
  y: number;
  height: number;
}

const CARD_GAP = 5;

interface DraggableTaskListProps {
  tasks: Task[];
  enabled: boolean;
  accentColor: string;
  renderCard: (task: Task) => ReactNode;
  onLongPressItem?: (task: Task) => void;
  onDragStateChange: (dragging: boolean) => void;
  onReorder: (nextIds: string[]) => void;
}

export function DraggableTaskList({
  tasks,
  enabled,
  accentColor,
  renderCard,
  onLongPressItem,
  onDragStateChange,
  onReorder,
}: DraggableTaskListProps) {
  const palette = usePalette();
  const [draggingTask, setDraggingTask] = useState<Task | null>(null);

  const layoutsRef = useRef<RowLayout[]>([]);
  const layoutRafRef = useRef<number | null>(null);
  const layouts = useSharedValue<RowLayout[]>([]);
  const activeIdx = useSharedValue(-1);
  const hoverIdx = useSharedValue(-1);
  const dragY = useSharedValue(0);

  useEffect(() => {
    return () => {
      if (layoutRafRef.current !== null) {
        cancelAnimationFrame(layoutRafRef.current);
      }
    };
  }, []);

  // React 提交新顺序后的同一帧重置共享值，零回弹闪烁
  useLayoutEffect(() => {
    if (!draggingTask) {
      activeIdx.value = -1;
      hoverIdx.value = -1;
      dragY.value = 0;
    }
  }, [draggingTask, activeIdx, hoverIdx, dragY]);

  // 任务数量缩短时裁剪旧缓存
  useLayoutEffect(() => {
    if (layoutsRef.current.length > tasks.length) {
      layoutsRef.current = layoutsRef.current.slice(0, tasks.length);
      layouts.value = [...layoutsRef.current];
    }
  }, [tasks.length, layouts]);

  // 合并同一帧内多行 onLayout 更新，避免挂载时 O(N²) 拷贝和重复桥接 UI 线程
  const handleRowLayout = useCallback(
    (index: number, y: number, height: number) => {
      const prev = layoutsRef.current[index];
      if (prev && prev.y === y && prev.height === height) return;
      layoutsRef.current[index] = { y, height };
      if (layoutRafRef.current === null) {
        layoutRafRef.current = requestAnimationFrame(() => {
          layoutRafRef.current = null;
          layouts.value = layoutsRef.current.slice();
        });
      }
    },
    [layouts],
  );

  const handleDragStart = useCallback(
    (index: number) => {
      const target = tasks[index];
      if (!target) return;
      onDragStateChange(true);
      setDraggingTask(target);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
        () => {},
      );
    },
    [tasks, onDragStateChange],
  );

  const handleStepHaptic = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
  }, []);

  const handleDragCancel = useCallback(() => {
    onDragStateChange(false);
    setDraggingTask(null);
  }, [onDragStateChange]);

  const handleDragEnd = useCallback(
    (from: number, to: number, movedDist: number) => {
      onDragStateChange(false);
      if (
        from >= 0 &&
        to >= 0 &&
        from < tasks.length &&
        to < tasks.length &&
        from !== to
      ) {
        const nextIds = tasks.map((t) => t.id);
        const [moved] = nextIds.splice(from, 1);
        nextIds.splice(to, 0, moved);
        onReorder(nextIds);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
          () => {},
        );
      } else if (
        from >= 0 &&
        from < tasks.length &&
        from === to &&
        movedDist < 10 &&
        onLongPressItem
      ) {
        onLongPressItem(tasks[from]);
      }
      setDraggingTask(null);
    },
    [tasks, onDragStateChange, onReorder, onLongPressItem],
  );

  // 目标落点空槽指示框
  const targetSlotStyle = useAnimatedStyle(() => {
    const from = activeIdx.value;
    const hover = hoverIdx.value;
    const arr = layouts.value;
    if (from < 0 || hover < 0 || !arr[from] || !arr[hover]) {
      return { opacity: 0, height: 0 };
    }
    const activeH = arr[from].height;
    let slotY = arr[from].y;
    if (hover > from) {
      slotY = arr[hover].y + arr[hover].height - activeH;
    } else if (hover < from) {
      slotY = arr[hover].y;
    }
    return {
      opacity: 1,
      height: Math.max(0, activeH - CARD_GAP),
      transform: [{ translateY: withTiming(slotY, { duration: 150 }) }],
    };
  });

  // 跟随手指的悬浮任务卡
  const floatingStyle = useAnimatedStyle(() => {
    const from = activeIdx.value;
    const arr = layouts.value;
    if (from < 0 || !arr[from]) {
      return { opacity: 0 };
    }
    return {
      opacity: 0.97,
      transform: [
        { translateY: arr[from].y + dragY.value },
        { scale: 1.02 },
      ],
    };
  });

  if (!enabled || tasks.length <= 1) {
    return <View>{tasks.map((task) => renderCard(task))}</View>;
  }

  return (
    <View style={styles.container}>
      {/* 目标落点槽 */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.targetSlot,
          {
            borderColor: accentColor,
            backgroundColor: palette.dark
              ? "rgba(255,255,255,0.05)"
              : "rgba(0,0,0,0.06)",
          },
          targetSlotStyle,
        ]}
      />

      {tasks.map((task, index) => (
        <DraggableTaskRow
          key={task.id}
          index={index}
          count={tasks.length}
          layouts={layouts}
          activeIdx={activeIdx}
          hoverIdx={hoverIdx}
          dragY={dragY}
          onLayoutRow={handleRowLayout}
          onDragStart={handleDragStart}
          onStepHaptic={handleStepHaptic}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          {renderCard(task)}
        </DraggableTaskRow>
      ))}

      {/* 跟随手指的悬浮卡片 */}
      {draggingTask ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.floatingWrap,
            {
              shadowColor: "#000000",
            },
            floatingStyle,
          ]}
        >
          <View
            style={[
              styles.floatingBorder,
              {
                borderColor: accentColor,
              },
            ]}
          >
            {renderCard(draggingTask)}
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

interface DraggableTaskRowProps {
  index: number;
  count: number;
  layouts: SharedValue<RowLayout[]>;
  activeIdx: SharedValue<number>;
  hoverIdx: SharedValue<number>;
  dragY: SharedValue<number>;
  onLayoutRow: (index: number, y: number, height: number) => void;
  onDragStart: (index: number) => void;
  onStepHaptic: () => void;
  onDragEnd: (from: number, to: number, movedDist: number) => void;
  onDragCancel: () => void;
  children: ReactNode;
}

const DraggableTaskRow = memo(function DraggableTaskRow({
  index,
  count,
  layouts,
  activeIdx,
  hoverIdx,
  dragY,
  onLayoutRow,
  onDragStart,
  onStepHaptic,
  onDragEnd,
  onDragCancel,
  children,
}: DraggableTaskRowProps) {
  const maxMoveY = useSharedValue(0);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activateAfterLongPress(380)
        .maxPointers(1)
        .failOffsetX([-10, 10])
        .failOffsetY([-10, 10])
        .onStart(() => {
          activeIdx.value = index;
          hoverIdx.value = index;
          dragY.value = 0;
          maxMoveY.value = 0;
          scheduleOnRN(onDragStart, index);
        })
        .onUpdate((e) => {
          dragY.value = e.translationY;
          const absY = Math.abs(e.translationY);
          if (absY > maxMoveY.value) maxMoveY.value = absY;
          const arr = layouts.value;
          const self = arr[index];
          if (!self) return;

          const dragCenter = self.y + self.height / 2 + e.translationY;
          let target = 0;
          for (let i = 0; i < count; i++) {
            if (i === index) continue;
            const item = arr[i];
            if (!item) continue;
            if (item.y + item.height / 2 < dragCenter) {
              target++;
            }
          }
          if (target !== hoverIdx.value) {
            hoverIdx.value = target;
            scheduleOnRN(onStepHaptic);
          }
        })
        .onEnd(() => {
          const from = activeIdx.value;
          const to = hoverIdx.value;
          const movedDist = maxMoveY.value;
          scheduleOnRN(onDragEnd, from, to, movedDist);
        })
        .onFinalize((_e, success) => {
          if (!success && activeIdx.value === index) {
            scheduleOnRN(onDragCancel);
          }
        }),
    [
      index,
      count,
      layouts,
      activeIdx,
      hoverIdx,
      dragY,
      onDragStart,
      onStepHaptic,
      onDragEnd,
      onDragCancel,
    ],
  );

  const rowStyle = useAnimatedStyle(() => {
    const from = activeIdx.value;
    if (from < 0) {
      return { opacity: 1, transform: [{ translateY: 0 }] };
    }
    if (from === index) {
      return { opacity: 0, transform: [{ translateY: 0 }] };
    }
    const hover = hoverIdx.value;
    const arr = layouts.value;
    const activeH = arr[from]?.height ?? 62;
    let shift = 0;
    if (from < hover && index > from && index <= hover) {
      shift = -activeH;
    } else if (from > hover && index >= hover && index < from) {
      shift = activeH;
    }
    return {
      opacity: 1,
      transform: [{ translateY: withTiming(shift, { duration: 150 }) }],
    };
  });

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        onLayout={(e) => {
          const { y, height } = e.nativeEvent.layout;
          onLayoutRow(index, y, height);
        }}
        style={rowStyle}
      >
        {children}
      </Animated.View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  container: {
    position: "relative",
  },
  targetSlot: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    borderRadius: 10,
    borderWidth: 1.5,
    borderStyle: "dashed",
  },
  floatingWrap: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    elevation: 8,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
  },
  floatingBorder: {
    borderRadius: 11,
    borderWidth: 1.5,
    marginBottom: -CARD_GAP,
    overflow: "hidden",
  },
});
