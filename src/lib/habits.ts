import type { Habit } from "./db/schema";
import type { RecurrenceRule } from "./recurrence";

// Pure habit rules: when a habit is due, what a schedule change does, and streaks. Safe on client and server.

/** One stretch of a habit's schedule, in force from `from` until the next stretch begins. */
export type HabitStretch = {
  from: string;
  /** The date repeats are counted from; nothing is due before it. */
  startDate: string;
  rule: RecurrenceRule;
  /** Archived: nothing is due during this stretch. */
  paused?: true;
};

/** Oldest first. The last stretch is the current schedule; earlier ones keep past days as they were. */
export type HabitSchedule = HabitStretch[];

export type HabitWithDays = Habit & { doneDates: string[] };

export type HabitDay = { date: string; due: number; done: number };

const DAY_MS = 86_400_000;
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;
const dayString = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
/** 0 = Sunday .. 6 = Saturday. */
export const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
export const addDays = (date: string, days: number) => dayString(dayNumber(date) + days);

/**
 * Whether a rule counted from `startDate` lands on `date`, answered directly rather than by stepping through
 * occurrences, so age never matters. The start date is only an occurrence if it matches the rule.
 */
export function ruleLandsOn(rule: RecurrenceRule, startDate: string, date: string): boolean {
  if (date < startDate || (rule.endDate && date > rule.endDate)) return false;
  const interval = Math.max(1, rule.interval || 1);
  const days = dayNumber(date) - dayNumber(startDate);
  switch (rule.frequency) {
    case "daily":
      return days % interval === 0;
    case "weekdays":
      return weekdayOf(date) >= 1 && weekdayOf(date) <= 5;
    case "weekly": {
      const weekdays = rule.weekdays?.length ? rule.weekdays : [weekdayOf(startDate)];
      // Weeks start on Sunday, as in nextOccurrenceDate.
      const weeks = Math.floor((days + weekdayOf(startDate)) / 7);
      return weekdays.includes(weekdayOf(date)) && weeks % interval === 0;
    }
    case "monthly": {
      const [startYear, startMonth, startDay] = startDate.split("-").map(Number);
      const [year, month, day] = date.split("-").map(Number);
      const months = (year - startYear) * 12 + month - startMonth;
      const monthLength = new Date(Date.UTC(year, month, 0)).getUTCDate();
      return months % interval === 0 && day === Math.min(rule.dayOfMonth ?? startDay, monthLength);
    }
    case "custom":
      return days % (rule.unit === "weeks" ? interval * 7 : interval) === 0;
  }
}

export const currentStretch = (schedule: HabitSchedule): HabitStretch => schedule[schedule.length - 1];

export function isHabitDue(schedule: HabitSchedule, date: string): boolean {
  for (let i = schedule.length - 1; i >= 0; i--) {
    const stretch = schedule[i];
    if (stretch.from <= date) return !stretch.paused && ruleLandsOn(stretch.rule, stretch.startDate, date);
  }
  return false;
}

/** The rule as stored: only the fields its frequency uses, with a monthly day pinned so the 31st never drifts. */
export function canonicalRule(rule: RecurrenceRule, startDate: string): RecurrenceRule {
  const base = { frequency: rule.frequency, interval: rule.frequency === "weekdays" ? 1 : rule.interval };
  const endDate = rule.endDate ?? null;
  switch (rule.frequency) {
    case "weekly":
      return { ...base, weekdays: rule.weekdays?.length ? [...new Set(rule.weekdays)].sort((a, b) => a - b) : [weekdayOf(startDate)], endDate };
    case "monthly":
      return { ...base, dayOfMonth: Number(startDate.slice(8)), endDate };
    case "custom":
      return { ...base, unit: rule.unit ?? "days", endDate };
    default:
      return { ...base, endDate };
  }
}

const sameStretch = (a: HabitStretch, b: HabitStretch) =>
  a.startDate === b.startDate && Boolean(a.paused) === Boolean(b.paused) && JSON.stringify(a.rule) === JSON.stringify(b.rule);

/** True once any day before `today` is covered by the schedule, so its past can no longer be changed. */
export const hasPast = (schedule: HabitSchedule, today: string) => schedule.some((s) => s.from < today);

/**
 * Applies a schedule from `today` on. Days before today keep the stretch that covered them;
 * going back to that schedule on the same day leaves no trace.
 */
export function changeSchedule(schedule: HabitSchedule, next: Omit<HabitStretch, "from">, today: string): HabitSchedule {
  const rule = canonicalRule(next.rule, next.startDate);
  const past = schedule.filter((s) => s.from < today);
  const stretch: HabitStretch = {
    from: past.length ? today : next.startDate, startDate: next.startDate, rule, ...(next.paused ? { paused: true as const } : {}),
  };
  const last = past.at(-1);
  return last && sameStretch(last, stretch) ? past : [...past, stretch];
}

/** How many of the given habits were due and done on each date from `from` to `to`, inclusive. */
export function habitDays(habits: readonly Pick<HabitWithDays, "schedule" | "doneDates">[], from: string, to: string): HabitDay[] {
  const prepared = habits.map((h) => ({ schedule: h.schedule, done: new Set(h.doneDates) }));
  const days: HabitDay[] = [];
  for (let day = dayNumber(from), end = dayNumber(to); day <= end; day++) {
    const date = dayString(day);
    let due = 0, done = 0;
    for (const h of prepared) if (isHabitDue(h.schedule, date)) { due++; if (h.done.has(date)) done++; }
    days.push({ date, due, done });
  }
  return days;
}

export type HabitStreaks = { current: number; best: number };

/**
 * Days in a row where everything due was done. Days with nothing due are skipped,
 * and today only counts once it is complete: until then it neither adds nor breaks.
 */
export function habitStreaks(habits: readonly Pick<HabitWithDays, "schedule" | "doneDates">[], today: string): HabitStreaks {
  const first = habits.map((h) => h.schedule[0].from).sort()[0];
  if (!first || first > today) return { current: 0, best: 0 };
  let run = 0, best = 0;
  for (const { date, due, done } of habitDays(habits, first, today)) {
    if (due === 0) continue;
    if (done === due) best = Math.max(best, ++run);
    else if (date !== today) run = 0;
  }
  return { current: run, best };
}

/** How a day joins its neighbour in a row of days: a band between two kept days, a line across days with nothing due. */
export type ChainLink = "band" | "line" | null;
export type ChainDay = { date: string; due: boolean; done: boolean; left: ChainLink; right: ChainLink };

/**
 * The days from `from` to `to` with the links that show an unbroken run. A run reaches today while today is still open,
 * since today breaks nothing until it is over. A run that began earlier is only seen if its last due day is within two months.
 */
export function habitChain(habit: Pick<HabitWithDays, "schedule" | "doneDates">, from: string, to: string, today: string): ChainDay[] {
  const kept = new Set(habit.doneDates), start = dayNumber(from) - 62, days: ChainDay[] = [];
  let last = -1;
  for (let i = 0, end = dayNumber(to); start + i <= end; i++) {
    const date = dayString(start + i), due = isHabitDue(habit.schedule, date), done = due && kept.has(date);
    days.push({ date, due, done, left: null, right: null });
    if (!due) continue;
    if (last >= 0 && days[last].done && (done || date === today)) {
      for (let j = last; j < i; j++) days[j].right = days[j + 1].left = done && i - last === 1 ? "band" : "line";
    }
    last = i;
  }
  return days.slice(62);
}

/** Grid shade: null when nothing was due, 0 when none was kept, then up to a third, up to two thirds, under all, and 4 for all. */
export function habitDayLevel({ due, done }: Pick<HabitDay, "due" | "done">): null | 0 | 1 | 2 | 3 | 4 {
  if (due === 0) return null;
  if (done === 0) return 0;
  if (done >= due) return 4;
  return done * 3 <= due ? 1 : done * 3 <= due * 2 ? 2 : 3;
}

/** First day of the tracker: the start of the week 52 weeks before this one, so columns are whole weeks. */
export function trackerStart(today: string, weekStart: number): string {
  return addDays(today, -((weekdayOf(today) - weekStart + 7) % 7) - 52 * 7);
}
