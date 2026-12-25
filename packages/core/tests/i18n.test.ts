import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_LIST_ID,
  MESSAGES,
  THEME_COLORS,
  THEME_PRESETS,
  addDaysISO,
  buildMyDayWidgetSnapshot,
  createDB,
  createTask,
  dayLabel,
  describeRecurrence,
  displayListName,
  dueDateLabel,
  dueLabel,
  formatDateHeader,
  formatShortMonthDayWeekday,
  formatYearMonth,
  getSortOptions,
  getWeekStartOptions,
  headerInfo,
  normalizeDb,
  normalizeLocaleTag,
  plannedRangeTitle,
  reminderLabel,
  resolveLocale,
  sectionsForView,
  setActiveLocale,
  setSystemLocaleOverride,
  t,
  tasksForView,
  themeColorName,
  themePresetName,
  todayISO,
  weekStartsOnLabel,
  type DB,
  type MessageKey,
} from "@dolatodo/core";

afterEach(() => {
  setSystemLocaleOverride(null);
  setActiveLocale("en");
});

function extractPlaceholders(template: string): string[] {
  const matches = template.match(/\{[a-zA-Z0-9_]+\}/g) ?? [];
  return Array.from(new Set(matches)).sort();
}

describe("i18n: locale detection and resolution", () => {
  it("normalizes Chinese locales to zh-CN and everything else to en", () => {
    expect(normalizeLocaleTag("zh-CN")).toBe("zh-CN");
    expect(normalizeLocaleTag("zh_CN.UTF-8")).toBe("zh-CN");
    expect(normalizeLocaleTag("zh-Hans-CN")).toBe("zh-CN");
    expect(normalizeLocaleTag("zh-TW")).toBe("zh-CN");
    expect(normalizeLocaleTag("ZH")).toBe("zh-CN");

    expect(normalizeLocaleTag("en-US")).toBe("en");
    expect(normalizeLocaleTag("en_US.UTF-8")).toBe("en");
    expect(normalizeLocaleTag("en_GB")).toBe("en");
    expect(normalizeLocaleTag("C")).toBe("en");
    expect(normalizeLocaleTag("POSIX")).toBe("en");
    expect(normalizeLocaleTag("ja-JP")).toBe("en");
    expect(normalizeLocaleTag("de_DE.UTF-8")).toBe("en");
    expect(normalizeLocaleTag("")).toBe("en");
    expect(normalizeLocaleTag(undefined)).toBe("en");
    expect(normalizeLocaleTag(null)).toBe("en");
  });

  it("resolves explicit language settings and system fallback", () => {
    expect(resolveLocale("en", "zh-CN")).toBe("en");
    expect(resolveLocale("zh-CN", "en-US")).toBe("zh-CN");
    expect(resolveLocale("system", "zh-CN")).toBe("zh-CN");
    expect(resolveLocale("system", "en_US.UTF-8")).toBe("en");
    expect(resolveLocale("system", "C")).toBe("en");
    expect(resolveLocale("system", "fr-FR")).toBe("en");

    setSystemLocaleOverride("en_US.UTF-8");
    expect(resolveLocale("system")).toBe("en");

    setSystemLocaleOverride("zh_CN.UTF-8");
    expect(resolveLocale("system")).toBe("zh-CN");
  });
});

describe("i18n: dictionary parity and interpolation", () => {
  it("en and zh-CN dictionaries have identical keys, non-empty strings, and matching placeholders", () => {
    const zhKeys = Object.keys(MESSAGES["zh-CN"]).sort() as MessageKey[];
    const enKeys = Object.keys(MESSAGES.en).sort() as MessageKey[];
    expect(enKeys).toEqual(zhKeys);
    expect(enKeys.length).toBeGreaterThan(400);

    for (const key of zhKeys) {
      const zhVal = MESSAGES["zh-CN"][key];
      const enVal = MESSAGES.en[key];
      expect(zhVal.trim().length, `empty zh-CN value for ${key}`).toBeGreaterThan(0);
      expect(enVal.trim().length, `empty en value for ${key}`).toBeGreaterThan(0);
      expect(
        extractPlaceholders(enVal),
        `placeholder mismatch for ${key}: zh="${zhVal}" en="${enVal}"`,
      ).toEqual(extractPlaceholders(zhVal));
    }
  });

  it("interpolates placeholders and respects explicit locale argument", () => {
    setActiveLocale("en");
    expect(t("view.myday")).toBe("My Day");
    expect(t("view.myday", undefined, "zh-CN")).toBe("我的一天");
    expect(t("list.deleteMessage", { name: "Work" }, "en")).toContain("Work");
    expect(t("list.deleteMessage", { name: "工作" }, "zh-CN")).toContain("工作");
  });
});

describe("i18n: core domain formatters in en and zh-CN", () => {
  it("formats dates and headers in English and Chinese", () => {
    const d = new Date(2026, 10, 29); // Sunday, Nov 29, 2026
    expect(formatDateHeader(d, "en")).toBe("Sunday, November 29");
    expect(formatDateHeader(d, "zh-CN")).toBe("11月29日，星期日");

    expect(formatShortMonthDayWeekday(d.getTime(), "en")).toBe("Sun, Nov 29");
    expect(formatShortMonthDayWeekday(d.getTime(), "zh-CN")).toBe("11月29日 周日");

    expect(formatYearMonth(2026, 10, "en")).toBe("November 2026");
    expect(formatYearMonth(2026, 10, "zh-CN")).toBe("2026年11月");

    expect(plannedRangeTitle(new Date(2026, 10, 28), new Date(2026, 11, 2), "en")).toBe(
      "Sat, Nov 28 – Wed, Dec 2",
    );
    expect(plannedRangeTitle(new Date(2026, 10, 28), new Date(2026, 11, 2), "zh-CN")).toBe(
      "11月28日 周六 – 12月2日 周三",
    );

    const today = todayISO();
    const tomorrow = addDaysISO(today, 1);
    const yesterday = addDaysISO(today, -1);

    setActiveLocale("en");
    expect(dueDateLabel(today)).toBe("Today");
    expect(dueDateLabel(tomorrow)).toBe("Tomorrow");
    expect(dueDateLabel(yesterday)).toBe("Yesterday");
    expect(dueLabel(today, "09:30")).toBe("Today 09:30");
    expect(dayLabel(today)).toBe("Today");

    setActiveLocale("zh-CN");
    expect(dueDateLabel(today)).toBe("今天");
    expect(dueDateLabel(tomorrow)).toBe("明天");
    expect(dueDateLabel(yesterday)).toBe("昨天");
    expect(dueLabel(today, "09:30")).toBe("今天 09:30");
    expect(dayLabel(today)).toBe("今天");

    const ts = new Date(2026, 10, 29, 14, 5).getTime();
    expect(reminderLabel(ts, "en")).toContain("14:05");
    expect(reminderLabel(ts, "zh-CN")).toContain("14:05");
  });

  it("describes recurrence rules in English and Chinese", () => {
    expect(describeRecurrence({ freq: "daily", interval: 1 }, "en")).toBe("Daily");
    expect(describeRecurrence({ freq: "daily", interval: 3 }, "en")).toBe("Every 3 days");
    expect(
      describeRecurrence({ freq: "weekly", interval: 1, byWeekday: [1, 2, 3, 4, 5] }, "en"),
    ).toBe("Weekdays");
    expect(
      describeRecurrence({ freq: "weekly", interval: 1, byWeekday: [1, 3] }, "en"),
    ).toBe("Weekly on Mon, Wed");
    expect(describeRecurrence({ freq: "monthly", interval: 2 }, "en")).toBe("Every 2 months");
    expect(describeRecurrence({ freq: "yearly", interval: 1 }, "en")).toBe("Yearly");

    expect(describeRecurrence({ freq: "daily", interval: 1 }, "zh-CN")).toBe("每天");
    expect(
      describeRecurrence({ freq: "weekly", interval: 1, byWeekday: [1, 2, 3, 4, 5] }, "zh-CN"),
    ).toBe("工作日");
    expect(
      describeRecurrence({ freq: "weekly", interval: 1, byWeekday: [1, 3] }, "zh-CN"),
    ).toBe("每周 周一、周三");
  });

  it("localizes built-in default list display name without mutating custom names", () => {
    const db = createDB("dev");
    const defaultList = db.lists[0];
    expect(displayListName(defaultList, "en")).toBe("Uncategorized");
    expect(displayListName(defaultList, "zh-CN")).toBe("未分类");

    expect(displayListName({ ...defaultList, name: "Inbox" }, "en")).toBe("Inbox");
    expect(displayListName({ ...defaultList, name: "Inbox" }, "zh-CN")).toBe("Inbox");
    expect(displayListName({ ...defaultList, id: "custom_1", name: "工作" }, "en")).toBe("工作");
  });

  it("localizes headerInfo, sectionsForView, sort/week-start options, themes, and widget snapshot", () => {
    const today = todayISO();
    const db: DB = {
      ...createDB("dev"),
      tasks: [
        createTask("dev", {
          listId: DEFAULT_LIST_ID,
          title: "Write tests",
          myDay: today,
          dueDate: today,
        }),
      ],
    };

    setActiveLocale("en");
    expect(headerInfo(db, { type: "smart", id: "myday" }).title).toBe("My Day");
    expect(headerInfo(db, { type: "list", id: DEFAULT_LIST_ID }).title).toBe("Uncategorized");
    const enSections = sectionsForView(
      db,
      { type: "smart", id: "all" },
      tasksForView(db, { type: "smart", id: "all" }),
    );
    expect(enSections[0].title).toBe("Uncategorized");

    expect(getSortOptions("en").map((o) => o.label)).toContain("Alphabetically");
    expect(getWeekStartOptions("en")[0].label).toBe("System default");
    expect(weekStartsOnLabel(1, "en")).toBe("Monday");
    expect(weekStartsOnLabel(1, "zh-CN")).toBe("周一");

    expect(themeColorName(THEME_COLORS[0], "en")).toBe("Blue");
    expect(themeColorName(THEME_COLORS[0], "zh-CN")).toBe("蓝");
    expect(themePresetName(THEME_PRESETS[0], "en")).toBe("Dawn");
    expect(themePresetName(THEME_PRESETS[0], "zh-CN")).toBe("破晓");

    const enSnap = buildMyDayWidgetSnapshot(db, { today, now: 1, locale: "en" });
    expect(enSnap.items[0].listName).toBe("Uncategorized");
    expect(enSnap.items[0].dueLabel).toBe("Today");

    const zhSnap = buildMyDayWidgetSnapshot(db, { today, now: 1, locale: "zh-CN" });
    expect(zhSnap.items[0].listName).toBe("未分类");
    expect(zhSnap.items[0].dueLabel).toBe("今天");
  });

  it("normalizes settings.language with safe fallback to system", () => {
    const defaultDb = normalizeDb({ ...createDB("dev"), settings: undefined });
    expect(defaultDb.settings.language).toBe("system");

    const invalidDb = normalizeDb({
      ...createDB("dev"),
      settings: {
        ...createDB("dev").settings,
        language: "fr" as unknown as DB["settings"]["language"],
      },
    });
    expect(invalidDb.settings.language).toBe("system");

    const enDb = normalizeDb({
      ...createDB("dev"),
      settings: { ...createDB("dev").settings, language: "en" },
    });
    expect(enDb.settings.language).toBe("en");

    const zhDb = normalizeDb({
      ...createDB("dev"),
      settings: { ...createDB("dev").settings, language: "zh-CN" },
    });
    expect(zhDb.settings.language).toBe("zh-CN");
  });
});
