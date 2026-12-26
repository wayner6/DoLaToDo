import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../../hooks/useI18n";
import { useStore } from "../../store/useStore";
import {
  activeLists,
  displayListName,
  formatTaskScheduleLabel,
  newTaskSchedule,
  todayISO,
  type TaskPriority,
  type TaskScheduleFields,
} from "@dolatodo/core";
import { GlassSelect } from "../ui/GlassSelect";
import { SchedulePicker } from "../ui/SchedulePicker";
import { StarRating } from "../ui/StarRating";
import {
  BellIcon,
  CalendarIcon,
  CloseSmallIcon,
  PlusIcon,
} from "../ui/icons";

export function QuickAdd({
  listId,
  myDay,
  important,
  dueToday,
  defaultDueDate,
  placeholder,
}: {
  listId?: string;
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
  const initialDueDate = defaultDueDate ?? (dueToday ? todayISO() : undefined);
  const [schedule, setSchedule] = useState<TaskScheduleFields>({});
  const [pickedPriority, setPickedPriority] = useState<TaskPriority>(
    important ? 3 : 0,
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [popoverPos, setPopoverPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    openUp: boolean;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  const scheduleBtnRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const lists = useMemo(() => activeLists(db), [db]);

  useEffect(() => {
    setPickedListId(undefined);
    setSchedule(newTaskSchedule(initialDueDate));
    setPickedPriority(important ? 3 : 0);
    setPickerOpen(false);
  }, [listId, initialDueDate, important]);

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
    if (!pickerOpen) {
      setPopoverPos(null);
      return;
    }
    const anchor = scheduleBtnRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const estHeight = 490;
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
  }, [pickerOpen]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current?.contains(target) ||
        scheduleBtnRef.current?.contains(target)
      ) {
        return;
      }
      setPickerOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setPickerOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [pickerOpen]);

  const effectiveListId = pickedListId ?? listId;

  const resetDraft = () => {
    setValue("");
    setSchedule(newTaskSchedule(initialDueDate));
    setPickedPriority(important ? 3 : 0);
    setPickerOpen(false);
  };

  const submit = () => {
    if (!effectiveListId || !value.trim()) return;
    const id = addTask({
      listId: effectiveListId,
      title: value,
      myDay,
      importance: pickedPriority > 0 ? "high" : "normal",
      priority: pickedPriority,
      ...schedule,
    });
    if (id) {
      resetDraft();
      ref.current?.focus();
    }
  };

  const closePicker = () => {
    setPickerOpen(false);
    requestAnimationFrame(() => ref.current?.focus());
  };

  const cancel = () => {
    resetDraft();
    setPickedListId(undefined);
    setEditing(false);
  };

  const labelText = effectiveListId
    ? (placeholder ?? t("task.addPlaceholder"))
    : t("quickAdd.noList");

  const scheduleLabel = formatTaskScheduleLabel(schedule, locale);

  return (
    <div
      ref={containerRef}
      className={`quick-add ${editing ? "editing" : ""}`}
      onBlur={(e) => {
        if (pickerOpen) return;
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
        if (!value.trim() && !schedule.dueDate) {
          setEditing(false);
        }
      }}
    >
      {editing ? (
        <div className="quick-add-expanded">
          <div className="quick-add-editing">
            <span className="checkbox add-task-checkbox" aria-hidden />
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

            {/* 日期、时间和提醒 */}
            <button
              ref={scheduleBtnRef}
              type="button"
              className={`quick-add-chip ${scheduleLabel || pickerOpen ? "active" : ""}`}
              onClick={() => setPickerOpen((open) => !open)}
            >
              <CalendarIcon size={14} strokeWidth={1.7} />
              <span>{scheduleLabel || t("schedule.time")}</span>
              {schedule.reminderAt ? <BellIcon size={13} strokeWidth={1.7} /> : null}
              {scheduleLabel ? (
                <span
                  role="button"
                  tabIndex={0}
                  className="quick-add-clear"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSchedule({});
                    setPickerOpen(false);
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
        </>
      )}

      {pickerOpen && popoverPos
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
              <SchedulePicker
                value={schedule}
                onCancel={closePicker}
                onSave={(next) => {
                  setSchedule(next);
                  closePicker();
                }}
              />
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
