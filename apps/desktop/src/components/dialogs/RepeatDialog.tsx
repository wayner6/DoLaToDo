import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Modal } from "./Modal";
import { DateTimePicker } from "../ui/DateTimePicker";
import {
  dayLabel,
  getWeekdayNames,
  type MessageKey,
  type RecurrenceBasis,
  type RecurrenceRule,
} from "@dolatodo/core";
import { useI18n } from "../../hooks/useI18n";
import { CalendarIcon, ChevronDownIcon, CloseIcon } from "../ui/icons";

const FREQ_OPTIONS: { value: RecurrenceRule["freq"]; labelKey: MessageKey }[] = [
  { value: "daily", labelKey: "repeat.daily" },
  { value: "weekly", labelKey: "repeat.weekly" },
  { value: "monthly", labelKey: "repeat.monthly" },
  { value: "yearly", labelKey: "repeat.yearly" },
  { value: "cn_workday", labelKey: "repeat.cnWorkdays" },
];

export function RepeatDialog({
  rule,
  dueDate,
  hideCompletionBasis,
  onCancel,
  onSave,
}: {
  rule?: RecurrenceRule;
  dueDate?: string;
  hideCompletionBasis?: boolean;
  onCancel: () => void;
  onSave: (rule: RecurrenceRule) => void;
}) {
  const { locale, t } = useI18n();
  const weekdayNames = getWeekdayNames(locale);
  const fallbackDay = dueDate
    ? new Date(`${dueDate}T00:00:00`).getDay()
    : new Date().getDay();
  const [freq, setFreq] = useState<RecurrenceRule["freq"]>(
    rule?.freq ?? "weekly",
  );
  const [interval, setIntervalValue] = useState(rule?.interval ?? 1);
  const [weekdays, setWeekdays] = useState<number[]>(
    rule?.byWeekday?.length ? rule.byWeekday : [fallbackDay],
  );
  const [endDate, setEndDate] = useState<string | undefined>(rule?.endDate);
  const [basis, setBasis] = useState<RecurrenceBasis>(rule?.basis ?? "schedule");
  const [unitOpen, setUnitOpen] = useState(false);
  const [unitRect, setUnitRect] = useState<DOMRect | null>(null);
  const [endPicker, setEndPicker] = useState(false);
  const [endRect, setEndRect] = useState<DOMRect | null>(null);
  const unitButtonRef = useRef<HTMLButtonElement>(null);
  const unitMenuRef = useRef<HTMLDivElement>(null);
  const endButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!unitOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (unitMenuRef.current?.contains(target)) return;
      if (unitButtonRef.current?.contains(target)) return;
      setUnitOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setUnitOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [unitOpen]);

  const toggleWeekday = (index: number) => {
    setWeekdays((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      if (next.size === 0) next.add(index);
      return [...next].sort((a, b) => a - b);
    });
  };

  const toggleUnit = () => {
    if (unitOpen) {
      setUnitOpen(false);
      return;
    }
    const rect = unitButtonRef.current?.getBoundingClientRect();
    if (rect) setUnitRect(rect);
    setUnitOpen(true);
  };

  const toggleEndPicker = () => {
    if (endPicker) {
      setEndPicker(false);
      return;
    }
    const rect = endButtonRef.current?.getBoundingClientRect();
    if (rect) setEndRect(rect);
    setEndPicker(true);
  };

  const save = () => {
    onSave({
      freq,
      interval: Math.max(1, interval || 1),
      byWeekday: freq === "weekly" ? weekdays : undefined,
      endDate,
      totalOccurrences: rule?.totalOccurrences,
      occurrenceIndex: rule?.occurrenceIndex,
      basis: hideCompletionBasis ? "schedule" : basis,
    });
  };

  return (
    <>
      <Modal
        title={t("repeat.customTitle")}
        narrow
        onClose={onCancel}
        footer={
          <>
            <span className="spacer" />
            <button type="button" className="btn" onClick={onCancel}>
              {t("common.cancel")}
            </button>
            <button type="button" className="btn primary" onClick={save}>
              {t("common.save")}
            </button>
          </>
        }
      >
        <div className="repeat-dialog">
          <div className="detail-repeat-row">
            <span className="detail-select-wrap">
              <button
                ref={unitButtonRef}
                type="button"
                className="detail-select detail-select-button"
                aria-expanded={unitOpen}
                onClick={toggleUnit}
              >
                {t(FREQ_OPTIONS.find((item) => item.value === freq)?.labelKey ?? "repeat.weekly")}
                <ChevronDownIcon size={16} />
              </button>
            </span>
            <label className="detail-interval">
              <span>{t("repeat.interval")}</span>
              <input
                type="number"
                min={1}
                className="detail-number"
                value={interval}
                onChange={(e) =>
                  setIntervalValue(Math.max(1, Number(e.target.value) || 1))
                }
              />
            </label>
          </div>

          {freq === "weekly" ? (
            <div className="detail-weekdays">
              {weekdayNames.map((name, index) => (
                <button
                  key={name}
                  type="button"
                  className={`detail-weekday ${
                    weekdays.includes(index) ? "on" : ""
                  }`}
                  onClick={() => toggleWeekday(index)}
                >
                  {name}
                </button>
              ))}
            </div>
          ) : null}

          {!hideCompletionBasis ? (
            <div className="repeat-basis-row">
              <span className="repeat-basis-label">{t("repeat.basis")}</span>
              <div className="repeat-basis-seg" role="radiogroup">
                <button
                  type="button"
                  role="radio"
                  aria-checked={basis === "schedule"}
                  className={`repeat-basis-btn ${basis === "schedule" ? "active" : ""}`}
                  onClick={() => setBasis("schedule")}
                >
                  {t("repeat.basisSchedule")}
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={basis === "completion"}
                  className={`repeat-basis-btn ${basis === "completion" ? "active" : ""}`}
                  onClick={() => setBasis("completion")}
                >
                  {t("repeat.basisCompletion")}
                </button>
              </div>
            </div>
          ) : null}

          <div className="detail-picker-wrap">
            <button
              ref={endButtonRef}
              type="button"
              className={`detail-date-trigger ${endDate ? "" : "muted"}`}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={toggleEndPicker}
            >
              <CalendarIcon />
              <span>{endDate ? dayLabel(endDate, locale) : t("repeat.pickEndDate")}</span>
              {endDate ? (
                <span
                  className="clear-btn"
                  role="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEndDate(undefined);
                  }}
                >
                  <CloseIcon />
                </span>
              ) : null}
            </button>
          </div>
        </div>
      </Modal>

      {unitOpen && unitRect
        ? createPortal(
            <div
              ref={unitMenuRef}
              className="detail-select-menu portaled"
              style={{
                left: unitRect.left,
                top: unitRect.bottom + 4,
                width: unitRect.width,
              }}
              role="listbox"
            >
              {FREQ_OPTIONS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  role="option"
                  aria-selected={item.value === freq}
                  className={item.value === freq ? "active" : undefined}
                  onClick={() => {
                    setFreq(item.value);
                    setUnitOpen(false);
                  }}
                >
                  {t(item.labelKey)}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}

      {endPicker && endRect
        ? createPortal(
            <div
              className="date-picker-portal"
              style={{ left: endRect.left, top: endRect.bottom + 6 }}
            >
              <DateTimePicker
                initialDate={endDate ?? dueDate}
                withTime={false}
                onCancel={() => setEndPicker(false)}
                onSave={(date) => {
                  setEndDate(date);
                  setEndPicker(false);
                }}
              />
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
