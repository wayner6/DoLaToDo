import { format } from "date-fns";
import { getActiveLocale, type Locale } from "../i18n";

const EN_MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const EN_MONTHS_FULL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const EN_WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const EN_WEEKDAYS_FULL = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export function todayISO(): string {
  return format(new Date(), "yyyy-MM-dd");
}

export function tomorrowISO(today = todayISO()): string {
  return addDaysISO(today, 1);
}

export function yesterdayISO(today = todayISO()): string {
  return addDaysISO(today, -1);
}

export function dateToISO(d: Date): string {
  return format(d, "yyyy-MM-dd");
}

export function isoToDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function nowHHmm(): string {
  return format(new Date(), "HH:mm");
}

export function isOverdue(dueDate?: string, dueTime?: string): boolean {
  if (!dueDate) return false;
  const today = todayISO();
  if (dueDate < today) return true;
  if (dueDate > today) return false;
  if (!dueTime) return false;
  return dueTime < nowHHmm();
}

function weekdayCN(d: Date): string {
  return "日一二三四五六"[d.getDay()];
}

/** 任务行紧凑日期标签（不含具体时间）：今天 / 明天 / 昨天 / 9月27日 周日 / Sun, Sep 27 */
export function dueDateLabel(dueDate?: string, locale?: Locale): string {
  if (!dueDate) return "";
  const loc = locale ?? getActiveLocale();
  const today = todayISO();
  if (dueDate === today) return loc === "zh-CN" ? "今天" : "Today";
  if (dueDate === tomorrowISO(today)) {
    return loc === "zh-CN" ? "明天" : "Tomorrow";
  }
  if (dueDate === yesterdayISO(today)) {
    return loc === "zh-CN" ? "昨天" : "Yesterday";
  }
  const d = isoToDate(dueDate);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  if (loc === "zh-CN") {
    return sameYear
      ? `${d.getMonth() + 1}月${d.getDate()}日 周${weekdayCN(d)}`
      : `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 周${weekdayCN(d)}`;
  }
  const wd = EN_WEEKDAYS_SHORT[d.getDay()];
  const mon = EN_MONTHS_SHORT[d.getMonth()];
  return sameYear
    ? `${wd}, ${mon} ${d.getDate()}`
    : `${wd}, ${mon} ${d.getDate()}, ${d.getFullYear()}`;
}

/** 人类可读的日期标签，尽量贴近 To Do 惯用措辞 */
export function dueLabel(dueDate?: string, dueTime?: string, locale?: Locale): string {
  if (!dueDate) return "";
  const loc = locale ?? getActiveLocale();
  const today = todayISO();
  const tomorrow = tomorrowISO(today);
  const yesterday = yesterdayISO(today);
  let base: string;
  if (dueDate === today) base = loc === "zh-CN" ? "今天" : "Today";
  else if (dueDate === tomorrow) base = loc === "zh-CN" ? "明天" : "Tomorrow";
  else if (dueDate === yesterday) base = loc === "zh-CN" ? "昨天" : "Yesterday";
  else {
    const d = isoToDate(dueDate);
    const sameYear = d.getFullYear() === new Date().getFullYear();
    if (loc === "zh-CN") {
      base = sameYear
        ? `${d.getMonth() + 1}月${d.getDate()}日 周${weekdayCN(d)}`
        : `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
    } else {
      const wd = EN_WEEKDAYS_SHORT[d.getDay()];
      const mon = EN_MONTHS_SHORT[d.getMonth()];
      base = sameYear
        ? `${wd}, ${mon} ${d.getDate()}`
        : `${mon} ${d.getDate()}, ${d.getFullYear()}`;
    }
  }
  return dueTime ? `${base} ${dueTime}` : base;
}

/** 日期的口语标签：今天 / 明天 / 昨天 / 11月29日 周日 / Sun, Nov 29 */
export function dayLabel(iso: string, locale?: Locale): string {
  const loc = locale ?? getActiveLocale();
  const today = todayISO();
  if (iso === today) return loc === "zh-CN" ? "今天" : "Today";
  if (iso === tomorrowISO(today)) {
    return loc === "zh-CN" ? "明天" : "Tomorrow";
  }
  if (iso === yesterdayISO(today)) {
    return loc === "zh-CN" ? "昨天" : "Yesterday";
  }
  const d = isoToDate(iso);
  if (loc === "zh-CN") {
    return `${d.getMonth() + 1}月${d.getDate()}日 周${weekdayCN(d)}`;
  }
  return `${EN_WEEKDAYS_SHORT[d.getDay()]}, ${EN_MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`;
}

export function reminderLabel(ts?: number, locale?: Locale): string {
  if (!ts) return "";
  const loc = locale ?? getActiveLocale();
  const d = new Date(ts);
  const date = format(d, "yyyy-MM-dd");
  const today = todayISO();
  const day =
    date === today
      ? loc === "zh-CN"
        ? "今天"
        : "Today"
      : dueLabel(date, undefined, loc);
  return `${day} ${format(d, "HH:mm")}`;
}

/** 完整日期：11月29日，星期日 / Sunday, November 29 */
export function formatDateHeader(d: Date, locale?: Locale): string {
  const loc = locale ?? getActiveLocale();
  if (loc === "zh-CN") {
    return `${d.getMonth() + 1}月${d.getDate()}日，星期${weekdayCN(d)}`;
  }
  return `${EN_WEEKDAYS_FULL[d.getDay()]}, ${EN_MONTHS_FULL[d.getMonth()]} ${d.getDate()}`;
}

/** 创建/完成日期紧凑标签：10月23日 周五 / Fri, Oct 23 */
export function formatShortMonthDayWeekday(ts: number, locale?: Locale): string {
  const loc = locale ?? getActiveLocale();
  const d = new Date(ts);
  if (loc === "zh-CN") {
    return `${d.getMonth() + 1}月${d.getDate()}日 周${weekdayCN(d)}`;
  }
  return `${EN_WEEKDAYS_SHORT[d.getDay()]}, ${EN_MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`;
}

/** 月份年份标题（供自定义日历使用）：2026年11月 / November 2026 */
export function formatYearMonth(year: number, monthZeroBased: number, locale?: Locale): string {
  const loc = locale ?? getActiveLocale();
  if (loc === "zh-CN") {
    return `${year}年${monthZeroBased + 1}月`;
  }
  return `${EN_MONTHS_FULL[monthZeroBased]} ${year}`;
}

export function combineDateTime(dueDate?: string, dueTime?: string): Date | null {
  if (!dueDate) return null;
  const [h, m] = (dueTime ?? "00:00").split(":").map(Number);
  const d = isoToDate(dueDate);
  d.setHours(h || 0, m || 0, 0, 0);
  return d;
}

export function startOfTodayMs(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function addDaysISO(iso: string, days: number): string {
  const d = isoToDate(iso);
  d.setDate(d.getDate() + days);
  return dateToISO(d);
}

export function daysBetweenISO(a: string, b: string): number {
  return Math.round((isoToDate(b).getTime() - isoToDate(a).getTime()) / 86400000);
}

export function formatTimestamp(ts: number): string {
  return format(new Date(ts), "yyyy-MM-dd HH:mm");
}
