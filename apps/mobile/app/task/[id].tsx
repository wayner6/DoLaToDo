import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Bell,
  Calendar,
  CalendarCheck,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  Clock,
  FileText,
  FolderInput,
  FolderOpen,
  Image as ImageIcon,
  Paperclip,
  Plus,
  Repeat,
  Search,
  Share2,
  Star,
  Sun,
  Sunrise,
  Tag,
  Trash2,
  X,
} from "lucide-react-native";
import {
  LIST_ACCENT_COLORS,
  activeTasks,
  addDaysISO,
  buildTaskTimeblock,
  clearTaskDueDate,
  clearTaskSchedule,
  dateToISO,
  daysBetweenISO,
  describeRecurrence,
  describeTaskReminder,
  displayListName,
  dueDateLabel,
  formatShortMonthDayWeekday,
  formatSpanProgressLabel,
  formatTaskScheduleLabel,
  getTaskSpanDays,
  hhmmToMinutes,
  isSpanTask,
  isTaskAllDay,
  isTaskInMyDay,
  isTaskInTomorrow,
  isTaskOverdueOnDate,
  minutesToHHmm,
  sanitizeTaskTimeblock,
  isEventTask,
  listById,
  myDayOptionsFromSettings,
  nextOccurrenceOnOrAfter,
  normalizeTaskSchedule,
  primaryReminderAt,
  reminderLabel,
  taskById,
  taskToScheduleFields,
  taskPriority,
  todayISO,
  type TaskPriority,
  toggleScheduleAllDay,
  type Task,
  tomorrowISO,
  type Attachment,
} from "@macrohard-todo/core";
import {
  mobileAdapter,
  resolveAttachmentUri,
  setPendingAttachmentMeta,
} from "../../src/adapter/mobileAdapter";
import { ActionSheet } from "../../src/components/ActionSheet";
import { BottomSheetOverlay } from "../../src/components/BottomSheetOverlay";
import { GlassCanvas } from "../../src/components/GlassCanvas";
import { SchedulePickerSheet } from "../../src/components/SchedulePickerSheet";
import { DraggableStepList } from "../../src/components/DraggableStepList";
import { MarkdownView } from "../../src/components/MarkdownView";
import { MoveToListSheet } from "../../src/components/MoveToListSheet";
import { NotesSheetModal } from "../../src/components/NotesSheetModal";
import { ReminderPickerSheet } from "../../src/components/ReminderPickerSheet";
import {
  ensureNotificationPermissionWithAlert,
  syncNotificationsAndBadgeNow,
} from "../../src/notifications/scheduler";
import { RepeatPickerSheet } from "../../src/components/RepeatPickerSheet";
import { useI18n } from "../../src/hooks/useI18n";
import { useMobileStore } from "../../src/store/useMobileStore";
import { usePalette } from "../../src/theme/colors";

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function TaskDetailScreen() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const palette = usePalette();
  const { locale, t } = useI18n();
  const db = useMobileStore((s) => s.db);
  const toggleComplete = useMobileStore((s) => s.toggleComplete);
  const toggleImportance = useMobileStore((s) => s.toggleImportance);
  const setTaskPriority = useMobileStore((s) => s.setTaskPriority);
  const updateTask = useMobileStore((s) => s.updateTask);
  const setMyDay = useMobileStore((s) => s.setMyDay);
  const setTaskTimeblock = useMobileStore((s) => s.setTaskTimeblock);
  const deleteTask = useMobileStore((s) => s.deleteTask);
  const addTask = useMobileStore((s) => s.addTask);
  const addStep = useMobileStore((s) => s.addStep);
  const updateStep = useMobileStore((s) => s.updateStep);
  const toggleStep = useMobileStore((s) => s.toggleStep);
  const deleteStep = useMobileStore((s) => s.deleteStep);
  const reorderSteps = useMobileStore((s) => s.reorderSteps);
  const addAttachment = useMobileStore((s) => s.addAttachment);
  const removeAttachment = useMobileStore((s) => s.removeAttachment);
  const ensureAttachment = useMobileStore((s) => s.ensureAttachment);

  const [stepDraft, setStepDraft] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  const [isDraggingStep, setIsDraggingStep] = useState(false);
  const [dueSheetOpen, setDueSheetOpen] = useState(false);
  const [tbSheetOpen, setTbSheetOpen] = useState(false);
  const [tbDate, setTbDate] = useState("");
  const [tbStartMin, setTbStartMin] = useState(9 * 60);
  const [tbDuration, setTbDuration] = useState(60);
  const [reminderSheetOpen, setReminderSheetOpen] = useState(false);
  const [repeatSheetOpen, setRepeatSheetOpen] = useState(false);
  const [moveSheetOpen, setMoveSheetOpen] = useState(false);
  const [notesSheetOpen, setNotesSheetOpen] = useState(false);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [tagSearch, setTagSearch] = useState("");
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [openingAttId, setOpeningAttId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<{
    uri: string;
    name: string;
    relPath: string;
  } | null>(null);

  const task = useMemo(() => taskById(db, id ?? null), [db, id]);
  const ownerList = useMemo(
    () => (task ? listById(db, task.listId) : undefined),
    [db, task],
  );
  const allDbTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of activeTasks(db)) {
      for (const raw of item.tags ?? []) {
        const clean = raw.trim();
        if (!clean) continue;
        counts.set(clean, (counts.get(clean) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name]) => name);
  }, [db]);

  if (!task || task.deletedAt) {
    return (
      <View
        style={[
          styles.container,
          { backgroundColor: palette.bg, paddingTop: insets.top + 16 },
        ]}
      >
        <Pressable style={styles.backRow} onPress={() => router.back()}>
          <ChevronLeft size={24} color={palette.accent} />
          <Text style={[styles.backText, { color: palette.accent }]}>
            {t("common.back")}
          </Text>
        </Pressable>
        <View style={styles.emptyWrap}>
          <Text style={{ color: palette.textSecondary }}>
            {t("task.notFound")}
          </Text>
        </View>
      </View>
    );
  }

  const today = todayISO();
  const tomorrow = tomorrowISO(today);
  const manuallyInMyDay = task.myDay === today;
  const inMyDay = isTaskInMyDay(
    task,
    today,
    myDayOptionsFromSettings(db.settings),
  );
  const manuallyInTomorrow = task.myDay === tomorrow;
  const inTomorrow = isTaskInTomorrow(
    task,
    tomorrow,
    db.settings.showDueTodayInMyDay ?? true,
  );
  const overdue = !task.completed && isTaskOverdueOnDate(task, today);
  const isEvent = isEventTask(task);
  const eventEnd = task.dueDate ?? task.startDate;
  const isPastEvent = isEvent && Boolean(eventEnd && eventEnd < today);
  const allDay = isTaskAllDay(task);
  const scheduleSummary = formatTaskScheduleLabel(task, locale, today);
  const spanProgress =
    isEvent || !task.completed
      ? formatSpanProgressLabel(task, today, locale)
      : null;
  const activeReminders = task.reminders ?? [];
  const activeSteps = task.steps
    .filter((s) => !s.deletedAt)
    .sort((a, b) => a.order - b.order);

  const jumpAnchor = task.startDate ?? task.dueDate;
  const jumpTarget =
    overdue && task.recurrence && jumpAnchor
      ? nextOccurrenceOnOrAfter(jumpAnchor, task.recurrence, today)
      : null;

  const ownerListName = ownerList
    ? displayListName(ownerList, locale)
    : t("list.defaultName");
  const footerDateLabel =
    !isEvent && task.completedAt
      ? t("date.completedAt", {
          date: formatShortMonthDayWeekday(task.completedAt, locale),
        })
      : t("date.createdOn", {
          date: formatShortMonthDayWeekday(task.createdAt, locale),
        });

  const handleDelete = () => {
    const perform = () => {
      deleteTask(task.id);
      router.back();
    };
    if (!db.settings.confirmBeforeDelete) {
      perform();
      return;
    }
    Alert.alert(
      t(isEvent ? "event.deleteConfirmTitle" : "task.deleteConfirmTitle"),
      t(isEvent ? "event.deleteConfirmMessage" : "task.deleteConfirmMessage", {
        title: task.title,
      }),
      [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("common.delete"), style: "destructive", onPress: perform },
      ],
    );
  };

  const handleSubmitStep = () => {
    const trimmed = stepDraft.trim();
    if (!trimmed) return;
    addStep(task.id, trimmed);
    setStepDraft("");
  };

  const handlePromoteStep = (stepId: string, title: string) => {
    Alert.alert(
      t("task.promoteStep"),
      t("task.promoteStepConfirm", { title, list: ownerListName }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("task.promote"),
          onPress: () => {
            addTask({ listId: task.listId, title });
            deleteStep(task.id, stepId);
          },
        },
      ],
    );
  };

  const activeAttachments = (task.attachments ?? []).filter(
    (a) => !a.deletedAt,
  );
  const taskTags = task.tags ?? [];
  const normalizedTagSearch = tagSearch.trim().replace(/^#+/, "");
  const filteredDbTags = normalizedTagSearch
    ? allDbTags.filter((tag) =>
        tag.toLowerCase().includes(normalizedTagSearch.toLowerCase()),
      )
    : allDbTags;
  const canCreateSearchedTag =
    Boolean(normalizedTagSearch) &&
    !allDbTags.some(
      (tag) => tag.toLowerCase() === normalizedTagSearch.toLowerCase(),
    );

  const closeTagPicker = () => {
    Keyboard.dismiss();
    setTagPickerOpen(false);
    setTagSearch("");
  };

  const commitTags = (raw: string) => {
    const parts = raw
      .split(/[,，;；\s]+/)
      .map((s) => s.trim().replace(/^#+/, ""))
      .filter(Boolean);
    if (parts.length > 0) {
      const next = Array.from(new Set([...taskTags, ...parts]));
      if (next.length !== taskTags.length) {
        updateTask(task.id, { tags: next });
      }
    }
    setTagDraft("");
  };

  const handleTagInputChange = (val: string) => {
    if (/[,，;；]/.test(val)) {
      const segments = val.split(/[,，;；]/);
      const trailing = segments.pop() ?? "";
      const ready = segments
        .map((s) => s.trim().replace(/^#+/, ""))
        .filter(Boolean);
      if (ready.length > 0) {
        const next = Array.from(new Set([...taskTags, ...ready]));
        if (next.length !== taskTags.length) {
          updateTask(task.id, { tags: next });
        }
      }
      setTagDraft(trailing);
      return;
    }
    setTagDraft(val);
  };

  const handleToggleTag = (tag: string) => {
    const exists = taskTags.includes(tag);
    const next = exists
      ? taskTags.filter((item) => item !== tag)
      : [...taskTags, tag];
    updateTask(task.id, { tags: next.length > 0 ? next : undefined });
  };

  const handleRemoveTag = (tag: string) => {
    const next = taskTags.filter((item) => item !== tag);
    updateTask(task.id, { tags: next.length > 0 ? next : undefined });
  };

  const savePickedAttachment = async (
    uri: string,
    preferredName?: string | null,
    preferredMime?: string | null,
  ) => {
    setAttaching(true);
    try {
      setPendingAttachmentMeta(uri, preferredName, preferredMime);
      await addAttachment(task.id, uri);
    } catch (err) {
      Alert.alert(
        t("task.attachFailed"),
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      setAttaching(false);
    }
  };

  const handlePickFromCamera = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(t("task.cameraPermTitle"), t("task.cameraPermBody"));
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.85,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      const fallbackName = `${t("task.photoPrefix")}_${Date.now()}.jpg`;
      await savePickedAttachment(
        asset.uri,
        asset.fileName || fallbackName,
        asset.mimeType,
      );
    } catch (err) {
      Alert.alert(
        t("task.cameraFailed"),
        err instanceof Error ? err.message : String(err),
      );
    }
  };

  const handlePickFromLibrary = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(t("task.libraryPermTitle"), t("task.libraryPermBody"));
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        quality: 0.9,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      await savePickedAttachment(asset.uri, asset.fileName, asset.mimeType);
    } catch (err) {
      Alert.alert(
        t("task.libraryFailed"),
        err instanceof Error ? err.message : String(err),
      );
    }
  };

  const handlePickDocument = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: "*/*",
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      await savePickedAttachment(asset.uri, asset.name, asset.mimeType);
    } catch (err) {
      Alert.alert(
        t("task.filePickFailed"),
        err instanceof Error ? err.message : String(err),
      );
    }
  };

  const handleOpenAttachment = async (att: Attachment) => {
    setOpeningAttId(att.id);
    try {
      const ok = await ensureAttachment(att.relPath);
      if (!ok) {
        Alert.alert(
          t("task.openAttachmentFailed"),
          t("task.attachmentNotSynced"),
        );
        return;
      }
      if (att.mime.startsWith("image/")) {
        setPreviewImage({
          uri: resolveAttachmentUri(att.relPath),
          name: att.name,
          relPath: att.relPath,
        });
        return;
      }
      await mobileAdapter.attachmentReveal(att.relPath);
    } catch (err) {
      Alert.alert(
        t("task.openAttachmentFailed"),
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      setOpeningAttId(null);
    }
  };

  const handleRemoveAttachment = (att: Attachment) => {
    if (!db.settings.confirmBeforeDelete) {
      removeAttachment(task.id, att.id);
      return;
    }
    Alert.alert(
      t("task.removeAttachment"),
      t("task.removeAttachmentConfirm", { name: att.name }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("common.remove"),
          style: "destructive",
          onPress: () => removeAttachment(task.id, att.id),
        },
      ],
    );
  };

  return (
    <GlassCanvas style={styles.container}>
      <KeyboardAvoidingView
        style={styles.container}
        behavior="padding"
      >
      {/* 顶部返回 */}
      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <Pressable style={styles.backRow} onPress={() => router.back()} hitSlop={10}>
          <ChevronLeft size={24} color={palette.accent} />
          <Text style={[styles.backText, { color: palette.accent }]}>
            {from || ownerListName || t("common.back")}
          </Text>
        </Pressable>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        scrollEnabled={!isDraggingStep}
        keyboardShouldPersistTaps="handled"
      >
        {/* 标题行 */}
        <View style={styles.titleRow}>
          {isEvent ? (
            <View style={styles.eventIcon}>
              {isPastEvent ? (
                <CalendarCheck size={20} color={palette.textMuted} />
              ) : (
                <Calendar size={20} color={palette.textMuted} />
              )}
            </View>
          ) : (
            <Pressable
              style={[
                styles.checkCircle,
                {
                  borderColor: task.completed ? palette.accent : palette.textMuted,
                  backgroundColor: task.completed ? palette.accent : "transparent",
                },
              ]}
              onPress={() => toggleComplete(task.id)}
              hitSlop={10}
            >
              {task.completed ? (
                <Check size={15} color="#ffffff" strokeWidth={3} />
              ) : null}
            </Pressable>
          )}

          <TextInput
            value={task.title}
            onChangeText={(text) => updateTask(task.id, { title: text })}
            multiline
            style={[
              styles.titleInput,
              {
                color:
                  (!isEvent && task.completed) || isPastEvent
                    ? palette.textMuted
                    : palette.text,
              },
              ((!isEvent && task.completed) || isPastEvent) && styles.titleDone,
            ]}
          />

          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            {([1, 2, 3, 4, 5] as const satisfies readonly TaskPriority[]).map((n) => {
              const cur = taskPriority(task);
              const filled = n <= cur;
              return (
                <Pressable
                  key={n}
                  onPress={() => setTaskPriority(task.id, cur === n ? 0 : n)}
                  hitSlop={4}
                  accessibilityLabel={`${n} ★`}
                >
                  <Star
                    size={18}
                    color={filled ? "#f59e0b" : palette.textMuted}
                    fill={filled ? "#f59e0b" : "transparent"}
                  />
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* 步骤列表（支持勾选、拖拽调序、提升为任务、删除） */}
        {!isEvent ? (
          <>
        {activeSteps.length > 0 ? (
          <DraggableStepList
            steps={activeSteps}
            onToggle={(stepId) => toggleStep(task.id, stepId)}
            onRename={(stepId, title) =>
              updateStep(task.id, stepId, { title })
            }
            onPromote={handlePromoteStep}
            onDelete={(stepId) => deleteStep(task.id, stepId)}
            onDragStateChange={setIsDraggingStep}
            onReorder={(nextIds) => reorderSteps(task.id, nextIds)}
          />
        ) : null}

        {/* 添加步骤 */}
        <View style={[styles.attrRow, { borderBottomColor: palette.border }]}>
          <Plus size={20} color={palette.accent} />
          <TextInput
            value={stepDraft}
            onChangeText={setStepDraft}
            placeholder={t("task.addStep")}
            placeholderTextColor={palette.accent}
            returnKeyType="done"
            onSubmitEditing={handleSubmitStep}
            style={[styles.stepInput, { color: palette.text }]}
          />
        </View>
          </>
        ) : null}

        {/* 日程全天行：标准原生 Switch 开关（对齐 PC 端 Fluent 规范） */}
        {isEvent ? (
          <View
            style={[styles.attrRow, { borderBottomColor: palette.border }]}
          >
            <Clock size={20} color={palette.textSecondary} />
            <Text style={[styles.attrText, { color: palette.text }]}>
              {t("schedule.allDay")}
            </Text>
            <Switch
              value={allDay}
              onValueChange={(next) =>
                updateTask(
                  task.id,
                  toggleScheduleAllDay(taskToScheduleFields(task), next, today),
                )
              }
              trackColor={{
                false: palette.dark ? "#48484c" : "#c7c7cc",
                true: palette.accent,
              }}
              thumbColor="#ffffff"
              accessibilityLabel={t("schedule.allDay")}
            />
          </View>
        ) : null}

        {/* 日期与时间段 */}
        {(() => {
          const eventEndDate = task.dueDate ?? task.startDate;
          const eventPast =
            isEvent && Boolean(eventEndDate && eventEndDate < today);
          const scheduleColor = overdue
            ? palette.danger
            : eventPast
              ? palette.textSecondary
              : scheduleSummary
                ? palette.accent
                : palette.textSecondary;
          return (
        <Pressable
          style={[styles.attrRow, { borderBottomColor: palette.border }]}
          onPress={() => {
            Keyboard.dismiss();
            setDueSheetOpen(true);
          }}
        >
          <Calendar size={20} color={scheduleColor} />
          <Text
            style={[
              styles.attrText,
              { color: scheduleColor },
            ]}
          >
            {scheduleSummary
              ? `${
                  isSpanTask(task)
                    ? scheduleSummary
                    : t("date.dueSuffix", { date: scheduleSummary })
                }${spanProgress ? ` · ${spanProgress}` : ""}`
              : t("schedule.add")}
          </Text>
          {scheduleSummary && !isEvent ? (
            <Pressable
              onPress={() =>
                updateTask(
                  task.id,
                  isSpanTask(task)
                    ? clearTaskSchedule()
                    : clearTaskDueDate(taskToScheduleFields(task)),
                )
              }
              hitSlop={10}
            >
              <X size={17} color={palette.textMuted} />
            </Pressable>
          ) : null}
        </Pressable>
          );
        })()}

        {/* 安排专注时段（仅待办，不改变截止日期） */}
        {!isEvent ? (() => {
          const activeTb = sanitizeTaskTimeblock(task.timeblock);
          const openTbSheet = () => {
            Keyboard.dismiss();
            if (activeTb) {
              setTbDate(activeTb.date);
              const s = hhmmToMinutes(activeTb.startTime);
              const e = hhmmToMinutes(activeTb.endTime);
              setTbStartMin(s);
              setTbDuration(Math.max(15, e - s));
            } else {
              const now = new Date();
              const nextHour = Math.min(22, now.getHours() + 1);
              setTbDate(task.dueDate && task.dueDate >= today ? task.dueDate : today);
              setTbStartMin(nextHour * 60);
              setTbDuration(60);
            }
            setTbSheetOpen(true);
          };
          return (
            <Pressable
              style={[styles.attrRow, { borderBottomColor: palette.border }]}
              onPress={openTbSheet}
            >
              <Clock
                size={20}
                color={activeTb ? palette.accent : palette.textSecondary}
              />
              <Text
                style={[
                  styles.attrText,
                  { color: activeTb ? palette.accent : palette.textSecondary },
                ]}
              >
                {activeTb
                  ? `${dueDateLabel(activeTb.date, locale)} · ${activeTb.startTime}–${activeTb.endTime}`
                  : t("calendar.timeblockAdd")}
              </Text>
              {activeTb ? (
                <Pressable
                  onPress={() => setTaskTimeblock(task.id, null)}
                  hitSlop={10}
                >
                  <X size={17} color={palette.textMuted} />
                </Pressable>
              ) : null}
            </Pressable>
          );
        })() : null}

        {/* 提醒：始终打开独立的提醒面板（有日期时支持预设多选 + 自定义日期时间钻取） */}
        <Pressable
          style={[styles.attrRow, { borderBottomColor: palette.border }]}
          onPress={() => setReminderSheetOpen(true)}
        >
          <Bell
            size={20}
            color={task.reminderAt || activeReminders.length > 0 ? palette.accent : palette.textSecondary}
          />
          <Text
            style={[
              styles.attrText,
              { color: task.reminderAt || activeReminders.length > 0 ? palette.accent : palette.textSecondary },
            ]}
          >
            {activeReminders.length > 1
              ? t("schedule.reminderCount", { count: activeReminders.length })
              : activeReminders.length === 1 && activeReminders[0].kind !== "absolute"
                ? describeTaskReminder(activeReminders[0], locale)
                : task.reminderAt
                  ? reminderLabel(task.reminderAt, locale)
                  : t("date.remindMe")}
          </Text>
          {task.reminderAt || activeReminders.length > 0 ? (
            <Pressable
              onPress={() =>
                updateTask(task.id, { reminderAt: undefined, reminders: undefined })
              }
              hitSlop={10}
            >
              <X size={17} color={palette.textMuted} />
            </Pressable>
          ) : null}
        </Pressable>

        {/* 重复 */}
        {!isEvent ? (
        <Pressable
          style={[styles.attrRow, { borderBottomColor: palette.border }]}
          onPress={() => setRepeatSheetOpen(true)}
        >
          <Repeat
            size={20}
            color={task.recurrence ? palette.accent : palette.textSecondary}
          />
          <Text
            style={[
              styles.attrText,
              { color: task.recurrence ? palette.accent : palette.textSecondary },
            ]}
          >
            {task.recurrence
              ? `${describeRecurrence(task.recurrence, locale)}${
                  task.recurrence.basis === "completion"
                    ? ` · ${t("repeat.basisCompletion")}`
                    : ""
                }`
              : t("repeat.label")}
          </Text>
          {task.recurrence ? (
            <Pressable
              onPress={() => updateTask(task.id, { recurrence: undefined })}
              hitSlop={10}
            >
              <X size={17} color={palette.textMuted} />
            </Pressable>
          ) : null}
        </Pressable>
        ) : null}

        {/* 逾期定期任务提示卡 */}
        {jumpTarget ? (
          <View style={[styles.warnCard, { backgroundColor: palette.warnBg }]}>
            <Text style={[styles.warnTitle, { color: palette.warnText }]}>
              {t("repeat.overdueTitle")}
            </Text>
            <Text style={[styles.warnBody, { color: palette.warnText }]}>
              {t("repeat.overdueBody", { date: jumpTarget })}
            </Text>
            <Pressable
              style={styles.warnBtn}
              onPress={() => {
                const anchor = task.startDate ?? task.dueDate ?? today;
                const span = isSpanTask(task);
                const spanDays = span ? getTaskSpanDays(task) : 0;
                const nextDue = span ? addDaysISO(jumpTarget, spanDays) : jumpTarget;
                const patch: Partial<Task> = {
                  startDate: span ? jumpTarget : undefined,
                  dueDate: nextDue,
                  occurrenceKey: `${task.seriesId ?? task.id}:${jumpTarget}`,
                };
                if (task.reminders && task.reminders.length > 0) {
                  const dayDelta = daysBetweenISO(anchor, jumpTarget);
                  const shiftedReminders = task.reminders.map((r) => {
                    if (r.kind !== "absolute") return { ...r };
                    const dt = new Date(r.at);
                    dt.setDate(dt.getDate() + dayDelta);
                    return { kind: "absolute" as const, at: dt.getTime() };
                  });
                  patch.reminders = shiftedReminders;
                  patch.reminderAt = primaryReminderAt({
                    startDate: patch.startDate,
                    startTime: task.startTime,
                    dueDate: patch.dueDate,
                    dueTime: task.dueTime,
                    isAllDay: task.isAllDay,
                    reminders: shiftedReminders,
                  });
                } else if (task.reminderAt) {
                  const reminder = new Date(task.reminderAt);
                  const offset = daysBetweenISO(anchor, dateToISO(reminder));
                  const shifted = new Date(`${jumpTarget}T00:00:00`);
                  shifted.setDate(shifted.getDate() + offset);
                  shifted.setHours(reminder.getHours(), reminder.getMinutes(), 0, 0);
                  patch.reminderAt = shifted.getTime();
                }
                updateTask(task.id, patch, { keepRecurrenceAnchor: true });
              }}
            >
              <Text style={[styles.warnBtnText, { color: palette.warnText }]}>
                {t("repeat.jumpToCurrent")}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {/* 所属清单（点击可移动到其他清单） */}
        <Pressable
          style={[styles.attrRow, { borderBottomColor: palette.border }]}
          onPress={() => {
            Keyboard.dismiss();
            setMoveSheetOpen(true);
          }}
        >
          <FolderInput size={20} color={palette.textSecondary} />
          <Text style={[styles.attrText, { color: palette.textSecondary }]}>
            {t("task.belongsToList", { name: ownerListName })}
          </Text>
        </Pressable>

        {/* 附件列表 */}
        {activeAttachments.map((att) => {
          const isImg = att.mime.startsWith("image/");
          const sizeText = formatFileSize(att.size);
          return (
            <Pressable
              key={att.id}
              style={[styles.attRow, { borderBottomColor: palette.border }]}
              onPress={() => void handleOpenAttachment(att)}
            >
              <View
                style={[styles.attIconBox, { backgroundColor: palette.bgGrouped }]}
              >
                {openingAttId === att.id ? (
                  <ActivityIndicator size="small" color={palette.accent} />
                ) : isImg ? (
                  <ImageIcon size={18} color={palette.accent} />
                ) : (
                  <FileText size={18} color={palette.accent} />
                )}
              </View>
              <View style={styles.attMeta}>
                <Text
                  numberOfLines={1}
                  style={[styles.attName, { color: palette.text }]}
                >
                  {att.name}
                </Text>
                {sizeText ? (
                  <Text
                    style={[styles.attSize, { color: palette.textMuted }]}
                  >
                    {sizeText}
                  </Text>
                ) : null}
              </View>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  handleRemoveAttachment(att);
                }}
                hitSlop={10}
                accessibilityLabel={t("task.removeAttachment")}
              >
                <X size={17} color={palette.textMuted} />
              </Pressable>
            </Pressable>
          );
        })}

        {/* 添加文件入口 */}
        <Pressable
          style={[styles.attrRow, { borderBottomColor: palette.border }]}
          onPress={() => setAttachMenuOpen(true)}
          disabled={attaching}
        >
          {attaching ? (
            <ActivityIndicator size="small" color={palette.accent} />
          ) : (
            <Paperclip size={20} color={palette.textSecondary} />
          )}
          <Text style={[styles.attrText, { color: palette.textSecondary }]}>
            {attaching ? t("task.savingFile") : t("task.addFile")}
          </Text>
        </Pressable>

        {/* 单条待办自定义标识色 */}
        <View
          style={[
            styles.tagsSection,
            { borderBottomColor: palette.border, paddingVertical: 12 },
          ]}
        >
          <Text
            style={{
              fontSize: 12,
              fontWeight: "500",
              color: palette.textSecondary,
              marginBottom: 8,
            }}
          >
            {t("task.accentColor")}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Pressable
              style={{
                height: 26,
                paddingHorizontal: 10,
                borderRadius: 13,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: palette.bgGrouped,
                borderWidth: !task.accentColor ? 2 : 1,
                borderColor: !task.accentColor ? palette.accent : palette.border,
              }}
              onPress={() => updateTask(task.id, { accentColor: undefined })}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: "500",
                  color: !task.accentColor ? palette.accent : palette.textSecondary,
                }}
              >
                {t("theme.listAccentAuto")}
              </Text>
            </Pressable>
            {LIST_ACCENT_COLORS.map((opt) => {
              const selected =
                task.accentColor?.toLowerCase() === opt.hex.toLowerCase();
              return (
                <Pressable
                  key={opt.id}
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 13,
                    backgroundColor: opt.hex,
                    alignItems: "center",
                    justifyContent: "center",
                    borderWidth: selected ? 2 : 0,
                    borderColor: palette.text,
                  }}
                  onPress={() =>
                    updateTask(task.id, {
                      accentColor: selected ? undefined : opt.hex,
                    })
                  }
                  accessibilityLabel={t(opt.labelKey)}
                >
                  {selected ? <Check size={13} color="#ffffff" strokeWidth={3} /> : null}
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* 标签（已打标签胶囊 + 行内新增 + 末尾已有标签滚动选择按钮） */}
        <View style={[styles.tagsSection, { borderBottomColor: palette.border }]}>
          <View style={styles.tagsMainRow}>
            <View style={styles.tagsIconWrap}>
              <Tag
                size={20}
                color={taskTags.length > 0 ? palette.accent : palette.textSecondary}
              />
            </View>
            <View style={styles.tagsWrap}>
              {taskTags.map((tag) => (
                <View
                  key={tag}
                  style={[
                    styles.tagChip,
                    {
                      backgroundColor: palette.dark ? "#1c3144" : "#e8f0fe",
                    },
                  ]}
                >
                  <Text
                    style={[styles.tagChipText, { color: palette.accent }]}
                    numberOfLines={1}
                  >
                    #{tag}
                  </Text>
                  <Pressable
                    onPress={() => handleRemoveTag(tag)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={t("task.deleteTagAria", { tag })}
                  >
                    <X size={13} color={palette.accent} />
                  </Pressable>
                </View>
              ))}
              <TextInput
                value={tagDraft}
                onChangeText={handleTagInputChange}
                placeholder={
                  taskTags.length > 0
                    ? t("task.addTagMore")
                    : t("task.addTagEnterHint")
                }
                placeholderTextColor={palette.textMuted}
                returnKeyType="done"
                blurOnSubmit={false}
                onSubmitEditing={() => commitTags(tagDraft)}
                onBlur={() => {
                  if (tagDraft.trim()) commitTags(tagDraft);
                }}
                accessibilityLabel={t("task.tags")}
                style={[styles.tagInput, { color: palette.text }]}
              />
            </View>
            {allDbTags.length > 0 ? (
              <Pressable
                style={styles.tagPickerBtn}
                onPress={() => {
                  Keyboard.dismiss();
                  setTagPickerOpen(true);
                }}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={t("task.tags")}
              >
                <ChevronDown size={18} color={palette.textMuted} />
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* 备注预览卡片（点击或点「打开」进入独立备注抽屉页） */}
        <Pressable
          style={({ pressed }) => [
            styles.notesPreviewBox,
            pressed && { opacity: 0.78 },
          ]}
          onPress={() => setNotesSheetOpen(true)}
        >
          {task.notes?.trim() ? (
            <>
              <MarkdownView content={task.notes} compact />
              <View style={styles.notesOpenRow}>
                <Text style={[styles.notesOpenText, { color: palette.accent }]}>
                  {t("common.open")}
                </Text>
              </View>
            </>
          ) : (
            <Text style={[styles.notesPlaceholder, { color: palette.textMuted }]}>
              {t("task.addNotes")}
            </Text>
          )}
        </Pressable>
      </ScrollView>

      {/* 固定底部创建日期 + 删除 */}
      <View
        style={[
          styles.footer,
          {
            borderTopColor: palette.border,
            backgroundColor: palette.bg,
            paddingBottom: Math.max(insets.bottom, 12),
          },
        ]}
      >
        <View style={{ width: 24 }} />
        <Text style={[styles.createdText, { color: palette.textMuted }]}>
          {footerDateLabel}
        </Text>
        <Pressable
          onPress={handleDelete}
          hitSlop={10}
          accessibilityLabel={t(isEvent ? "event.delete" : "task.delete")}
        >
          <Trash2 size={20} color={palette.textSecondary} />
        </Pressable>
      </View>

      </KeyboardAvoidingView>

      <Modal
        visible={tbSheetOpen}
        transparent
        statusBarTranslucent
        animationType="slide"
        onRequestClose={() => setTbSheetOpen(false)}
      >
        <Pressable
          style={styles.tbOverlay}
          onPress={() => setTbSheetOpen(false)}
        >
          <Pressable
            style={[
              styles.tbSheet,
              {
                backgroundColor: palette.card,
                paddingBottom: Math.max(insets.bottom, 16),
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={[styles.tbHandle, { backgroundColor: palette.border }]} />
            <View style={styles.tbHeader}>
              <Pressable onPress={() => setTbSheetOpen(false)} hitSlop={8}>
                <Text style={[styles.tbActionText, { color: palette.textSecondary }]}>
                  {t("common.cancel")}
                </Text>
              </Pressable>
              <Text style={[styles.tbTitle, { color: palette.text }]}>
                {t("calendar.timeblockLabel")}
              </Text>
              <Pressable
                hitSlop={8}
                onPress={() => {
                  const nextTb = buildTaskTimeblock(
                    tbDate || today,
                    tbStartMin,
                    tbDuration,
                  );
                  setTaskTimeblock(task.id, nextTb);
                  setTbSheetOpen(false);
                }}
              >
                <Text style={[styles.tbActionText, { color: palette.accent, fontWeight: "600" }]}>
                  {t("common.done")}
                </Text>
              </Pressable>
            </View>

            <View style={styles.tbBody}>
              {/* 日期快捷与微调 */}
              <View style={styles.tbRow}>
                <Pressable
                  style={[styles.tbStepBtn, { borderColor: palette.border }]}
                  onPress={() => setTbDate(addDaysISO(tbDate || today, -1))}
                >
                  <Text style={[styles.tbStepText, { color: palette.text }]}>−1d</Text>
                </Pressable>
                <Text style={[styles.tbDateValue, { color: palette.text }]}>
                  {dueDateLabel(tbDate || today, locale)} ({tbDate || today})
                </Text>
                <Pressable
                  style={[styles.tbStepBtn, { borderColor: palette.border }]}
                  onPress={() => setTbDate(addDaysISO(tbDate || today, 1))}
                >
                  <Text style={[styles.tbStepText, { color: palette.text }]}>+1d</Text>
                </Pressable>
              </View>
              <View style={styles.tbChipRow}>
                {[
                  { label: t("date.today"), iso: today },
                  { label: t("date.tomorrow"), iso: tomorrow },
                  { label: "+2d", iso: addDaysISO(today, 2) },
                ].map((opt) => {
                  const active = (tbDate || today) === opt.iso;
                  return (
                    <Pressable
                      key={opt.iso}
                      style={[
                        styles.tbChip,
                        {
                          borderColor: active ? palette.accent : palette.border,
                          backgroundColor: active
                            ? palette.dark
                              ? "rgba(88,166,255,0.16)"
                              : "rgba(37,100,207,0.1)"
                            : "transparent",
                        },
                      ]}
                      onPress={() => setTbDate(opt.iso)}
                    >
                      <Text
                        style={[
                          styles.tbChipText,
                          { color: active ? palette.accent : palette.textSecondary },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* 开始时间步进 */}
              <View style={styles.tbRow}>
                <Pressable
                  style={[styles.tbStepBtn, { borderColor: palette.border }]}
                  onPress={() => setTbStartMin((m) => Math.max(0, m - 15))}
                >
                  <Text style={[styles.tbStepText, { color: palette.text }]}>−15m</Text>
                </Pressable>
                <Text style={[styles.tbTimePreview, { color: palette.accent }]}>
                  {minutesToHHmm(tbStartMin)} –{" "}
                  {minutesToHHmm(Math.min(1439, tbStartMin + tbDuration))}
                </Text>
                <Pressable
                  style={[styles.tbStepBtn, { borderColor: palette.border }]}
                  onPress={() => setTbStartMin((m) => Math.min(23 * 60 + 30, m + 15))}
                >
                  <Text style={[styles.tbStepText, { color: palette.text }]}>+15m</Text>
                </Pressable>
              </View>

              {/* 常用开始时刻 */}
              <View style={styles.tbChipRow}>
                {[9 * 60, 10 * 60, 14 * 60, 16 * 60, 19 * 60].map((m) => {
                  const active = tbStartMin === m;
                  return (
                    <Pressable
                      key={m}
                      style={[
                        styles.tbChip,
                        {
                          borderColor: active ? palette.accent : palette.border,
                          backgroundColor: active
                            ? palette.dark
                              ? "rgba(88,166,255,0.16)"
                              : "rgba(37,100,207,0.1)"
                            : "transparent",
                        },
                      ]}
                      onPress={() => setTbStartMin(m)}
                    >
                      <Text
                        style={[
                          styles.tbChipText,
                          { color: active ? palette.accent : palette.textSecondary },
                        ]}
                      >
                        {minutesToHHmm(m)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* 时长快捷选项 */}
              <View style={styles.tbChipRow}>
                {[30, 60, 90, 120].map((mins) => {
                  const active = tbDuration === mins;
                  return (
                    <Pressable
                      key={mins}
                      style={[
                        styles.tbChip,
                        {
                          borderColor: active ? palette.accent : palette.border,
                          backgroundColor: active
                            ? palette.dark
                              ? "rgba(88,166,255,0.16)"
                              : "rgba(37,100,207,0.1)"
                            : "transparent",
                        },
                      ]}
                      onPress={() => setTbDuration(mins)}
                    >
                      <Text
                        style={[
                          styles.tbChipText,
                          { color: active ? palette.accent : palette.textSecondary },
                        ]}
                      >
                        {t("calendar.timeblockDuration", { minutes: mins })}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {sanitizeTaskTimeblock(task.timeblock) ? (
                <Pressable
                  style={[styles.tbClearBtn, { borderColor: palette.border }]}
                  onPress={() => {
                    setTaskTimeblock(task.id, null);
                    setTbSheetOpen(false);
                  }}
                >
                  <Text style={[styles.tbClearText, { color: palette.danger }]}>
                    {t("calendar.timeblockClear")}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <SchedulePickerSheet
        visible={dueSheetOpen}
        value={taskToScheduleFields(task)}
        kind={isEvent ? "event" : "todo"}
        weekStartsOn={db.settings.weekStartsOn}
        onClose={() => setDueSheetOpen(false)}
        onConfirm={(next) => {
          updateTask(task.id, next);
          if (next.reminderAt && db.settings.reminderEnabled) {
            void ensureNotificationPermissionWithAlert(t).then((st) => {
              if (st === "granted") {
                void syncNotificationsAndBadgeNow(useMobileStore.getState().db);
              }
            });
          }
        }}
      />
      <ReminderPickerSheet
        visible={reminderSheetOpen}
        value={task.reminderAt}
        schedule={taskToScheduleFields(task)}
        kind={isEvent ? "event" : "todo"}
        weekStartsOn={db.settings.weekStartsOn}
        onClose={() => setReminderSheetOpen(false)}
        onConfirmReminders={(reminders) => {
          const next = normalizeTaskSchedule(
            {
              ...taskToScheduleFields(task),
              reminders: reminders.length > 0 ? reminders : undefined,
            },
            undefined,
            { kind: isEvent ? "event" : "todo" },
          );
          updateTask(task.id, {
            reminders: next.reminders,
            reminderAt: next.reminderAt,
          });
          if (next.reminderAt && db.settings.reminderEnabled) {
            void ensureNotificationPermissionWithAlert(t).then((st) => {
              if (st === "granted") {
                void syncNotificationsAndBadgeNow(useMobileStore.getState().db);
              }
            });
          }
        }}
        onConfirm={(reminderAt) => {
          updateTask(task.id, {
            reminderAt,
            reminders: reminderAt
              ? [{ kind: "absolute", at: reminderAt }]
              : undefined,
          });
          if (reminderAt && db.settings.reminderEnabled) {
            void ensureNotificationPermissionWithAlert(t).then((st) => {
              if (st === "granted") {
                void syncNotificationsAndBadgeNow(useMobileStore.getState().db);
              }
            });
          }
        }}
      />
      <RepeatPickerSheet
        visible={repeatSheetOpen}
        value={task.recurrence}
        weekStartsOn={db.settings.weekStartsOn}
        hideCompletionBasis={isEvent}
        onClose={() => setRepeatSheetOpen(false)}
        onConfirm={(recurrence) => {
          if (!recurrence) {
            updateTask(task.id, { recurrence: undefined });
            return;
          }
          const nextDue = task.dueDate ?? today;
          const anchorIso = task.startDate ?? nextDue;
          const anchorBase = new Date(`${anchorIso}T00:00:00`);
          const withAnchor =
            recurrence.freq === "monthly" || recurrence.freq === "yearly"
              ? {
                  ...recurrence,
                  anchorDay: anchorBase.getDate(),
                  anchorMonth:
                    recurrence.freq === "yearly"
                      ? anchorBase.getMonth()
                      : undefined,
                }
              : recurrence;
          updateTask(task.id, {
            recurrence: {
              ...withAnchor,
              occurrenceIndex: withAnchor.occurrenceIndex ?? 1,
            },
            dueDate: nextDue,
          });
        }}
      />
      <MoveToListSheet
        task={moveSheetOpen ? task : null}
        onClose={() => setMoveSheetOpen(false)}
      />
      <BottomSheetOverlay
        visible={tagPickerOpen}
        onClose={closeTagPicker}
        sheetStyle={[
          styles.tagSheet,
          {
            backgroundColor: palette.card,
            height: Math.max(360, Math.round(windowHeight * 0.5)),
            maxHeight: Math.round(windowHeight * 0.8),
            paddingBottom: Math.max(insets.bottom, 16),
          },
        ]}
      >
        <View style={styles.tagSheetBody}>
        <View style={[styles.tagSheetHandle, { backgroundColor: palette.border }]} />
        <View style={styles.tagSheetHeader}>
          {taskTags.length > 0 ? (
            <Pressable
              style={styles.tagSheetSide}
              onPress={() => updateTask(task.id, { tags: undefined })}
              hitSlop={10}
            >
              <Text style={{ color: palette.danger, fontSize: 15 }}>
                {t("common.clear")}
              </Text>
            </Pressable>
          ) : (
            <View style={styles.tagSheetSide} />
          )}
          <Text style={[styles.tagSheetTitle, { color: palette.text }]}>
            {t("task.tags")}
          </Text>
          <Pressable
            style={[styles.tagSheetSide, styles.tagSheetRight]}
            onPress={closeTagPicker}
            hitSlop={10}
          >
            <Text style={{ color: palette.accent, fontSize: 15.5, fontWeight: "600" }}>
              {t("common.done")}
            </Text>
          </Pressable>
        </View>
        <View
          style={[
            styles.tagSearchWrap,
            { backgroundColor: palette.bgGrouped, borderColor: palette.border },
          ]}
        >
          <Search size={16} color={palette.textMuted} />
          <TextInput
            value={tagSearch}
            onChangeText={setTagSearch}
            placeholder={t("common.search")}
            placeholderTextColor={palette.textMuted}
            returnKeyType="done"
            onSubmitEditing={() => {
              if (canCreateSearchedTag) {
                commitTags(normalizedTagSearch);
                setTagSearch("");
              }
            }}
            style={[styles.tagSearchInput, { color: palette.text }]}
          />
          {tagSearch ? (
            <Pressable onPress={() => setTagSearch("")} hitSlop={8}>
              <X size={15} color={palette.textMuted} />
            </Pressable>
          ) : null}
        </View>
        <ScrollView
          style={styles.tagSheetScroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {canCreateSearchedTag ? (
            <Pressable
              style={({ pressed }) => [
                styles.tagSheetRow,
                { borderBottomColor: palette.border },
                pressed && { backgroundColor: palette.bgGrouped },
              ]}
              onPress={() => {
                commitTags(normalizedTagSearch);
                setTagSearch("");
              }}
            >
              <Plus size={17} color={palette.accent} />
              <Text
                numberOfLines={1}
                style={[
                  styles.tagSheetLabel,
                  { color: palette.accent, fontWeight: "600" },
                ]}
              >
                {t("common.add")} #{normalizedTagSearch}
              </Text>
            </Pressable>
          ) : null}
          {filteredDbTags.map((tag) => {
            const selected = taskTags.includes(tag);
            return (
              <Pressable
                key={tag}
                style={({ pressed }) => [
                  styles.tagSheetRow,
                  { borderBottomColor: palette.border },
                  pressed && { backgroundColor: palette.bgGrouped },
                ]}
                onPress={() => handleToggleTag(tag)}
              >
                <Tag
                  size={17}
                  color={selected ? palette.accent : palette.textSecondary}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tagSheetLabel,
                    {
                      color: selected ? palette.accent : palette.text,
                      fontWeight: selected ? "600" : "400",
                    },
                  ]}
                >
                  #{tag}
                </Text>
                {selected ? (
                  <Check size={18} color={palette.accent} strokeWidth={2.5} />
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
        </View>
      </BottomSheetOverlay>
      <NotesSheetModal
        visible={notesSheetOpen}
        taskTitle={task.title}
        value={task.notes ?? ""}
        onSave={(notes) => updateTask(task.id, { notes })}
        onClose={() => setNotesSheetOpen(false)}
      />
      <ActionSheet
        visible={attachMenuOpen}
        title={t("task.addFile")}
        onClose={() => setAttachMenuOpen(false)}
        items={[
          {
            key: "camera",
            label: t("task.attachFromCamera"),
            icon: <Camera size={20} color={palette.textSecondary} />,
            onPress: () => void handlePickFromCamera(),
          },
          {
            key: "library",
            label: t("task.attachFromLibrary"),
            icon: <ImageIcon size={20} color={palette.textSecondary} />,
            onPress: () => void handlePickFromLibrary(),
          },
          {
            key: "document",
            label: t("task.attachFromFiles"),
            icon: <FolderOpen size={20} color={palette.textSecondary} />,
            onPress: () => void handlePickDocument(),
          },
        ]}
      />
      <Modal
        visible={Boolean(previewImage)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewImage(null)}
      >
        <View style={styles.previewOverlay}>
          <View
            style={[
              styles.previewTopBar,
              { paddingTop: Math.max(insets.top, 16) + 6 },
            ]}
          >
            <Pressable
              onPress={() => setPreviewImage(null)}
              hitSlop={12}
              style={styles.previewBtn}
            >
              <X size={24} color="#ffffff" />
            </Pressable>
            <Text
              numberOfLines={1}
              style={styles.previewTitle}
            >
              {previewImage?.name ?? ""}
            </Text>
            <Pressable
              onPress={() => {
                if (!previewImage) return;
                void mobileAdapter
                  .attachmentReveal(previewImage.relPath)
                  .catch((err) =>
                    Alert.alert(
                      t("task.shareFailed"),
                      err instanceof Error ? err.message : String(err),
                    ),
                  );
              }}
              hitSlop={12}
              style={styles.previewBtn}
            >
              <Share2 size={21} color="#ffffff" />
            </Pressable>
          </View>
          {previewImage ? (
            <Image
              source={{ uri: previewImage.uri }}
              style={styles.previewImage}
              resizeMode="contain"
            />
          ) : null}
        </View>
      </Modal>
    </GlassCanvas>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  backRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  backText: {
    fontSize: 17,
    fontWeight: "500",
  },
  emptyWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  scroll: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 18,
    paddingBottom: 32,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 14,
  },
  checkCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  eventIcon: {
    width: 26,
    height: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  titleInput: {
    flex: 1,
    fontSize: 20,
    fontWeight: "600",
    padding: 0,
  },
  titleDone: {
    textDecorationLine: "line-through",
  },
  stepRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 11,
    paddingLeft: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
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
    fontSize: 15,
  },
  stepInput: {
    flex: 1,
    fontSize: 15.5,
    padding: 0,
  },
  attrRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },

  attrText: {
    flex: 1,
    fontSize: 15.5,
  },
  tagsSection: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tagsMainRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 16,
  },
  tagsIconWrap: {
    height: 28,
    justifyContent: "center",
  },
  tagsWrap: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  tagChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingLeft: 8,
    paddingRight: 6,
    paddingVertical: 4,
    borderRadius: 4,
    maxWidth: "100%",
  },
  tagChipText: {
    fontSize: 13.5,
    fontWeight: "500",
    flexShrink: 1,
  },
  tagInput: {
    flexGrow: 1,
    minWidth: 110,
    height: 28,
    fontSize: 15,
    padding: 0,
  },
  tagPickerBtn: {
    height: 28,
    width: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  tagSheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingTop: 10,
  },
  tagSheetBody: {
    flex: 1,
  },
  tagSheetScroll: {
    flex: 1,
  },
  tagSheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 10,
  },
  tagSheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 12,
  },
  tagSheetSide: {
    minWidth: 52,
  },
  tagSheetRight: {
    alignItems: "flex-end",
  },
  tagSheetTitle: {
    fontSize: 16.5,
    fontWeight: "600",
  },
  tagSearchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    height: 38,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tagSearchInput: {
    flex: 1,
    fontSize: 14.5,
    padding: 0,
  },
  tagSheetRow: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tagSheetLabel: {
    flex: 1,
    fontSize: 15.5,
  },
  warnCard: {
    borderRadius: 12,
    padding: 16,
    marginVertical: 14,
    gap: 8,
  },
  warnTitle: {
    fontSize: 15.5,
    fontWeight: "600",
  },
  warnBody: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  warnBtn: {
    alignSelf: "flex-end",
    paddingTop: 4,
  },
  warnBtnText: {
    fontSize: 14.5,
    fontWeight: "600",
  },
  notesPreviewBox: {
    paddingVertical: 16,
    gap: 10,
  },
  notesPreviewText: {
    fontSize: 15.5,
    lineHeight: 24,
  },
  notesOpenRow: {
    alignItems: "flex-end",
  },
  notesOpenText: {
    fontSize: 15,
    fontWeight: "500",
  },
  notesPlaceholder: {
    fontSize: 15.5,
    paddingVertical: 4,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  createdText: {
    fontSize: 13.5,
  },
  attRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  attIconBox: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  attMeta: {
    flex: 1,
    gap: 2,
  },
  attName: {
    fontSize: 15,
    fontWeight: "500",
  },
  attSize: {
    fontSize: 12.5,
  },
  previewOverlay: {
    flex: 1,
    backgroundColor: "#000000",
  },
  previewTopBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 12,
  },
  previewBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  previewTitle: {
    flex: 1,
    color: "#ffffff",
    fontSize: 15.5,
    fontWeight: "500",
    textAlign: "center",
  },
  previewImage: {
    flex: 1,
    width: "100%",
  },
  tbOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.42)",
    justifyContent: "flex-end",
  },
  tbSheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  tbHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 10,
  },
  tbHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  tbTitle: {
    fontSize: 16,
    fontWeight: "600",
  },
  tbActionText: {
    fontSize: 15,
  },
  tbBody: {
    gap: 12,
    paddingBottom: 8,
  },
  tbRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  tbStepBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tbStepText: {
    fontSize: 13,
    fontWeight: "500",
  },
  tbDateValue: {
    fontSize: 15,
    fontWeight: "600",
  },
  tbTimePreview: {
    fontSize: 18,
    fontWeight: "700",
  },
  tbChipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  tbChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tbChipText: {
    fontSize: 13,
    fontWeight: "500",
  },
  tbClearBtn: {
    marginTop: 4,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
  },
  tbClearText: {
    fontSize: 14,
    fontWeight: "600",
  },
});
