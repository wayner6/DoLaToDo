import {
  Calendar,
  CheckCircle2,
  Copy,
  FolderInput,
  Star,
  Sun,
  Sunrise,
  Trash2,
  X,
} from "lucide-react-native";
import { addDaysISO, isEventTask, todayISO, type Task } from "@dolatodo/core";
import { useI18n } from "../hooks/useI18n";
import { usePalette } from "../theme/colors";
import { ActionSheet, type ActionSheetItem } from "./ActionSheet";

interface TaskActionSheetProps {
  task: Task | null;
  listName?: string;
  onClose: () => void;
  onToggleMyDay: (task: Task) => void;
  onToggleTomorrow?: (task: Task) => void;
  onToggleStar: (task: Task) => void;
  onToggleComplete: (task: Task) => void;
  onSetDueDate: (task: Task, dueDate: string) => void;
  onPickDueDate: (task: Task) => void;
  onClearDueDate?: (task: Task) => void;
  onMoveToList: (task: Task) => void;
  onDuplicate: (task: Task) => void;
  onDelete: (task: Task) => void;
}

/** 任务长按底部动作面板（完整对齐 PC 端右键 TaskContextMenu） */
export function TaskActionSheet({
  task,
  listName,
  onClose,
  onToggleMyDay,
  onToggleTomorrow,
  onToggleStar,
  onToggleComplete,
  onSetDueDate,
  onPickDueDate,
  onClearDueDate,
  onMoveToList,
  onDuplicate,
  onDelete,
}: TaskActionSheetProps) {
  const palette = usePalette();
  const { t } = useI18n();
  const today = todayISO();
  const tomorrow = addDaysISO(today, 1);

  const isEvent = Boolean(task && isEventTask(task));

  const items: ActionSheetItem[] = task
    ? [
        ...(isEvent
          ? [
              {
                key: "event-today",
                label: t("event.moveTodayAction"),
                sublabel: today,
                icon: <Calendar size={19} color={palette.textSecondary} />,
                onPress: () => onSetDueDate(task, today),
              },
              {
                key: "event-tomorrow",
                label: t("event.moveTomorrowAction"),
                sublabel: tomorrow,
                icon: <Calendar size={19} color={palette.textSecondary} />,
                onPress: () => onSetDueDate(task, tomorrow),
              },
              {
                key: "event-pick",
                label: t("date.pickDate"),
                icon: <Calendar size={19} color={palette.textSecondary} />,
                onPress: () => onPickDueDate(task),
              },
            ]
          : [
              {
                key: "myday",
                label:
                  task.myDay === today
                    ? t("task.removeFromMyDay")
                    : t("task.addToMyDay"),
                icon: (
                  <Sun
                    size={19}
                    color={
                      task.myDay === today
                        ? palette.accent
                        : palette.textSecondary
                    }
                  />
                ),
                accent: task.myDay === today,
                onPress: () => onToggleMyDay(task),
              },
              ...(onToggleTomorrow
                ? [
                    {
                      key: "tomorrow",
                      label:
                        task.myDay === tomorrow
                          ? t("task.removeFromTomorrow")
                          : t("task.addToTomorrow"),
                      icon: (
                        <Sunrise
                          size={19}
                          color={
                            task.myDay === tomorrow
                              ? palette.accent
                              : palette.textSecondary
                          }
                        />
                      ),
                      accent: task.myDay === tomorrow,
                      onPress: () => onToggleTomorrow(task),
                    },
                  ]
                : []),
              {
                key: "complete",
                label: task.completed ? t("task.uncomplete") : t("task.complete"),
                icon: (
                  <CheckCircle2
                    size={19}
                    color={
                      task.completed ? palette.accent : palette.textSecondary
                    }
                  />
                ),
                onPress: () => onToggleComplete(task),
              },
              {
                key: "due-today",
                label: t("task.dueTodayAction"),
                sublabel: today,
                icon: <Calendar size={19} color={palette.textSecondary} />,
                dividerBefore: true,
                onPress: () => onSetDueDate(task, today),
              },
              {
                key: "due-tomorrow",
                label: t("task.dueTomorrowAction"),
                sublabel: tomorrow,
                icon: <Calendar size={19} color={palette.textSecondary} />,
                onPress: () => onSetDueDate(task, tomorrow),
              },
              {
                key: "due-pick",
                label: t("date.pickDate"),
                icon: <Calendar size={19} color={palette.textSecondary} />,
                onPress: () => onPickDueDate(task),
              },
              ...(task.dueDate && onClearDueDate
                ? [
                    {
                      key: "due-clear",
                      label: t("task.removeDueDate"),
                      icon: <X size={19} color={palette.textSecondary} />,
                      onPress: () => onClearDueDate(task),
                    },
                  ]
                : []),
            ]),
        {
          key: "star",
          label:
            task.importance === "high"
              ? t("task.unmarkImportant")
              : t("task.markImportant"),
          icon: (
            <Star
              size={19}
              color={
                task.importance === "high"
                  ? palette.accent
                  : palette.textSecondary
              }
              fill={
                task.importance === "high" ? palette.accent : "transparent"
              }
            />
          ),
          accent: task.importance === "high",
          dividerBefore: true,
          onPress: () => onToggleStar(task),
        },
        {
          key: "move",
          label: t(isEvent ? "event.moveToEllipsis" : "task.moveToEllipsis"),
          icon: <FolderInput size={19} color={palette.textSecondary} />,
          dividerBefore: isEvent,
          onPress: () => onMoveToList(task),
        },
        {
          key: "duplicate",
          label: t("task.duplicate"),
          icon: <Copy size={19} color={palette.textSecondary} />,
          onPress: () => onDuplicate(task),
        },
        {
          key: "delete",
          label: t(isEvent ? "event.delete" : "task.delete"),
          icon: <Trash2 size={19} color={palette.danger} />,
          danger: true,
          dividerBefore: true,
          onPress: () => onDelete(task),
        },
      ]
    : [];

  return (
    <ActionSheet
      visible={Boolean(task)}
      title={task?.title}
      subtitle={listName ? t("task.belongsToList", { name: listName }) : undefined}
      items={items}
      onClose={onClose}
    />
  );
}
