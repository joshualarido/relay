import { describe, expect, it } from "vitest";
import { nextOccurrenceDate, type RecurrenceRule } from "@/lib/recurrence";
import {
  addDays, canonicalRule, changeSchedule, habitChain, habitDayLevel, habitDays, habitStreaks, isHabitDue, ruleLandsOn, trackerStart, weekdayOf,
  type HabitSchedule,
} from "@/lib/habits";

const daily: RecurrenceRule = { frequency: "daily", interval: 1 };
const mwf: RecurrenceRule = { frequency: "weekly", interval: 1, weekdays: [1, 3, 5] };
const start = (startDate: string, rule: RecurrenceRule) => changeSchedule([], { startDate, rule }, startDate);
const habit = (schedule: HabitSchedule, ...doneDates: string[]) => ({ schedule, doneDates });
// 2026-12-21 is a Monday.

describe("due dates", () => {
  it("agrees with the shared recurrence rules on every occurrence", () => {
    const rules: RecurrenceRule[] = [
      daily, { frequency: "daily", interval: 3 }, { frequency: "weekdays", interval: 1 }, mwf,
      { frequency: "weekly", interval: 2, weekdays: [0, 2, 6] }, { frequency: "monthly", interval: 1 }, { frequency: "monthly", interval: 5 },
      { frequency: "custom", interval: 4, unit: "days" }, { frequency: "custom", interval: 2, unit: "weeks" },
      { ...daily, endDate: "2026-06-01" },
    ];
    for (const startDate of ["2026-01-31", "2026-02-10", "2026-03-01"]) for (const raw of rules) {
      const rule = canonicalRule(raw, startDate), expected: string[] = [];
      for (let d = nextOccurrenceDate(rule, startDate); d && d <= "2028-03-31"; d = nextOccurrenceDate(rule, d)) expected.push(d);
      const actual: string[] = [];
      for (let d = addDays(startDate, 1); d <= "2028-03-31"; d = addDays(d, 1)) if (ruleLandsOn(rule, startDate, d)) actual.push(d);
      expect(actual, `${JSON.stringify(rule)} from ${startDate}`).toEqual(expected);
    }
  });

  it("keeps an old daily habit due after thousands of days", () => {
    expect(isHabitDue(start("2010-01-01", daily), "2026-12-25")).toBe(true);
  });

  it("does not treat a start date outside the rule as due", () => {
    const schedule = start("2026-12-22", mwf); // Tuesday
    expect(["2026-12-21", "2026-12-22", "2026-12-23"].map((d) => isHabitDue(schedule, d))).toEqual([false, false, true]);
  });

  it("keeps a habit on the 31st at month end without drifting", () => {
    const schedule = start("2026-01-31", { frequency: "monthly", interval: 1 });
    expect(["2026-02-28", "2026-03-28", "2026-03-31", "2026-04-30", "2028-02-29"].map((d) => isHabitDue(schedule, d)))
      .toEqual([true, false, true, true, true]);
  });
});

describe("schedule changes", () => {
  const original = start("2026-12-01", daily);

  it("apply from today and leave past days alone", () => {
    const changed = changeSchedule(original, { startDate: "2026-12-01", rule: mwf }, "2026-12-22");
    expect(isHabitDue(changed, "2026-12-20")).toBe(true); // Sunday, still daily then
    expect(isHabitDue(changed, "2026-12-22")).toBe(false); // Tuesday
    expect(isHabitDue(changed, "2026-12-23")).toBe(true);
    const done = Array.from({ length: 21 }, (_, i) => addDays("2026-12-01", i));
    expect(habitStreaks([habit(original, ...done)], "2026-12-21")).toEqual({ current: 21, best: 21 });
    expect(habitStreaks([habit(changed, ...done)], "2026-12-22")).toEqual({ current: 21, best: 21 });
  });

  it("leave no trace when reverted the same day, and replace each other within a day", () => {
    const once = changeSchedule(original, { startDate: "2026-12-01", rule: mwf }, "2026-12-22");
    expect(changeSchedule(once, { startDate: "2026-12-01", rule: daily }, "2026-12-22")).toEqual(original);
    expect(changeSchedule(once, { startDate: "2026-12-01", rule: { frequency: "weekdays", interval: 1 } }, "2026-12-22")).toHaveLength(2);
  });

  it("never count archived days as missed", () => {
    const archived = changeSchedule(original, { startDate: "2026-12-01", rule: daily, paused: true }, "2026-12-05");
    const restored = changeSchedule(archived, { startDate: "2026-12-01", rule: daily }, "2026-12-10");
    const days = habitDays([habit(restored)], "2026-12-01", "2026-12-12");
    expect(days.filter((d) => d.due).map((d) => d.date.slice(8))).toEqual(["01", "02", "03", "04", "10", "11", "12"]);
  });
});

describe("streaks and shading", () => {
  it("skips unscheduled days and waits for today to end", () => {
    const schedule = start("2026-12-14", mwf);
    const kept = ["2026-12-14", "2026-12-16", "2026-12-18", "2026-12-21", "2026-12-23"];
    expect(habitStreaks([habit(schedule, ...kept)], "2026-12-25")).toEqual({ current: 5, best: 5 });
    expect(habitStreaks([habit(schedule, ...kept, "2026-12-25")], "2026-12-25")).toEqual({ current: 6, best: 6 });
    expect(habitStreaks([habit(schedule, ...kept)], "2026-12-26")).toEqual({ current: 0, best: 5 });
  });

  it("needs every due habit for the all-habits streak", () => {
    const a = habit(start("2026-12-21", daily), "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24");
    const b = habit(start("2026-12-21", mwf), "2026-12-23");
    expect(habitStreaks([a, b], "2026-12-24")).toEqual({ current: 3, best: 3 });
    expect(habitDays([a, b], "2026-12-21", "2026-12-22")).toEqual([
      { date: "2026-12-21", due: 2, done: 1 }, { date: "2026-12-22", due: 1, done: 1 },
    ]);
  });

  it("handles no habits and habits that have not started", () => {
    expect(habitStreaks([], "2026-12-25")).toEqual({ current: 0, best: 0 });
    expect(habitStreaks([habit(start("2027-01-01", daily))], "2026-12-25")).toEqual({ current: 0, best: 0 });
  });

  it("shades by thirds, keeping nothing due apart from missed and full apart from partial", () => {
    expect([[0, 0], [2, 0], [3, 1], [2, 1], [3, 2], [10, 7], [3, 3]].map(([due, done]) => habitDayLevel({ due, done }))).toEqual([null, 0, 1, 2, 2, 3, 4]);
  });

  it("starts the tracker on a week boundary a year back", () => {
    for (const weekStart of [0, 1, 6]) expect(weekdayOf(trackerStart("2026-12-25", weekStart))).toBe(weekStart);
    expect(trackerStart("2026-12-25", 1)).toBe("2025-12-22");
  });
});

describe("chain links", () => {
  const links = (h: ReturnType<typeof habit>, from: string, to: string, today: string) => habitChain(h, from, to, today).map((d) => [d.left, d.right]);

  it("joins kept neighbours with a band and breaks at a missed day", () => {
    const h = habit(start("2026-12-21", daily), "2026-12-21", "2026-12-22", "2026-12-24");
    expect(links(h, "2026-12-21", "2026-12-25", "2026-12-26")).toEqual([[null, "band"], ["band", null], [null, null], [null, null], [null, null]]);
  });

  it("runs a line over days with nothing due, up to an open today", () => {
    const h = habit(start("2026-12-14", mwf), "2026-12-21", "2026-12-23");
    expect(links(h, "2026-12-22", "2026-12-25", "2026-12-25")).toEqual([["line", "line"], ["line", "line"], ["line", "line"], ["line", null]]);
  });
});
