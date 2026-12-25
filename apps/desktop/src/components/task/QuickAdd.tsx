import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../../hooks/useI18n";
import { useStore } from "../../store/useStore";
import {
  activeLists,
  displayListName,
  dueDateLabel,
  todayISO,
  type TaskKind,
  type TaskPriority,
} from "@dolatodo/core";
import { DateTimePicker } from "../ui/DateTimePicker";
import { GlassSelect } from "../ui/GlassSelect";
import { StarRating } from "../ui/StarRating";
import {
  BellIcon,
  CalendarIcon,
  CloseSmallIcon,
  PlusIcon,
} from "../ui/icons";

type QuickPickerKind = "due" | "reminder" | null;

export function QuickAdd({
  listId,
  kind = "todo",
  allowKindSwitch = false,
  onKindChange,
  myDay,
  important,
  dueToday,
  defaultDueDate,
  placeholder,
}: {
  listId?: string;
  kind?: TaskKind;
  allowKindSwitch?: boolean;
  onKindChange?: (next: TaskKind) => void;
  myDay?: boolean | string;
  important?: boolean;
  dueToday?: boolean;
  defaultDueDate?: string;
  placeholder?: string;
}) {
  const { locale, t } = useI18n();
  const db = useStore((s) => s.db);
  const addTask = useStore((s) => s.addTask);
  const nonce = useStore((s) => s.quickAddNonce);

  const [value, setValue] = useState("");
  const [editing, setEditing] = useState(false);
  const [pickedListId, setPickedListId] = useState<string | undefined>(undefined);
  const [pickedDueDate, setPickedDueDate] = useState<string>("");
  const [pickedDueTime, setPickedDueTime] = useState<string>("");
  const [pickedReminderDate, setPickedReminderDate] = useState<string>("");
  const [pickedReminderTime, setPickedReminderTime] = useState<string>("09:00");
  const [pickedPriority, setPickedPriority] = useState<TaskPriority>(
    important ? 3 : 0,
  );
  const [openPicker, setOpenPicker] = useState<QuickPickerKind>(null);
  const [popoverPos, setPopoverPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    openUp: boolean;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  const dueBtnRef = useRef<HTMLButtonElement>(null);
  const reminderBtnRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const lists = useMemo(() => activeLists(db), [db]);

  useEffect(() => {
    setPickedListId(undefined);
    setPickedDueDate(defaultDueDate ?? (dueToday ? todayISO() : ""));
    setPickedDueTime("");
    setPickedReminderDate("");
    setPickedReminderTime("09:00");
    setPickedPriority(important ? 3 : 0);
    setOpenPicker(null);
  }, [listId, defaultDueDate, dueToday, important]);

  useEffect(() => {
    if (nonce > 0) setEditing(true);
  }, [nonce]);

  useEffect(() => {
    if (!editing) return;
    ref.current?.focus();
    if (nonce > 0) ref.current?.select();
  }, [editing, nonce]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value, editing]);

  useLayoutEffect(() => {
    if (!openPicker) {
      setPopoverPos(null);
      return;
    }
    const anchor =
      openPicker === "due" ? dueBtnRef.current : reminderBtnRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const estHeight = 400;
    const estWidth = 286;
    const spaceAbove = rect.top - 12;
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const openUp = spaceAbove >= estHeight || spaceAbove >= spaceBelow;
    const left = Math.min(
      Math.max(12, rect.left),
      window.innerWidth - estWidth - 12,
    );
    setPopoverPos({
      top: openUp ? undefined : rect.bottom + 8,
      bottom: openUp ? window.innerHeight - rect.top + 8 : undefined,
      left,
      openUp,
    });
  }, [openPicker]);

  useEffect(() => {
    if (!openPicker) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current?.contains(target) ||
        dueBtnRef.current?.contains(target) ||
        reminderBtnRef.current?.contains(target)
      ) {
        return;
      }
      setOpenPicker(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpenPicker(null);
      }
    };
    window.addEventListener("mousedown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [openPicker]);

  const isEvent = kind === "event";
  const effectiveListId = pickedListId ?? listId;

  const resetDraft = () => {
    setValue("");
    setPickedDueDate(defaultDueDate ?? (dueToday ? todayISO() : ""));
    setPickedDueTime("");
    setPickedReminderDate("");
    setPickedReminderTime("09:00");
    setPickedPriority(important ? 3 : 0);
    setOpenPicker(null);
  };

  const submit = () => {
    if (!effectiveListId || !value.trim()) return;
    const date = pickedDueDate || undefined;
    const time = pickedDueTime || undefined;
    const reminderAt = pickedReminderDate
      ? Date.parse(`${pickedReminderDate}T${pickedReminderTime || "09:00"}`) ||
        undefined
      : undefined;
    const id = addTask({
      listId: effectiveListId,
      title: value,
      kind,
      myDay: isEvent ? false : myDay,
      importance: pickedPriority > 0 ? "high" : "normal",
      priority: pickedPriority,
      startDate: isEvent ? (date ?? todayISO()) : undefined,
      startTime: isEvent ? time : undefined,
      dueDate: isEvent ? undefined : date,
      dueTime: isEvent ? undefined : time,
      reminderAt,
    });
    if (id) {
      resetDraft();
      ref.current?.focus();
    }
  };

  const cancel = () => {
    resetDraft();
    setPickedListId(undefined);
    setEditing(false);
  };

  const labelText = effectiveListId
    ? (placeholder ??
      (isEvent ? t("task.addEventPlaceholder") : t("task.addPlaceholder")))
    : t("quickAdd.noList");

  const dueDisplay = pickedDueDate
    ? pickedDueTime
      ? `${dueDateLabel(pickedDueDate, locale)} ${pickedDueTime}`
      : dueDateLabel(pickedDueDate, locale)
    : t("date.dueDate");
  const reminderDisplay = pickedReminderDate
    ? `${dueDateLabel(pickedReminderDate, locale)} ${pickedReminderTime}`
    : t("date.remindMe");

  const kindSwitcher =
    allowKindSwitch && onKindChange ? (
      <div
        className="myday-day-switch"
        role="tablist"
        aria-label={t("task.kind.todo")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          role="tab"
          aria-selected={!isEvent}
          className={`myday-day-tab ${!isEvent ? "active" : ""}`}
          onClick={() => onKindChange("todo")}
        >
          {t("task.kind.todo")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={isEvent}
          className={`myday-day-tab ${isEvent ? "active" : ""}`}
          onClick={() => onKindChange("event")}
        >
          {t("task.kind.event")}
        </button>
      </div>
    ) : null;

  return (
    <div
      ref={containerRef}
      className={`quick-add ${editing ? "editing" : ""}`}
      onBlur={(e) => {
        if (openPicker) return;
        const next = e.relatedTarget as Node | null;
        if (
          next &&
          (containerRef.current?.contains(next) ||
            popoverRef.current?.contains(next) ||
            (next instanceof HTMLElement &&
              next.closest(".glass-select-menu")))
        ) {
          return;
        }
        if (!value.trim() && !pickedDueDate && !pickedReminderDate) {
          setEditing(false);
        }
      }}
    >
      {editing ? (
        <div className="quick-add-expanded">
          <div className="quick-add-editing">
            {isEvent ? (
              <span className="task-event-icon quick-add-event-icon" aria-hidden>
                <CalendarIcon strokeWidth={1.6} />
              </span>
            ) : (
              <span className="checkbox add-task-checkbox" aria-hidden />
            )}
            <textarea
              ref={ref}
              rows={1}
              value={value}
              placeholder={labelText}
              disabled={!effectiveListId}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  submit();
                } else if (e.key === "Escape") {
                  e.stopPropagation();
                  cancel();
                }
              }}
            />
            {kindSwitcher}
          </div>

          <div className="quick-add-toolbar">
            {/* 分类 / 所属列表（毛玻璃弹出选择） */}
            <div className="quick-add-list-select">
              <GlassSelect
                value={effectiveListId ?? ""}
                ariaLabel={t("list.fallback")}
                options={lists.map((l) => ({
                  value: l.id,
                  label: displayListName(l, locale),
                }))}
                onChange={(v) => setPickedListId(v)}
              />
            </div>

            {/* 截止日期（点击展开日历面板） */}
            <button
              ref={dueBtnRef}
              type="button"
              className={`quick-add-chip ${pickedDueDate || openPicker === "due" ? "active" : ""}`}
              onClick={() =>
                setOpenPicker((prev) => (prev === "due" ? null : "due"))
              }
            >
              <CalendarIcon size={14} strokeWidth={1.7} />
              <span>{dueDisplay}</span>
              {pickedDueDate ? (
                <span
                  role="button"
                  tabIndex={0}
                  className="quick-add-clear"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPickedDueDate("");
                    setPickedDueTime("");
                    if (openPicker === "due") setOpenPicker(null);
                  }}
                  aria-label={t("common.clear")}
                >
                  <CloseSmallIcon size={12} />
                </span>
              ) : null}
            </button>

            {/* 提醒时间（点击展开日期+时间面板） */}
            <button
              ref={reminderBtnRef}
              type="button"
              className={`quick-add-chip ${pickedReminderDate || openPicker === "reminder" ? "active" : ""}`}
              onClick={() =>
                setOpenPicker((prev) =>
                  prev === "reminder" ? null : "reminder",
                )
              }
            >
              <BellIcon size={14} strokeWidth={1.7} />
              <span>{reminderDisplay}</span>
              {pickedReminderDate ? (
                <span
                  role="button"
                  tabIndex={0}
                  className="quick-add-clear"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPickedReminderDate("");
                    if (openPicker === "reminder") setOpenPicker(null);
                  }}
                  aria-label={t("common.clear")}
                >
                  <CloseSmallIcon size={12} />
                </span>
              ) : null}
            </button>

            {/* 5 颗星优先级 */}
            <div
              className={`quick-add-chip ${pickedPriority > 0 ? "active" : ""}`}
              title={t("priority.label")}
            >
              <StarRating
                value={pickedPriority}
                onChange={setPickedPriority}
                size={13}
                compact
                ariaLabel={t("priority.label")}
              />
            </div>

            <span className="spacer" />

            <button
              type="button"
              className="quick-add-submit"
              disabled={!effectiveListId || !value.trim()}
              onClick={submit}
            >
              {t("common.add")}
            </button>
          </div>
        </div>
      ) : (
        <>
          <button
            type="button"
            className="quick-add-trigger"
            disabled={!effectiveListId}
            onClick={() => setEditing(true)}
          >
            <span className="plus">
              <PlusIcon />
            </span>
            <span className="quick-add-label">{labelText}</span>
          </button>
          {kindSwitcher}
        </>
      )}

      {openPicker && popoverPos
        ? createPortal(
            <div
              ref={popoverRef}
              className={`quick-add-popover ${popoverPos.openUp ? "open-up" : ""}`}
              style={{
                top: popoverPos.top,
                bottom: popoverPos.bottom,
                left: popoverPos.left,
              }}
            >
              <DateTimePicker
                initialDate={
                  openPicker === "due"
                    ? pickedDueDate || undefined
                    : pickedReminderDate || undefined
                }
                initialTime={
                  openPicker === "due"
                    ? pickedDueTime || "18:00"
                    : pickedReminderTime
                }
                withTime
                onCancel={() => {
                  setOpenPicker(null);
                  requestAnimationFrame(() => ref.current?.focus());
                }}
                onSave={(date, time) => {
                  if (openPicker === "due") {
                    setPickedDueDate(date);
                    setPickedDueTime(time || "");
                  } else {
                    setPickedReminderDate(date);
                    setPickedReminderTime(time || "09:00");
                  }
                  setOpenPicker(null);
                  requestAnimationFrame(() => ref.current?.focus());
                }}
              />
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
