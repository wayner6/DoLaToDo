import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import * as Haptics from "expo-haptics";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { ArrowUpRight, Check, GripVertical, X } from "lucide-react-native";
import type { Step } from "@dolatodo/core";
import { useI18n } from "../hooks/useI18n";
import { usePalette } from "../theme/colors";

interface RowLayout {
  y: number;
  height: number;
}

interface DraggableStepListProps {
  steps: Step[];
  onToggle: (stepId: string) => void;
  onRename: (stepId: string, title: string) => void;
  onPromote: (stepId: string, title: string) => void;
  onDelete: (stepId: string) => void;
  onDragStateChange: (dragging: boolean) => void;
  onReorder: (nextIds: string[]) => void;
}

export function DraggableStepList({
  steps,
  onToggle,
  onRename,
  onPromote,
  onDelete,
  onDragStateChange,
  onReorder,
}: DraggableStepListProps) {
  const palette = usePalette();
  const [draggingStep, setDraggingStep] = useState<Step | null>(null);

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

  useLayoutEffect(() => {
    if (!draggingStep) {
      activeIdx.value = -1;
      hoverIdx.value = -1;
      dragY.value = 0;
    }
  }, [draggingStep, activeIdx, hoverIdx, dragY]);

  useLayoutEffect(() => {
    if (layoutsRef.current.length > steps.length) {
      layoutsRef.current = layoutsRef.current.slice(0, steps.length);
      layouts.value = [...layoutsRef.current];
    }
  }, [steps.length, layouts]);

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
      const target = steps[index];
      if (!target) return;
      onDragStateChange(true);
      setDraggingStep(target);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
        () => {},
      );
    },
    [steps, onDragStateChange],
  );

  const handleStepHaptic = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
  }, []);

  const handleDragCancel = useCallback(() => {
    onDragStateChange(false);
    setDraggingStep(null);
  }, [onDragStateChange]);

  const handleDragEnd = useCallback(
    (from: number, to: number) => {
      onDragStateChange(false);
      if (
        from >= 0 &&
        to >= 0 &&
        from < steps.length &&
        to < steps.length &&
        from !== to
      ) {
        const nextIds = steps.map((s) => s.id);
        const [moved] = nextIds.splice(from, 1);
        nextIds.splice(to, 0, moved);
        onReorder(nextIds);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
          () => {},
        );
      }
      setDraggingStep(null);
    },
    [steps, onDragStateChange, onReorder],
  );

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
        { scale: 1.015 },
      ],
    };
  });

  const canReorder = steps.length > 1;

  return (
    <View style={styles.container}>
      {steps.map((step, index) => (
        <DraggableStepRow
          key={step.id}
          step={step}
          index={index}
          count={steps.length}
          canReorder={canReorder}
          layouts={layouts}
          activeIdx={activeIdx}
          hoverIdx={hoverIdx}
          dragY={dragY}
          onLayoutRow={handleRowLayout}
          onDragStart={handleDragStart}
          onStepHaptic={handleStepHaptic}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
          onToggle={onToggle}
          onRename={onRename}
          onPromote={onPromote}
          onDelete={onDelete}
        />
      ))}

      {draggingStep ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.floatingWrap,
            {
              backgroundColor: palette.card,
              borderColor: palette.accent,
              shadowColor: "#000000",
            },
            floatingStyle,
          ]}
        >
          <StepRowContent
            step={draggingStep}
            canReorder={canReorder}
            onToggle={onToggle}
            onRename={onRename}
            onPromote={onPromote}
            onDelete={onDelete}
            readOnly
          />
        </Animated.View>
      ) : null}
    </View>
  );
}

interface DraggableStepRowProps {
  step: Step;
  index: number;
  count: number;
  canReorder: boolean;
  layouts: SharedValue<RowLayout[]>;
  activeIdx: SharedValue<number>;
  hoverIdx: SharedValue<number>;
  dragY: SharedValue<number>;
  onLayoutRow: (index: number, y: number, height: number) => void;
  onDragStart: (index: number) => void;
  onStepHaptic: () => void;
  onDragEnd: (from: number, to: number) => void;
  onDragCancel: () => void;
  onToggle: (stepId: string) => void;
  onRename: (stepId: string, title: string) => void;
  onPromote: (stepId: string, title: string) => void;
  onDelete: (stepId: string) => void;
}

const DraggableStepRow = memo(function DraggableStepRow({
  step,
  index,
  count,
  canReorder,
  layouts,
  activeIdx,
  hoverIdx,
  dragY,
  onLayoutRow,
  onDragStart,
  onStepHaptic,
  onDragEnd,
  onDragCancel,
  onToggle,
  onRename,
  onPromote,
  onDelete,
}: DraggableStepRowProps) {
  const palette = usePalette();

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(canReorder)
        .minDistance(4)
        .onStart(() => {
          activeIdx.value = index;
          hoverIdx.value = index;
          dragY.value = 0;
          scheduleOnRN(onDragStart, index);
        })
        .onUpdate((e) => {
          dragY.value = e.translationY;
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
          scheduleOnRN(onDragEnd, from, to);
        })
        .onFinalize((_e, success) => {
          if (!success && activeIdx.value === index) {
            scheduleOnRN(onDragCancel);
          }
        }),
    [
      canReorder,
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
    const activeH = arr[from]?.height ?? 44;
    let shift = 0;
    if (from < hover && index > from && index <= hover) {
      shift = -activeH;
    } else if (from > hover && index >= hover && index < from) {
      shift = activeH;
    }
    return {
      opacity: 1,
      transform: [{ translateY: withTiming(shift, { duration: 140 }) }],
    };
  });

  return (
    <Animated.View
      onLayout={(e) => {
        const { y, height } = e.nativeEvent.layout;
        onLayoutRow(index, y, height);
      }}
      style={[
        styles.rowBorder,
        { borderBottomColor: palette.border },
        rowStyle,
      ]}
    >
      <StepRowContent
        step={step}
        canReorder={canReorder}
        dragGesture={canReorder ? pan : undefined}
        onToggle={onToggle}
        onRename={onRename}
        onPromote={onPromote}
        onDelete={onDelete}
      />
    </Animated.View>
  );
});

function StepRowContent({
  step,
  canReorder,
  dragGesture,
  onToggle,
  onRename,
  onPromote,
  onDelete,
  readOnly,
}: {
  step: Step;
  canReorder: boolean;
  dragGesture?: ReturnType<typeof Gesture.Pan>;
  onToggle: (stepId: string) => void;
  onRename: (stepId: string, title: string) => void;
  onPromote: (stepId: string, title: string) => void;
  onDelete: (stepId: string) => void;
  readOnly?: boolean;
}) {
  const palette = usePalette();
  const { t } = useI18n();

  const grip = (
    <View
      style={styles.gripHandle}
      accessibilityLabel={t("task.reorderStepAria")}
    >
      <GripVertical size={16} color={palette.textMuted} />
    </View>
  );

  return (
    <View style={styles.stepRow}>
      <Pressable
        style={[
          styles.stepCheck,
          {
            borderColor: step.completed ? palette.accent : palette.textMuted,
            backgroundColor: step.completed ? palette.accent : "transparent",
          },
        ]}
        onPress={() => onToggle(step.id)}
        hitSlop={8}
        accessibilityLabel={
          step.completed ? t("task.uncompleteStep") : t("task.completeStep")
        }
      >
        {step.completed ? (
          <Check size={12} color="#ffffff" strokeWidth={3} />
        ) : null}
      </Pressable>

      {readOnly ? (
        <Text
          style={[
            styles.stepTitle,
            { color: step.completed ? palette.textMuted : palette.text },
            step.completed && styles.titleDone,
          ]}
        >
          {step.title}
        </Text>
      ) : (
        <TextInput
          value={step.title}
          onChangeText={(next) => onRename(step.id, next)}
          multiline
          returnKeyType="done"
          blurOnSubmit
          style={[
            styles.stepTitle,
            styles.stepTitleInput,
            { color: step.completed ? palette.textMuted : palette.text },
            step.completed && styles.titleDone,
          ]}
        />
      )}

      {canReorder ? (
        dragGesture ? (
          <GestureDetector gesture={dragGesture}>{grip}</GestureDetector>
        ) : (
          grip
        )
      ) : null}

      <Pressable
        onPress={() => onPromote(step.id, step.title)}
        hitSlop={8}
        accessibilityLabel={t("task.promoteStep")}
      >
        <ArrowUpRight size={16} color={palette.textMuted} />
      </Pressable>

      <Pressable
        onPress={() => onDelete(step.id)}
        hitSlop={8}
        accessibilityLabel={t("task.deleteStep")}
      >
        <X size={16} color={palette.textMuted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "relative",
  },
  rowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  stepRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 11,
    paddingLeft: 4,
  },
  stepCheck: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.8,
    alignItems: "center",
    justifyContent: "center",
  },
  stepTitle: {
    flex: 1,
    fontSize: 15.5,
  },
  stepTitleInput: {
    padding: 0,
  },
  titleDone: {
    textDecorationLine: "line-through",
  },
  gripHandle: {
    paddingHorizontal: 4,
    paddingVertical: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  floatingWrap: {
    position: "absolute",
    top: 0,
    left: -6,
    right: -6,
    paddingHorizontal: 6,
    borderRadius: 10,
    borderWidth: 1.2,
    zIndex: 20,
    elevation: 6,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
  },
});
