import { useEffect, useRef, useState } from "react";
import {
  ALL_DAY_REMINDER_PRESETS,
  TIMED_REMINDER_PRESETS,
  addDaysISO,
  dateToISO,
  describeTaskReminder,
  describeTaskReminders,
  isTaskAllDay,
  isoToDate,
  normalizeTaskSchedule,
  reminderKey,
  todayISO,
  toggleScheduleAllDay,
  toggleTaskReminder,
  tomorrowISO,
  type TaskReminder,
  type TaskScheduleFields,
} from "@dolatodo/core";
import { useI18n } from "../../hooks/useI18n";
import { DateTimePicker, FluentTimeInput, MonthCalendar } from "./DateTimePicker";
import { BellIcon, CheckIcon, ChevronDownIcon, ClockIcon, CloseSmallIcon } from "./icons";

function nextMondayISO(today: string): string {
  return addDaysISO(today, (8 - isoToDate(today).getDay()) % 7 || 7);
}

/** 待办的日期、具体时间和提醒，在一个面板里设置 */
export function SchedulePicker({
  value,
  onCancel,
  onSave,
}: {
  value: TaskScheduleFields;
  onCancel: () => void;
  onSave: (next: TaskScheduleFields) => void;
}) {
  const { locale, t } = useI18n();
  const today = todayISO();
  const [draft, setDraft] = useState<TaskScheduleFields>(() =>
    normalizeTaskSchedule({
      ...value,
      dueDate:
        value.dueDate ??
        (value.reminderAt ? dateToISO(new Date(value.reminderAt)) : today),
    }),
  );
  // 自定义提醒取消勾选后仍留在列表里，方便重新勾上
  const [custom, setCustom] = useState<TaskReminder[]>(draft.reminders ?? []);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pickingCustom, setPickingCustom] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // 自定义提醒的面板自己处理关闭
    if (pickingCustom) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      if (menuOpen) setMenuOpen(false);
      else onCancel();
    };
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target)) onCancel();
      else if (!menuRef.current?.contains(target)) setMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [menuOpen, onCancel, pickingCustom]);

  const patch = (next: Partial<TaskScheduleFields>) =>
    setDraft((prev) => normalizeTaskSchedule({ ...prev, ...next }));

  if (pickingCustom) {
    return (
      <DateTimePicker
        initialDate={draft.dueDate}
        initialTime={draft.dueTime ?? "09:00"}
        onCancel={() => setPickingCustom(false)}
        onSave={(date, time) => {
          const item: TaskReminder = {
            kind: "absolute",
            at: new Date(`${date}T${time}:00`).getTime(),
          };
          setCustom((prev) => [...prev, item]);
          if (!draft.reminders?.some((r) => reminderKey(r) === reminderKey(item))) {
            patch({ reminders: toggleTaskReminder(draft.reminders, item) });
          }
          setPickingCustom(false);
        }}
      />
    );
  }

  const allDay = isTaskAllDay(draft);
  const presets = allDay ? ALL_DAY_REMINDER_PRESETS : TIMED_REMINDER_PRESETS;
  const active = new Set((draft.reminders ?? []).map(reminderKey));
  const options = new Map<string, TaskReminder>();
  for (const item of [...presets, ...(draft.reminders ?? []), ...custom]) {
    if (allDay && item.kind === "offset") continue;
    options.set(reminderKey(item), item);
  }

  return (
    <div
      ref={rootRef}
      className="date-picker schedule-picker"
      role="dialog"
      aria-label={t("schedule.title")}
    >
      <div className="quick-add-popover-presets">
        {(
          [
            ["date.today", today],
            ["date.tomorrow", tomorrowISO(today)],
            ["date.nextWeek", nextMondayISO(today)],
          ] as const
        ).map(([key, iso]) => (
          <button
            key={key}
            type="button"
            className={`quick-add-preset-btn ${draft.dueDate === iso ? "active" : ""}`}
            onClick={() => patch({ dueDate: iso })}
          >
            {t(key)}
          </button>
        ))}
      </div>
      <MonthCalendar
        selected={isoToDate(draft.dueDate ?? today)}
        onSelect={(date) => patch({ dueDate: dateToISO(date) })}
      />
      <div className="timeblock-picker-section">
        <div className="timeblock-picker-fields">
          <div className="timeblock-field">
            <span className="timeblock-field-label">{t("schedule.time")}</span>
            {allDay ? (
              <button
                type="button"
                className="timeblock-select-btn"
                onClick={() => setDraft((prev) => toggleScheduleAllDay(prev, false, today))}
              >
                <span className="timeblock-select-icon" aria-hidden>
                  <ClockIcon size={14} strokeWidth={1.6} />
                </span>
                <span className="timeblock-select-val">{t("schedule.addTime")}</span>
              </button>
            ) : (
              <div className="schedule-picker-time">
                <FluentTimeInput
                  value={draft.dueTime ?? "09:00"}
                  onChange={(dueTime) => patch({ dueTime })}
                />
                <button
                  type="button"
                  className="schedule-picker-clear"
                  aria-label={t("schedule.clearDueTime")}
                  title={t("schedule.clearDueTime")}
                  onClick={() => setDraft((prev) => toggleScheduleAllDay(prev, true, today))}
                >
                  <CloseSmallIcon size={13} />
                </button>
              </div>
            )}
          </div>
          <div className="timeblock-field">
            <span className="timeblock-field-label">{t("schedule.reminder")}</span>
            <div ref={menuRef} className="timeblock-select-wrap">
              <button
                type="button"
                className={`timeblock-select-btn ${menuOpen ? "open" : ""}`}
                aria-label={t("schedule.reminder")}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((open) => !open)}
              >
                <span className="timeblock-select-icon" aria-hidden>
                  <BellIcon size={14} strokeWidth={1.6} />
                </span>
                <span className="timeblock-select-val">
                  {describeTaskReminders(draft.reminders, locale)}
                </span>
                <span className="timeblock-select-chevron" aria-hidden>
                  <ChevronDownIcon size={13} strokeWidth={1.6} />
                </span>
              </button>
              {menuOpen ? (
                <div
                  className="timeblock-select-menu schedule-reminder-menu"
                  role="menu"
                  aria-label={t("schedule.reminder")}
                >
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={active.size === 0}
                    className={active.size === 0 ? "active" : undefined}
                    onClick={() => {
                      patch({ reminders: [] });
                      setMenuOpen(false);
                    }}
                  >
                    <span>{describeTaskReminders(undefined, locale)}</span>
                    {active.size === 0 ? <CheckIcon size={14} /> : null}
                  </button>
                  {[...options].map(([key, item]) => (
                    <button
                      key={key}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={active.has(key)}
                      className={active.has(key) ? "active" : undefined}
                      onClick={() =>
                        patch({ reminders: toggleTaskReminder(draft.reminders, item) })
                      }
                    >
                      <span>{describeTaskReminder(item, locale)}</span>
                      {active.has(key) ? <CheckIcon size={14} /> : null}
                    </button>
                  ))}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setPickingCustom(true);
                    }}
                  >
                    <span>{t("schedule.reminderCustom")}</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      <div className="date-picker-actions">
        <button type="button" className="date-picker-btn" onClick={onCancel}>
          {t("common.cancel")}
        </button>
        <button
          type="button"
          className="date-picker-btn primary"
          onClick={() => onSave(draft)}
        >
          {t("common.save")}
        </button>
      </div>
    </div>
  );
}
