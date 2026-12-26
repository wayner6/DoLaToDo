import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { open } from "@tauri-apps/plugin-dialog";
import { api } from "../../adapter/api";
import { useI18n } from "../../hooks/useI18n";
import { useStore } from "../../store/useStore";
import {
  LIST_ACCENT_COLORS,
  t as coreT,
  taskPriority,
  type Locale,
  type RecurrenceRule,
  type Step,
  type Task,
} from "@dolatodo/core";
import { TimeblockPicker } from "../ui/DateTimePicker";
import { SchedulePicker } from "../ui/SchedulePicker";
import { StarRating } from "../ui/StarRating";
import { RepeatDialog } from "../dialogs/RepeatDialog";
import { MarkdownNotes } from "./MarkdownNotes";
import {
  buildTaskTimeblock,
  clearTaskSchedule,
  dateToISO,
  dayLabel,
  daysBetweenISO,
  describeTaskReminders,
  formatTaskScheduleLabel,
  formatFileSize,
  isTaskOverdueOnDate,
  primaryReminderAt,
  sanitizeTaskTimeblock,
  taskToScheduleFields,
  todayISO,
} from "@dolatodo/core";
import {
  describeRecurrence,
  nextOccurrenceOnOrAfter,
} from "@dolatodo/core";
import {
  AttachIcon,
  CalendarCheckIcon,
  CalendarDaysIcon,
  CalendarIcon,
  CalendarRangeIcon,
  CheckIcon,
  CheckSmallIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleIcon,
  ClockIcon,
  CloseIcon,
  CompletedIcon,
  GripVerticalIcon,
  MoreVerticalIcon,
  PlusIcon,
  RepeatIcon,
  SparklesIcon,
  TagIcon,
  TrashIcon,
} from "../ui/icons";

function createdAtLabel(ts: number, locale: Locale): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return coreT("date.justNow", undefined, locale);
  if (diff < 3_600_000) {
    return coreT("date.minutesAgo", { n: Math.floor(diff / 60_000) }, locale);
  }
  const date = new Date(ts);
  const today = new Date();
  const startOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(today) - startOfDay(date)) / 86400000);
  if (days === 0 && diff < 86_400_000) {
    return coreT("date.hoursAgo", { n: Math.floor(diff / 3_600_000) }, locale);
  }
  if (days === 1) return coreT("date.yesterday", undefined, locale);
  return date.toLocaleDateString(locale);
}

export function TaskDetail() {
  const { locale, t } = useI18n();
  const db = useStore((s) => s.db);
  const selectedId = useStore((s) => s.selectedTaskId);
  const selectTask = useStore((s) => s.selectTask);
  const updateTask = useStore((s) => s.updateTask);
  const toggleComplete = useStore((s) => s.toggleComplete);
  const deleteTask = useStore((s) => s.deleteTask);
  const confirmDelete = useStore((s) => s.confirmDelete);
  const addTask = useStore((s) => s.addTask);
  const setTaskPriority = useStore((s) => s.setTaskPriority);
  const setTaskTimeblock = useStore((s) => s.setTaskTimeblock);
  const addStep = useStore((s) => s.addStep);
  const updateStep = useStore((s) => s.updateStep);
  const toggleStep = useStore((s) => s.toggleStep);
  const deleteStep = useStore((s) => s.deleteStep);
  const reorderSteps = useStore((s) => s.reorderSteps);
  const addAttachment = useStore((s) => s.addAttachment);
  const removeAttachment = useStore((s) => s.removeAttachment);
  const ensureAttachment = useStore((s) => s.ensureAttachment);

  const task = db.tasks.find((t) => t.id === selectedId && !t.deletedAt);

  const [menu, setMenu] = useState<"repeat" | null>(null);
  const [picker, setPicker] = useState<"schedule" | "timeblock" | null>(null);
  const [repeatDialogOpen, setRepeatDialogOpen] = useState(false);
  const [stepTitle, setStepTitle] = useState("");
  const [stepInputFocused, setStepInputFocused] = useState(false);
  const [stepMenu, setStepMenu] = useState<{
    stepId: string;
    x: number;
    y: number;
  } | null>(null);
  const [tagInput, setTagInput] = useState("");
  const tagInputRef = useRef<HTMLInputElement>(null);
  const tagComposingRef = useRef(false);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const stepInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const stepMenuRef = useRef<HTMLDivElement>(null);
  const stepSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  useEffect(() => {
    setMenu(null);
    setPicker(null);
    setRepeatDialogOpen(false);
    setStepTitle("");
    setStepInputFocused(false);
    setStepMenu(null);
    setTagInput("");
  }, [selectedId]);

  useEffect(() => {
    if (!stepMenu) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        stepMenuRef.current &&
        !stepMenuRef.current.contains(event.target as Node)
      ) {
        setStepMenu(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setStepMenu(null);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [stepMenu]);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target)) return;
      if ((target as HTMLElement).closest?.(".detail-row-wrap")) return;
      setMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setMenu(null);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [menu]);

  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [task?.title, selectedId]);

  if (!task) return null;

  const steps = task.steps.filter((s) => !s.deletedAt).sort((a, b) => a.order - b.order);
  const attachments = (task.attachments ?? []).filter((a) => !a.deletedAt);
  const today = todayISO();
  const stepEditing = stepInputFocused || stepTitle.length > 0;

  const setRecurrence = (rule: RecurrenceRule | undefined) => {
    updateTask(task.id, {
      recurrence: rule
        ? { ...rule, occurrenceIndex: rule.occurrenceIndex ?? 1 }
        : undefined,
      // 没有截止日期时设置重复：默认用今天作为锚点
      ...(rule && !task.dueDate ? { dueDate: todayISO() } : {}),
    });
  };

  /** 每月/每年把原始日号（和月份）记进规则，避免遇到短月后日期漂移 */
  const withRecurrenceAnchor = (rule: RecurrenceRule): RecurrenceRule => {
    if (rule.freq !== "monthly" && rule.freq !== "yearly") return rule;
    const anchor = task.dueDate;
    const base = anchor ? new Date(`${anchor}T00:00:00`) : new Date();
    return {
      ...rule,
      anchorDay: base.getDate(),
      anchorMonth: rule.freq === "yearly" ? base.getMonth() : undefined,
    };
  };

  const applyRepeat = (rule: RecurrenceRule) => {
    setRecurrence(withRecurrenceAnchor(rule));
    setMenu(null);
  };

  const overdueRecurring = Boolean(
    !task.completed &&
      task.recurrence &&
      task.dueDate &&
      task.dueDate < todayISO(),
  );

  const jumpToCurrent = () => {
    if (!task.recurrence || !task.dueDate) return;
    const anchor = task.dueDate;
    const next = nextOccurrenceOnOrAfter(anchor, task.recurrence, todayISO());
    if (!next) return;
    const patch: Partial<Task> = {
      dueDate: next,
      occurrenceKey: `${task.seriesId ?? task.id}:${next}`,
    };
    if (task.reminders && task.reminders.length > 0) {
      const dayDelta = daysBetweenISO(anchor, next);
      const shiftedReminders = task.reminders.map((r) => {
        if (r.kind !== "absolute") return { ...r };
        const dt = new Date(r.at);
        dt.setDate(dt.getDate() + dayDelta);
        return { kind: "absolute" as const, at: dt.getTime() };
      });
      patch.reminders = shiftedReminders;
      patch.reminderAt = primaryReminderAt({
        dueDate: patch.dueDate,
        dueTime: task.dueTime,
        isAllDay: task.isAllDay,
        reminders: shiftedReminders,
      });
    } else if (task.reminderAt) {
      const reminder = new Date(task.reminderAt);
      const offset = daysBetweenISO(anchor, dateToISO(reminder));
      const shifted = new Date(`${next}T00:00:00`);
      shifted.setDate(shifted.getDate() + offset);
      shifted.setHours(reminder.getHours(), reminder.getMinutes(), 0, 0);
      patch.reminderAt = shifted.getTime();
    }
    updateTask(task.id, patch, { keepRecurrenceAnchor: true });
  };

  const scheduleOverdue = !task.completed && isTaskOverdueOnDate(task, today);
  const schedule = taskToScheduleFields(task);
  const scheduleLabel = formatTaskScheduleLabel(task, locale, today);
  const hasReminder = Boolean(schedule.reminders?.length);
  const commitTags = (raw: string) => {
    const parts = raw
      .split(/[,，;；\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      const existing = task.tags ?? [];
      const next = Array.from(new Set([...existing, ...parts]));
      if (next.length !== existing.length) {
        updateTask(task.id, { tags: next });
      }
    }
    setTagInput("");
  };

  const handleTagInputChange = (val: string) => {
    if (!tagComposingRef.current && /[,，;；]/.test(val)) {
      const segments = val.split(/[,，;；]/);
      const trailing = segments.pop() ?? "";
      const ready = segments
        .flatMap((seg) => seg.split(/\s+/))
        .map((s) => s.trim())
        .filter(Boolean);
      if (ready.length > 0) {
        const existing = task.tags ?? [];
        const next = Array.from(new Set([...existing, ...ready]));
        if (next.length !== existing.length) {
          updateTask(task.id, { tags: next });
        }
      }
      setTagInput(trailing);
      return;
    }
    setTagInput(val);
  };

  return (
    <>
    <section className="detail-panel">
      <div className="detail-topbar">
        <button
          type="button"
          className="icon-btn detail-close-btn"
          onClick={() => selectTask(null)}
          title={t("common.close")}
          aria-label={t("common.close")}
        >
          <CloseIcon size={16} strokeWidth={1.5} />
        </button>
      </div>
      <div className="detail-scroll">
        <div className="detail-card detail-title-card">
          <div className="detail-title-row">
            <button
                className={`detail-checkbox ${task.completed ? "checked" : ""}`}
                onClick={() => toggleComplete(task.id)}
                aria-label={task.completed ? t("task.uncomplete") : t("task.complete")}
              >
                <CheckIcon />
              </button>
            <textarea
              ref={titleRef}
              className={`detail-title ${
                task.completed ? "completed" : ""
              }`}
              rows={1}
              value={task.title}
              onChange={(e) => updateTask(task.id, { title: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
            />
            <div style={{ marginLeft: 4 }}>
              <StarRating
                value={taskPriority(task)}
                onChange={(stars) => setTaskPriority(task.id, stars)}
                size={15}
                ariaLabel={t("priority.label")}
              />
            </div>
          </div>

          <div className="steps-list">
            <DndContext
              sensors={stepSensors}
              collisionDetection={closestCenter}
              onDragEnd={(event: DragEndEvent) => {
                const { active, over } = event;
                if (!over || active.id === over.id) return;
                const oldIndex = steps.findIndex((s) => s.id === active.id);
                const newIndex = steps.findIndex((s) => s.id === over.id);
                if (oldIndex < 0 || newIndex < 0) return;
                const nextIds = arrayMove(
                  steps.map((s) => s.id),
                  oldIndex,
                  newIndex,
                );
                reorderSteps(task.id, nextIds);
              }}
            >
              <SortableContext
                items={steps.map((s) => s.id)}
                strategy={verticalListSortingStrategy}
              >
                {steps.map((step) => (
                  <SortableStepRow
                    key={step.id}
                    step={step}
                    canReorder={steps.length > 1}
                    menuOpen={stepMenu?.stepId === step.id}
                    onToggle={() => toggleStep(task.id, step.id)}
                    onRename={(title) => updateStep(task.id, step.id, { title })}
                    onOpenMenu={(rect) =>
                      setStepMenu(
                        stepMenu?.stepId === step.id
                          ? null
                          : {
                              stepId: step.id,
                              x: Math.max(8, Math.min(rect.right - 204, window.innerWidth - 212)),
                              y: Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - 240)),
                            },
                      )
                    }
                  />
                ))}
              </SortableContext>
            </DndContext>
            {(() => {
              const addStepLabel = steps.length === 0 ? t("task.addStep") : t("task.nextStep");
              return (
                <div
                  className={`add-step-row ${stepEditing ? "editing" : ""}`}
                  onClick={() => stepInputRef.current?.focus()}
                >
                  {stepEditing ? (
                    <span className="step-check step-check-placeholder" aria-hidden />
                  ) : (
                    <PlusIcon size={16} strokeWidth={1.6} />
                  )}
                  <input
                    ref={stepInputRef}
                    value={stepTitle}
                    placeholder={stepInputFocused ? "" : addStepLabel}
                    title={addStepLabel}
                    aria-label={addStepLabel}
                    onFocus={() => setStepInputFocused(true)}
                    onBlur={() => setStepInputFocused(false)}
                    onChange={(e) => setStepTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addStep(task.id, stepTitle);
                        setStepTitle("");
                      } else if (e.key === "Escape") {
                        e.stopPropagation();
                        setStepTitle("");
                        e.currentTarget.blur();
                      }
                    }}
                  />
                </div>
              );
            })()}
          </div>
        </div>

        <div className="detail-block">
          <div className="detail-row-wrap">
            <button
              type="button"
              className="detail-row"
              onClick={() => {
                setMenu(null);
                setPicker(picker === "schedule" ? null : "schedule");
              }}
            >
              <span
                className={`row-icon ${
                  scheduleOverdue ? "danger" : scheduleLabel || hasReminder ? "accent" : ""
                }`}
              >
                <CalendarIcon />
              </span>
              <span className={`row-value ${scheduleLabel || hasReminder ? "stacked" : "muted"}`}>
                {scheduleLabel || hasReminder ? (
                  <>
                    <span className={`row-main ${scheduleOverdue ? "danger" : "accent"}`}>
                      {scheduleLabel
                        ? t("date.dueSuffix", { date: scheduleLabel })
                        : t("schedule.reminder")}
                    </span>
                    <span className="row-sub">
                      {describeTaskReminders(schedule.reminders, locale)}
                    </span>
                  </>
                ) : (
                  t("schedule.add")
                )}
              </span>
              {scheduleLabel || hasReminder ? (
                <span
                  className="clear-btn"
                  role="button"
                  aria-label={t("common.clear")}
                  onClick={(e) => {
                    e.stopPropagation();
                    updateTask(task.id, clearTaskSchedule());
                    setPicker(null);
                  }}
                >
                  <CloseIcon />
                </span>
              ) : null}
            </button>
            {picker === "schedule" ? (
              <SchedulePicker
                value={schedule}
                onCancel={() => setPicker(null)}
                onSave={(next) => {
                  updateTask(task.id, next);
                  setPicker(null);
                }}
              />
            ) : null}
          </div>

          {(() => {
            const activeTb = sanitizeTaskTimeblock(task.timeblock);
            const defaultTb = (() => {
              if (activeTb) return activeTb;
              const now = new Date();
              const nextHour = Math.min(22, now.getHours() + 1);
              return buildTaskTimeblock(
                task.dueDate && task.dueDate >= today ? task.dueDate : today,
                nextHour * 60,
                60,
              );
            })();
            return (
              <div className="detail-row-wrap">
                <button
                  type="button"
                  className="detail-row"
                  onClick={() => {
                    setMenu(null);
                    setPicker(picker === "timeblock" ? null : "timeblock");
                  }}
                >
                  <span className={`row-icon ${activeTb ? "accent" : ""}`}>
                    <ClockIcon />
                  </span>
                  <span
                    className={`row-value ${activeTb ? "stacked" : "muted"}`}
                  >
                    {activeTb ? (
                      <>
                        <span className="row-main accent">
                          {dayLabel(activeTb.date, locale)} ·{" "}
                          {activeTb.startTime}–{activeTb.endTime}
                        </span>
                        <span className="row-sub">
                          {t("calendar.timeblockLabel")}
                        </span>
                      </>
                    ) : (
                      t("calendar.timeblockAdd")
                    )}
                  </span>
                  {activeTb ? (
                    <span
                      className="clear-btn"
                      role="button"
                      aria-label={t("calendar.timeblockClear")}
                      onClick={(e) => {
                        e.stopPropagation();
                        setTaskTimeblock(task.id, null);
                        if (picker === "timeblock") setPicker(null);
                      }}
                    >
                      <CloseIcon />
                    </span>
                  ) : null}
                </button>
                {picker === "timeblock" ? (
                  <TimeblockPicker
                    initialDate={defaultTb.date}
                    initialStartTime={defaultTb.startTime}
                    initialEndTime={defaultTb.endTime}
                    onCancel={() => setPicker(null)}
                    onSave={(date, startTime, endTime) => {
                      setTaskTimeblock(task.id, {
                        date,
                        startTime,
                        endTime,
                      });
                      setPicker(null);
                    }}
                  />
                ) : null}
              </div>
            );
          })()}

          <div className="detail-row-wrap">
            <button
              className="detail-row"
              onClick={() => {
                setMenu(menu === "repeat" ? null : "repeat");
              }}
            >
              <span className={`row-icon ${task.recurrence ? "accent" : ""}`}>
                <RepeatIcon />
              </span>
              <span className={`row-value ${task.recurrence ? "accent" : "muted"}`}>
                {task.recurrence
                  ? `${describeRecurrence(task.recurrence, locale)}${
                      task.recurrence.basis === "completion"
                        ? ` · ${t("repeat.basisCompletion")}`
                        : ""
                    }`
                  : t("repeat.label")}
              </span>
              {task.recurrence ? (
                <span
                  className="clear-btn"
                  role="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRecurrence(undefined);
                  }}
                >
                  <CloseIcon />
                </span>
              ) : null}
            </button>
            {menu === "repeat" ? (
              <div
                className="detail-menu"
                ref={menuRef}
                role="menu"
                aria-label={t("repeat.label")}
              >
                <button
                  role="menuitem"
                  onClick={() => applyRepeat({ freq: "daily", interval: 1 })}
                >
                  <span className="menu-icon"><CalendarDaysIcon /></span>
                  <span>{t("repeat.daily")}</span>
                </button>
                <button
                  role="menuitem"
                  onClick={() =>
                    applyRepeat({
                      freq: "weekly",
                      interval: 1,
                      byWeekday: [1, 2, 3, 4, 5],
                    })
                  }
                >
                  <span className="menu-icon"><CalendarCheckIcon /></span>
                  <span>{t("repeat.workdays")}</span>
                </button>
                <button
                  role="menuitem"
                  onClick={() => applyRepeat({ freq: "cn_workday", interval: 1 })}
                >
                  <span className="menu-icon"><CalendarCheckIcon /></span>
                  <span>{t("repeat.cnWorkdays")}</span>
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    const day = task.dueDate
                      ? new Date(`${task.dueDate}T00:00:00`).getDay()
                      : new Date().getDay();
                    applyRepeat({
                      freq: "weekly",
                      interval: 1,
                      byWeekday: [day],
                    });
                  }}
                >
                  <span className="menu-icon"><CalendarRangeIcon /></span>
                  <span>{t("repeat.weekly")}</span>
                </button>
                <button
                  role="menuitem"
                  onClick={() => applyRepeat({ freq: "monthly", interval: 1 })}
                >
                  <span className="menu-icon"><CalendarIcon /></span>
                  <span>{t("repeat.monthly")}</span>
                </button>
                <button
                  role="menuitem"
                  onClick={() => applyRepeat({ freq: "yearly", interval: 1 })}
                >
                  <span className="menu-icon"><SparklesIcon /></span>
                  <span>{t("repeat.yearly")}</span>
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    setRepeatDialogOpen(true);
                  }}
                >
                  <span className="menu-icon"><RepeatIcon /></span>
                  <span>{t("repeat.custom")}</span>
                </button>
              </div>
            ) : null}
          </div>

        </div>

        {overdueRecurring ? (
          <div className="detail-cleanup">
            <div className="detail-cleanup-title">{t("repeat.overdueTitle")}</div>
            <div className="detail-cleanup-text">{t("repeat.overduePrompt")}</div>
            <button
              type="button"
              className="detail-cleanup-action"
              onClick={jumpToCurrent}
            >
              {t("repeat.jumpToCurrent")}
            </button>
          </div>
        ) : null}

        <div className="detail-block">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="attachment-row"
              onClick={async () => {
                const ok = await ensureAttachment(att.relPath);
                if (!ok) return;
                await api.attachmentReveal(att.relPath);
              }}
            >
              <AttachIcon />
              <span className="att-name">{att.name}</span>
              <span className="att-size">{formatFileSize(att.size)}</span>
              <button
                className="icon-btn"
                style={{ width: 24, height: 24 }}
                onClick={(e) => {
                  e.stopPropagation();
                  removeAttachment(task.id, att.id);
                }}
                aria-label={t("task.removeAttachment")}
              >
                <CloseIcon />
              </button>
            </div>
          ))}
          <button
            className="detail-row"
            onClick={async () => {
              try {
                const path = await open({ multiple: false, directory: false });
                if (typeof path === "string") await addAttachment(task.id, path);
              } catch {
                /* 用户取消或环境不支持 */
              }
            }}
          >
            <span className="row-icon">
              <AttachIcon />
            </span>
            <span className="row-value muted">{t("task.addFile")}</span>
          </button>
        </div>

        <div className="detail-block detail-accent-block">
          <div className="detail-accent-title">{t("task.accentColor")}</div>
          <div
            className="menu-accent-grid"
            role="radiogroup"
            aria-label={t("task.accentColor")}
          >
            <button
              type="button"
              role="radio"
              aria-checked={!task.accentColor}
              className={`menu-accent-tile none ${
                !task.accentColor ? "active" : ""
              }`}
              onClick={() => updateTask(task.id, { accentColor: undefined })}
            >
              {t("theme.listAccentAuto")}
            </button>
            {LIST_ACCENT_COLORS.map((opt) => {
              const active =
                task.accentColor?.toLowerCase() === opt.hex.toLowerCase();
              const label = t(opt.labelKey);
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={label}
                  title={label}
                  className={`menu-accent-tile ${active ? "active" : ""}`}
                  style={{ backgroundColor: opt.hex }}
                  onClick={() =>
                    updateTask(task.id, {
                      accentColor: active ? undefined : opt.hex,
                    })
                  }
                />
              );
            })}
          </div>
        </div>

        <div
          className="detail-block detail-tags-block"
          onClick={() => tagInputRef.current?.focus()}
        >
          <div className="detail-row detail-tags-row">
            <span
              className={`row-icon ${(task.tags?.length ?? 0) > 0 ? "accent" : ""}`}
            >
              <TagIcon />
            </span>
            <div className="detail-tags-field">
              {(task.tags ?? []).map((tag) => (
                <span key={tag} className="detail-tag-chip">
                  <span className="detail-tag-chip-text">{tag}</span>
                  <button
                    type="button"
                    className="detail-tag-chip-remove"
                    onClick={(e) => {
                      e.stopPropagation();
                      updateTask(task.id, {
                        tags: (task.tags ?? []).filter((item) => item !== tag),
                      });
                    }}
                    aria-label={t("task.deleteTagAria", { tag })}
                  >
                    <CloseIcon />
                  </button>
                </span>
              ))}
              <input
                ref={tagInputRef}
                className="detail-tags-input"
                placeholder={
                  (task.tags?.length ?? 0) > 0
                    ? t("task.addTagMore")
                    : t("task.addTagEnterHint")
                }
                aria-label={t("task.tags")}
                value={tagInput}
                onCompositionStart={() => {
                  tagComposingRef.current = true;
                }}
                onCompositionEnd={(e) => {
                  tagComposingRef.current = false;
                  handleTagInputChange(e.currentTarget.value);
                }}
                onChange={(e) => handleTagInputChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    commitTags(tagInput);
                  } else if (
                    e.key === "Backspace" &&
                    tagInput === "" &&
                    (task.tags?.length ?? 0) > 0
                  ) {
                    e.preventDefault();
                    updateTask(task.id, {
                      tags: (task.tags ?? []).slice(0, -1),
                    });
                  }
                }}
                onBlur={() => {
                  if (tagInput.trim()) commitTags(tagInput);
                }}
              />
            </div>
          </div>
        </div>

        <div className="detail-block">
          <MarkdownNotes
            taskId={task.id}
            value={task.notes ?? ""}
            onChange={(notes) => updateTask(task.id, { notes })}
          />
        </div>
      </div>

      <div className="detail-footer">
        <span className="detail-footer-spacer" aria-hidden />
        <span className="detail-footer-meta">
          {task.completedAt
            ? t("date.completedAt", { date: createdAtLabel(task.completedAt, locale) })
            : t("date.createdOn", { date: createdAtLabel(task.createdAt, locale) })}
        </span>
        <button
          type="button"
          className="icon-btn detail-delete-btn"
          onClick={() =>
            confirmDelete({
              title: t("task.deleteConfirmTitle"),
              message: t("task.deleteConfirmMessage", { title: task.title }),
              confirmLabel: t("common.delete"),
              danger: true,
              onConfirm: () => deleteTask(task.id),
            })
          }
          title={t("task.delete")}
          aria-label={t("task.delete")}
        >
          <TrashIcon size={16} strokeWidth={1.5} />
        </button>
      </div>
    </section>
    {(() => {
      if (!stepMenu) return null;
      const targetIndex = steps.findIndex((s) => s.id === stepMenu.stepId);
      if (targetIndex < 0) return null;
      const targetStep = steps[targetIndex];
      const canMoveUp = targetIndex > 0;
      const canMoveDown = targetIndex < steps.length - 1;
      const moveStepBy = (delta: -1 | 1) => {
        const nextIds = arrayMove(
          steps.map((s) => s.id),
          targetIndex,
          targetIndex + delta,
        );
        reorderSteps(task.id, nextIds);
        setStepMenu(null);
      };
      return createPortal(
        <div
          ref={stepMenuRef}
          className="menu step-menu"
          role="menu"
          aria-label={t("task.stepActions")}
          style={{ position: "fixed", left: stepMenu.x, top: stepMenu.y }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <button
            role="menuitem"
            onClick={() => {
              toggleStep(task.id, targetStep.id);
              setStepMenu(null);
            }}
          >
            {targetStep.completed ? (
              <CircleIcon size={18} strokeWidth={1.4} />
            ) : (
              <CompletedIcon size={18} strokeWidth={1.4} />
            )}
            <span>{targetStep.completed ? t("task.uncomplete") : t("task.complete")}</span>
          </button>
          {steps.length > 1 ? (
            <>
              <button
                role="menuitem"
                disabled={!canMoveUp}
                onClick={() => canMoveUp && moveStepBy(-1)}
              >
                <ChevronUpIcon size={18} strokeWidth={1.4} />
                <span>{t("task.moveStepUp")}</span>
              </button>
              <button
                role="menuitem"
                disabled={!canMoveDown}
                onClick={() => canMoveDown && moveStepBy(1)}
              >
                <ChevronDownIcon size={18} strokeWidth={1.4} />
                <span>{t("task.moveStepDown")}</span>
              </button>
            </>
          ) : null}
          <button
            role="menuitem"
            onClick={() => {
              const title = targetStep.title.trim();
              if (title) {
                addTask({ listId: task.listId, title });
                deleteStep(task.id, targetStep.id);
              }
              setStepMenu(null);
            }}
          >
            <PlusIcon size={18} strokeWidth={1.4} />
            <span>{t("task.promoteStep")}</span>
          </button>
          <div className="sep" />
          <button
            role="menuitem"
            className="danger"
            onClick={() => {
              deleteStep(task.id, targetStep.id);
              setStepMenu(null);
            }}
          >
            <TrashIcon size={18} strokeWidth={1.4} />
            <span>{t("task.deleteStep")}</span>
          </button>
        </div>,
        document.body,
      );
    })()}
    {repeatDialogOpen ? (
      <RepeatDialog
        rule={task.recurrence}
        dueDate={task.dueDate}
        onCancel={() => setRepeatDialogOpen(false)}
        onSave={(rule) => {
          applyRepeat(rule);
          setRepeatDialogOpen(false);
        }}
      />
    ) : null}
    </>
  );
}

function SortableStepRow({
  step,
  canReorder,
  menuOpen,
  onToggle,
  onRename,
  onOpenMenu,
}: {
  step: Step;
  canReorder: boolean;
  menuOpen: boolean;
  onToggle: () => void;
  onRename: (title: string) => void;
  onOpenMenu: (rect: DOMRect) => void;
}) {
  const { t } = useI18n();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: step.id, disabled: !canReorder });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`step-row ${isDragging ? "dragging" : ""}`}
    >
      <button
        className={`step-check ${step.completed ? "checked" : ""}`}
        onClick={onToggle}
        aria-label={step.completed ? t("task.uncompleteStep") : t("task.completeStep")}
      >
        <CheckSmallIcon />
      </button>
      <div className="step-body">
        <input
          className={`step-input ${step.completed ? "done" : ""}`}
          value={step.title}
          onChange={(e) => onRename(e.target.value)}
        />
        {canReorder ? (
          <button
            type="button"
            className="step-drag-handle"
            aria-label={t("task.reorderStepAria")}
            title={t("task.dragReorder")}
            {...attributes}
            {...listeners}
          >
            <GripVerticalIcon size={14} strokeWidth={1.6} />
          </button>
        ) : null}
        <button
          type="button"
          className="step-more"
          aria-label={t("task.stepActions")}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={(e) => onOpenMenu(e.currentTarget.getBoundingClientRect())}
        >
          <MoreVerticalIcon size={15} strokeWidth={1.6} />
        </button>
      </div>
    </div>
  );
}
