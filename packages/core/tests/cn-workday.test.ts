import { beforeEach, describe, expect, it } from "vitest";
import {
  CN_HOLIDAY_CALENDARS,
  DEFAULT_LIST_ID,
  buildNextTask,
  createTask,
  describeRecurrence,
  getChineseDaySubLabel,
  getCoveredChineseHolidayYears,
  isChineseStatutoryWorkday,
  nextOccurrenceForTask,
  nextOccurrence,
  nextOccurrenceOnOrAfter,
  setActiveLocale,
  type RecurrenceRule,
} from "../src";

describe("Chinese statutory workday recurrence (#7)", () => {
  beforeEach(() => {
    setActiveLocale("zh-CN");
  });

  it("calendar table data is well-formed and has zero overlap between holidays and makeupWorkdays", () => {
    const years = getCoveredChineseHolidayYears();
    expect(years).toEqual([2025, 2026, 2027]);

    for (const year of years) {
      const entry = CN_HOLIDAY_CALENDARS[year];
      expect(entry.source.length).toBeGreaterThan(0);
      const holidaySet = new Set<string>();
      const makeupSet = new Set<string>();
      for (const iso of entry.holidays) {
        expect(iso).toMatch(new RegExp(`^${year}-\\d{2}-\\d{2}$`));
        expect(holidaySet.has(iso)).toBe(false);
        holidaySet.add(iso);
      }
      for (const iso of entry.makeupWorkdays) {
        expect(iso).toMatch(new RegExp(`^${year}-\\d{2}-\\d{2}$`));
        expect(makeupSet.has(iso)).toBe(false);
        expect(holidaySet.has(iso)).toBe(false);
        makeupSet.add(iso);
      }
    }
  });

  it("handles 2026 Spring Festival (9-day holiday + Feb 14 & Feb 28 makeup Saturdays)", () => {
    const rule: RecurrenceRule = { freq: "cn_workday", interval: 1 };

    // 2026-02-13 (Fri) -> 2026-02-14 (Sat, makeup workday)
    expect(isChineseStatutoryWorkday("2026-02-14")).toBe(true);
    expect(nextOccurrence("2026-02-13", rule)).toBe("2026-02-14");

    // 2026-02-14 (Sat) -> skips 2026-02-15..2026-02-23 -> 2026-02-24 (Tue)
    expect(isChineseStatutoryWorkday("2026-02-16")).toBe(false);
    expect(isChineseStatutoryWorkday("2026-02-23")).toBe(false);
    expect(nextOccurrence("2026-02-14", rule)).toBe("2026-02-24");

    // 2026-02-27 (Fri) -> 2026-02-28 (Sat, makeup workday) -> 2026-03-02 (Mon)
    expect(nextOccurrence("2026-02-27", rule)).toBe("2026-02-28");
    expect(nextOccurrence("2026-02-28", rule)).toBe("2026-03-02");
  });

  it("handles 2026 New Year, Labor Day, National Day & 2025/2027 holiday boundaries", () => {
    const rule: RecurrenceRule = { freq: "cn_workday", interval: 1 };

    // 2026 New Year: Dec 31, 2025 (Wed) -> skips Jan 1-3 -> Jan 4, 2026 (Sun, makeup workday)
    expect(nextOccurrence("2025-12-31", rule)).toBe("2026-01-04");

    // 2026 Labor Day: Apr 30 (Thu) -> skips May 1-5 -> May 6 (Wed); May 8 (Fri) -> May 9 (Sat makeup)
    expect(nextOccurrence("2026-04-30", rule)).toBe("2026-05-06");
    expect(nextOccurrence("2026-05-08", rule)).toBe("2026-05-09");

    // 2026 National Day: Sep 18 (Fri) -> skips Sep 19 (Sat) -> Sep 20 (Sun makeup);
    // Sep 30 (Wed) -> skips Oct 1-7 -> Oct 8 (Thu); Oct 9 (Fri) -> Oct 10 (Sat makeup)
    expect(nextOccurrence("2026-09-18", rule)).toBe("2026-09-20");
    expect(nextOccurrence("2026-09-30", rule)).toBe("2026-10-08");
    expect(nextOccurrence("2026-10-09", rule)).toBe("2026-10-10");

    // 2025 National Day + Mid-Autumn: Sep 26 (Fri) -> Sep 28 (Sun makeup); Sep 30 -> Oct 9
    expect(nextOccurrence("2025-09-26", rule)).toBe("2025-09-28");
    expect(nextOccurrence("2025-09-30", rule)).toBe("2025-10-09");

    // 2027 Spring Festival: Jan 29 (Fri) -> Jan 31 (Sun makeup); Feb 4 (Thu) -> skips Feb 5-13 -> Feb 14 (Sun makeup)
    expect(nextOccurrence("2027-01-29", rule)).toBe("2027-01-31");
    expect(nextOccurrence("2027-02-04", rule)).toBe("2027-02-14");
  });

  it("supports multi-workday intervals, endDate, totalOccurrences, and nextOccurrenceOnOrAfter", () => {
    // Every 2 statutory workdays starting 2026-02-13 (Fri):
    // #1 = 2026-02-14 (Sat makeup), #2 = 2026-02-24 (Tue)
    expect(nextOccurrence("2026-02-13", { freq: "cn_workday", interval: 2 })).toBe(
      "2026-02-24",
    );

    // endDate stops before next statutory workday
    expect(
      nextOccurrence("2026-02-14", {
        freq: "cn_workday",
        interval: 1,
        endDate: "2026-02-20",
      }),
    ).toBeNull();

    // totalOccurrences cap
    expect(
      nextOccurrence("2026-02-13", {
        freq: "cn_workday",
        interval: 1,
        totalOccurrences: 3,
        occurrenceIndex: 3,
      }),
    ).toBeNull();

    // nextOccurrenceOnOrAfter jumps over holiday to first statutory workday >= minISO
    expect(
      nextOccurrenceOnOrAfter(
        "2026-02-13",
        { freq: "cn_workday", interval: 1 },
        "2026-02-18",
      ),
    ).toBe("2026-02-24");

    // buildNextTask & nextOccurrenceForTask preserve cn_workday rule
    const task = createTask("dev_1", {
      listId: DEFAULT_LIST_ID,
      title: "日报",
      dueDate: "2026-02-14",
      recurrence: { freq: "cn_workday", interval: 1 },
    });
    const nextDate = nextOccurrenceForTask(task, "2026-02-14")?.date;
    expect(nextDate).toBe("2026-02-24");
    const nextTask = buildNextTask("dev_1", task, nextDate!);
    expect(nextTask.dueDate).toBe("2026-02-24");
    expect(nextTask.recurrence?.freq).toBe("cn_workday");
    expect(nextTask.recurrence?.occurrenceIndex).toBe(2);
  });

  it("gracefully falls back to Monday-Friday for uncovered future years", () => {
    const rule: RecurrenceRule = { freq: "cn_workday", interval: 1 };
    // 2030-05-03 is Friday; 2030-05-04/05 are Sat/Sun; 2030-05-06 is Monday
    expect(isChineseStatutoryWorkday("2030-05-03")).toBe(true);
    expect(isChineseStatutoryWorkday("2030-05-04")).toBe(false);
    expect(nextOccurrence("2030-05-03", rule)).toBe("2030-05-06");
  });

  it("formats describeRecurrence cleanly in zh-CN and en without changing standard workdays", () => {
    expect(describeRecurrence({ freq: "cn_workday", interval: 1 }, "zh-CN")).toBe(
      "法定工作日",
    );
    expect(describeRecurrence({ freq: "cn_workday", interval: 3 }, "zh-CN")).toBe(
      "每 3 个法定工作日",
    );
    expect(describeRecurrence({ freq: "cn_workday", interval: 1 }, "en")).toBe(
      "CN workdays",
    );
    expect(describeRecurrence({ freq: "cn_workday", interval: 3 }, "en")).toBe(
      "Every 3 CN workdays",
    );
    // Standard Mon-Fri workdays unchanged
    expect(
      describeRecurrence(
        { freq: "weekly", interval: 1, byWeekday: [1, 2, 3, 4, 5] },
        "zh-CN",
      ),
    ).toBe("工作日");
  });

  it("computes Chinese festivals and lunar sub-labels accurately", () => {
    expect(getChineseDaySubLabel("2026-01-01")).toEqual({
      text: "元旦",
      kind: "festival",
    });
    expect(getChineseDaySubLabel("2026-02-16")).toEqual({
      text: "除夕",
      kind: "festival",
    });
    expect(getChineseDaySubLabel("2026-02-17")).toEqual({
      text: "春节",
      kind: "festival",
    });
    expect(getChineseDaySubLabel("2026-04-05")).toEqual({
      text: "清明",
      kind: "festival",
    });
    expect(getChineseDaySubLabel("2026-05-01")).toEqual({
      text: "劳动节",
      kind: "festival",
    });
    expect(getChineseDaySubLabel("2026-06-19")).toEqual({
      text: "端午",
      kind: "festival",
    });
    expect(getChineseDaySubLabel("2026-09-25")).toEqual({
      text: "中秋",
      kind: "festival",
    });
    expect(getChineseDaySubLabel("2026-10-01")).toEqual({
      text: "国庆",
      kind: "festival",
    });
    expect(getChineseDaySubLabel("2026-12-25")).toEqual({
      text: "圣诞",
      kind: "festival",
    });
    // Regular lunar day & lunar month first day
    expect(getChineseDaySubLabel("2026-12-08")).toEqual({
      text: "三十",
      kind: "lunar",
    });
    expect(getChineseDaySubLabel("2026-12-09")).toEqual({
      text: "冬月",
      kind: "lunar",
    });
  });
});
