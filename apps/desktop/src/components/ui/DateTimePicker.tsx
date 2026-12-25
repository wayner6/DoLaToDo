import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { DayPicker, type DropdownProps } from "react-day-picker";
import { enUS } from "react-day-picker/locale/en-US";
import { zhCN } from "react-day-picker/locale/zh-CN";
import "react-day-picker/style.css";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  ClockIcon,
  HourglassIcon,
} from "./icons";
import {
  dateToISO,
  formatYearMonth,
  hhmmToMinutes,
  minutesToHHmm,
  resolveWeekStartsOn,
} from "@dolatodo/core";
import { useI18n } from "../../hooks/useI18n";
import { useStore } from "../../store/useStore";

function parseISO(iso?: string): Date | undefined {
  if (!iso) return undefined;
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return undefined;
  return new Date(year, month - 1, day);
}

/** 替换组件自带的原生 select：换成可定制的下拉菜单 */
export function CalendarDropdown({
  options = [],
  value,
  onChange,
  disabled,
  "aria-label": ariaLabel,
}: DropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const current = options.find(
    (option) => String(option.value) === String(value),
  );

  useEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    const active = menu?.querySelector<HTMLElement>("button.active");
    if (menu && active) {
      menu.scrollTop = Math.max(
        0,
        active.offsetTop - menu.clientHeight / 2 + active.clientHeight / 2,
      );
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <span ref={rootRef} className="date-picker-dropdown">
      <button
        type="button"
        className="date-picker-dropdown-btn"
        aria-label={ariaLabel}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
      >
        {current?.label ?? ""}
        <ChevronDownIcon size={12} strokeWidth={1.5} />
      </button>
      {open ? (
        <div
          ref={menuRef}
          className="date-picker-dropdown-menu"
          role="listbox"
          aria-label={ariaLabel}
        >
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={String(option.value) === String(value)}
              className={
                String(option.value) === String(value) ? "active" : undefined
              }
              disabled={option.disabled}
              onClick={() => {
                onChange?.({
                  target: { value: String(option.value) },
                } as unknown as ChangeEvent<HTMLSelectElement>);
                setOpen(false);
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      ) : null}
    </span>
  );
}

/** 与 DateTimePicker 风格一致的 24 小时制 HH:mm 数字输入（避免 WebView2 原生 time 控件割裂感） */
export function FluentTimeInput({
  value,
  onChange,
  compact = false,
}: {
  value: string;
  onChange: (next: string) => void;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const [hStr = "09", mStr = "00"] = value.split(":");
  const [hoursDraft, setHoursDraft] = useState(hStr.padStart(2, "0"));
  const [minutesDraft, setMinutesDraft] = useState(mStr.padStart(2, "0"));

  useEffect(() => {
    const [h = "09", m = "00"] = value.split(":");
    setHoursDraft(h.padStart(2, "0"));
    setMinutesDraft(m.padStart(2, "0"));
  }, [value]);

  const clamp = (n: number, min: number, max: number) =>
    Math.min(max, Math.max(min, n));

  const commit = (rawH: string, rawM: string) => {
    const h = clamp(Number(rawH) || 0, 0, 23);
    const m = clamp(Number(rawM) || 0, 0, 59);
    const fh = String(h).padStart(2, "0");
    const fm = String(m).padStart(2, "0");
    setHoursDraft(fh);
    setMinutesDraft(fm);
    onChange(`${fh}:${fm}`);
  };

  return (
    <div className={`fluent-time-input ${compact ? "compact" : ""}`}>
      <input
        type="text"
        inputMode="numeric"
        maxLength={2}
        value={hoursDraft}
        aria-label={t("date.hourAria")}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const raw = e.target.value.replace(/\D/g, "").slice(0, 2);
          setHoursDraft(raw);
          if (raw.length === 2) {
            const h = clamp(Number(raw), 0, 23);
            const m = clamp(Number(minutesDraft) || 0, 0, 59);
            onChange(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
          }
        }}
        onBlur={() => commit(hoursDraft, minutesDraft)}
      />
      <span>:</span>
      <input
        type="text"
        inputMode="numeric"
        maxLength={2}
        value={minutesDraft}
        aria-label={t("date.minuteAria")}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const raw = e.target.value.replace(/\D/g, "").slice(0, 2);
          setMinutesDraft(raw);
          if (raw.length === 2) {
            const h = clamp(Number(hoursDraft) || 0, 0, 23);
            const m = clamp(Number(raw), 0, 59);
            onChange(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
          }
        }}
        onBlur={() => commit(hoursDraft, minutesDraft)}
      />
    </div>
  );
}

export function DateTimePicker({
  initialDate,
  initialTime,
  withTime = true,
  onCancel,
  onSave,
}: {
  initialDate?: string;
  initialTime?: string;
  withTime?: boolean;
  onCancel: () => void;
  onSave: (date: string, time: string) => void;
}) {
  const { locale, t } = useI18n();
  const isZh = locale === "zh-CN";
  const weekStartsOnPref = useStore((s) => s.db.settings.weekStartsOn);
  const weekStartsOn = resolveWeekStartsOn(weekStartsOnPref);
  const initial = parseISO(initialDate) ?? new Date();
  const [selected, setSelected] = useState<Date>(initial);
  const [hours, setHours] = useState(() => {
    const [h] = (initialTime ?? "09:00").split(":");
    return Number(h) || 0;
  });
  const [minutes, setMinutes] = useState(() => {
    const [, m] = (initialTime ?? "09:00").split(":");
    return Number(m) || 0;
  });
  const [hoursDraft, setHoursDraft] = useState(() =>
    String(hours).padStart(2, "0"),
  );
  const [minutesDraft, setMinutesDraft] = useState(() =>
    String(minutes).padStart(2, "0"),
  );
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCancel();
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onCancel();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [onCancel]);

  const clamp = (value: number, min: number, max: number) =>
    Math.min(max, Math.max(min, value));

  return (
    <div
      ref={rootRef}
      className="date-picker"
      role="dialog"
      aria-label={withTime ? t("date.pickDateTime") : t("date.pickDate")}
    >
      <DayPicker
        mode="single"
        selected={selected}
        onSelect={(date) => {
          if (date) setSelected(date);
        }}
        defaultMonth={initial}
        startMonth={new Date(1900, 0, 1)}
        endMonth={new Date(2100, 11, 31)}
        weekStartsOn={weekStartsOn}
        showOutsideDays
        fixedWeeks
        captionLayout="dropdown"
        locale={isZh ? zhCN : enUS}
        formatters={
          isZh
            ? {
                formatCaption: (month) =>
                  formatYearMonth(month.getFullYear(), month.getMonth(), "zh-CN"),
                formatWeekdayName: (weekday) =>
                  "日一二三四五六"[weekday.getDay()],
                formatMonthDropdown: (month) => `${month.getMonth() + 1}月`,
                formatYearDropdown: (year) => `${year.getFullYear()}年`,
              }
            : {
                formatCaption: (month) =>
                  formatYearMonth(month.getFullYear(), month.getMonth(), "en"),
                formatWeekdayName: (weekday) =>
                  ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"][weekday.getDay()],
              }
        }
        components={{
          Chevron: ({ orientation }) =>
            orientation === "left" ? (
              <ChevronUpIcon size={14} strokeWidth={1.5} />
            ) : (
              <ChevronDownIcon size={14} strokeWidth={1.5} />
            ),
          Dropdown: CalendarDropdown,
        }}
      />
      {withTime ? (
        <div className="date-picker-time">
          <input
            type="text"
            inputMode="numeric"
            maxLength={2}
            value={hoursDraft}
            aria-label={t("date.hourAria")}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              const raw = e.target.value.replace(/\D/g, "").slice(0, 2);
              setHoursDraft(raw);
              setHours(raw ? clamp(Number(raw), 0, 23) : 0);
            }}
            onBlur={() => setHoursDraft(String(hours).padStart(2, "0"))}
          />
          <span>:</span>
          <input
            type="text"
            inputMode="numeric"
            maxLength={2}
            value={minutesDraft}
            aria-label={t("date.minuteAria")}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              const raw = e.target.value.replace(/\D/g, "").slice(0, 2);
              setMinutesDraft(raw);
              setMinutes(raw ? clamp(Number(raw), 0, 59) : 0);
            }}
            onBlur={() => setMinutesDraft(String(minutes).padStart(2, "0"))}
          />
        </div>
      ) : null}
      <div className="date-picker-actions">
        <button type="button" className="date-picker-btn" onClick={onCancel}>
          {t("common.cancel")}
        </button>
        <button
          type="button"
          className="date-picker-btn primary"
          onClick={() =>
            onSave(
              dateToISO(selected),
              withTime
                ? `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`
                : "",
            )
          }
        >
          {t("common.save")}
        </button>
      </div>
    </div>
  );
}

const DURATION_PRESET_MINUTES = [15, 30, 45, 60, 90, 120, 150, 180, 240];

function formatDurationShort(mins: number, isZh: boolean): string {
  if (mins >= 60) {
    const hours = Math.floor(mins / 60);
    const rem = mins % 60;
    if (rem === 0) return isZh ? `${hours} 小时` : `${hours}h`;
    if (rem === 30) return isZh ? `${hours}.5 小时` : `${hours}.5h`;
    return isZh ? `${hours} 小时 ${rem} 分` : `${hours}h ${rem}m`;
  }
  return isZh ? `${mins} 分钟` : `${mins}m`;
}

function buildQuarterHourTimes(minMinutes = 0, maxMinutes = 23 * 60 + 45): number[] {
  const list: number[] = [];
  const start = Math.ceil(minMinutes / 15) * 15;
  for (let m = start; m <= maxMinutes; m += 15) {
    list.push(m);
  }
  return list;
}

interface SelectOption<T extends string | number> {
  value: T;
  label: string;
  meta?: string;
}

function FluentSelectDropdown<T extends string | number>({
  value,
  displayLabel,
  options,
  icon,
  ariaLabel,
  onChange,
}: {
  value: T;
  displayLabel: string;
  options: SelectOption<T>[];
  icon?: "clock" | "hourglass";
  ariaLabel: string;
  onChange: (next: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const menu = listRef.current;
    const active = menu?.querySelector<HTMLElement>("button.active");
    if (menu && active) {
      menu.scrollTop = Math.max(
        0,
        active.offsetTop - menu.clientHeight / 2 + active.clientHeight / 2,
      );
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="timeblock-select-wrap">
      <button
        type="button"
        className={`timeblock-select-btn ${open ? "open" : ""}`}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {icon ? (
          <span className="timeblock-select-icon" aria-hidden>
            {icon === "clock" ? (
              <ClockIcon size={14} strokeWidth={1.6} />
            ) : (
              <HourglassIcon size={14} strokeWidth={1.6} />
            )}
          </span>
        ) : null}
        <span className="timeblock-select-val">{displayLabel}</span>
        <span className="timeblock-select-chevron" aria-hidden>
          <ChevronDownIcon size={13} strokeWidth={1.6} />
        </span>
      </button>
      {open ? (
        <div
          ref={listRef}
          className="timeblock-select-menu"
          role="listbox"
          aria-label={ariaLabel}
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={String(opt.value)}
                type="button"
                role="option"
                aria-selected={active}
                className={active ? "active" : undefined}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span className="timeblock-select-opt-time">{opt.label}</span>
                {opt.meta ? (
                  <span className="timeblock-select-opt-meta">{opt.meta}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/** 与 DateTimePicker 风格统一的浮层专注时段选择器（月历 + 开始时间 + 专注时长） */
export function TimeblockPicker({
  initialDate,
  initialStartTime = "09:00",
  initialEndTime = "10:00",
  onCancel,
  onSave,
}: {
  initialDate?: string;
  initialStartTime?: string;
  initialEndTime?: string;
  onCancel: () => void;
  onSave: (date: string, startTime: string, endTime: string) => void;
}) {
  const { locale, t } = useI18n();
  const isZh = locale === "zh-CN";
  const weekStartsOnPref = useStore((s) => s.db.settings.weekStartsOn);
  const weekStartsOn = resolveWeekStartsOn(weekStartsOnPref);
  const initial = parseISO(initialDate) ?? new Date();
  const [selected, setSelected] = useState<Date>(initial);
  const [startTime, setStartTime] = useState(initialStartTime);
  const [durationMinutes, setDurationMinutes] = useState(() => {
    const diff = hhmmToMinutes(initialEndTime) - hhmmToMinutes(initialStartTime);
    return diff >= 15 ? diff : 60;
  });
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCancel();
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onCancel();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [onCancel]);

  const startMin = hhmmToMinutes(startTime);
  const maxAllowedDuration = Math.max(15, 23 * 60 + 59 - startMin);
  const effectiveDuration = Math.min(durationMinutes, maxAllowedDuration);
  const computedEndTime = minutesToHHmm(
    Math.min(23 * 60 + 59, startMin + effectiveDuration),
  );

  const startMinValues = buildQuarterHourTimes(0, 23 * 60 + 30);
  const fullStartValues = startMinValues.includes(startMin)
    ? startMinValues
    : [...startMinValues, startMin].sort((a, b) => a - b);
  const startOptions: SelectOption<string>[] = fullStartValues.map((mins) => {
    const label = minutesToHHmm(mins);
    return { value: label, label };
  });

  const durationValues = DURATION_PRESET_MINUTES.filter(
    (m) => m <= maxAllowedDuration,
  );
  const fullDurationValues = durationValues.includes(effectiveDuration)
    ? durationValues
    : [...durationValues, effectiveDuration].sort((a, b) => a - b);
  const durationOptions: SelectOption<number>[] = fullDurationValues.map(
    (mins) => ({
      value: mins,
      label: formatDurationShort(mins, isZh),
      meta: minutesToHHmm(Math.min(23 * 60 + 59, startMin + mins)),
    }),
  );

  return (
    <div
      ref={rootRef}
      className="date-picker timeblock-picker"
      role="dialog"
      aria-label={t("calendar.timeblockLabel")}
    >
      <DayPicker
        mode="single"
        selected={selected}
        onSelect={(date) => {
          if (date) setSelected(date);
        }}
        defaultMonth={initial}
        startMonth={new Date(1900, 0, 1)}
        endMonth={new Date(2100, 11, 31)}
        weekStartsOn={weekStartsOn}
        showOutsideDays
        fixedWeeks
        captionLayout="dropdown"
        locale={isZh ? zhCN : enUS}
        formatters={
          isZh
            ? {
                formatCaption: (month) =>
                  formatYearMonth(month.getFullYear(), month.getMonth(), "zh-CN"),
                formatWeekdayName: (weekday) =>
                  "日一二三四五六"[weekday.getDay()],
                formatMonthDropdown: (month) => `${month.getMonth() + 1}月`,
                formatYearDropdown: (year) => `${year.getFullYear()}年`,
              }
            : {
                formatCaption: (month) =>
                  formatYearMonth(month.getFullYear(), month.getMonth(), "en"),
                formatWeekdayName: (weekday) =>
                  ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"][weekday.getDay()],
              }
        }
        components={{
          Chevron: ({ orientation }) =>
            orientation === "left" ? (
              <ChevronUpIcon size={14} strokeWidth={1.5} />
            ) : (
              <ChevronDownIcon size={14} strokeWidth={1.5} />
            ),
          Dropdown: CalendarDropdown,
        }}
      />
      <div className="timeblock-picker-section">
        <div className="timeblock-picker-fields">
          <div className="timeblock-field">
            <span className="timeblock-field-label">
              {t("calendar.timeblockStartTime")}
            </span>
            <FluentSelectDropdown
              value={startTime}
              displayLabel={startTime}
              options={startOptions}
              icon="clock"
              ariaLabel={t("calendar.timeblockStartTime")}
              onChange={(nextStart) => setStartTime(nextStart)}
            />
          </div>
          <div className="timeblock-field">
            <span className="timeblock-field-label">
              {t("calendar.timeblockFocusDuration")}
            </span>
            <FluentSelectDropdown
              value={effectiveDuration}
              displayLabel={formatDurationShort(effectiveDuration, isZh)}
              options={durationOptions}
              icon="hourglass"
              ariaLabel={t("calendar.timeblockFocusDuration")}
              onChange={(nextDur) => setDurationMinutes(nextDur)}
            />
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
          onClick={() => onSave(dateToISO(selected), startTime, computedEndTime)}
        >
          {t("common.save")}
        </button>
      </div>
    </div>
  );
}
