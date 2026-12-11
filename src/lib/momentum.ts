import { Temporal } from "temporal-polyfill";
import type { Event, Project, Task } from "./db/schema";
import { isLive } from "./live-tasks";
import { dateInTimezone } from "./dates";
import {
  DEFAULT_WORKING_HOURS,
  isDayBlocked,
  resolveDayWorkingWindow,
  type DayWorkingWindow,
  type WeeklyWorkingHours,
} from "./capacity";

export type MomentumWindow = 7 | 30 | 90 | 365;
export type MomentumStatus = "On track" | "Building" | "Light" | "Quiet";

export type DailyBar = {
  date: string;
  label: string;
  count: number;
};

export type ActiveProjectMomentum = {
  id: string;
  name: string;
  done: number;
  total: number;
  completedInWindow: number;
};

export type MomentumReport = {
  windowDays: MomentumWindow;
  score: number;
  status: MomentumStatus;
  completedCount: number;
  deltaCompleted: number;
  activeDays: number;
  followThroughPct: number | null;
  dailyBars: DailyBar[];
  activeProjects: ActiveProjectMomentum[];
  /** Consecutive working days with a completion, up to today. Rest days don't break it. */
  streakDays: number;
  /** Consecutive idle working days ending yesterday. */
  breakDays: number;
  /** Scheduled tasks still undone whose day passed within the last 7 days. */
  missedTasks: number;
};

/** Tuning for the running momentum value. Change these to tweak how momentum feels. */
export const MOMENTUM_TUNING = {
  /** Days simulated before today, starting from 0. */
  historyDays: 60,
  /** Working day that is not idle: m += growBase + growRate·m + min(extraMax, extraPerCompletion·(completed − 1)). */
  growBase: 8,
  growRate: 0.15,
  extraPerCompletion: 2,
  extraMax: 6,
  /** Idle working day: m *= idleDecay. */
  idleDecay: 0.55,
  /** Rest day (working hours off, or blocked by an all-day event): m *= restDecay. */
  restDecay: 0.97,
  /** Each scheduled task whose day passed undone: m -= missPenalty, at most missPenaltyMax per day. */
  missPenalty: 6,
  missPenaltyMax: 24,
} as const;

export type MomentumDayKind = "work" | "idle" | "rest" | "today";
export type MomentumDay = { kind: MomentumDayKind; completed: number; missed: number };

export type MomentumContext = {
  workingHours?: WeeklyWorkingHours;
  workingHoursOverrides?: Record<string, DayWorkingWindow>;
  events?: readonly Event[];
};

/** Idle = completed fewer than half of the day's scheduled tasks; with nothing scheduled, idle when nothing was completed. */
export function isIdleDay(scheduled: number, completed: number): boolean {
  return scheduled === 0 ? completed === 0 : completed < Math.ceil(scheduled / 2);
}

/** Apply one day to the running momentum value (0–100). */
export function stepMomentum(m: number, day: MomentumDay, t = MOMENTUM_TUNING): number {
  let next = m;
  if (day.kind === "work") {
    next += t.growBase + t.growRate * m + Math.min(t.extraMax, t.extraPerCompletion * Math.max(0, day.completed - 1));
  } else if (day.kind === "idle") {
    next *= t.idleDecay;
  } else if (day.kind === "rest") {
    next *= t.restDecay;
  }
  if (day.kind !== "today") next -= Math.min(t.missPenaltyMax, t.missPenalty * day.missed);
  return Math.max(0, Math.min(100, next));
}

export function simulateMomentum(days: readonly MomentumDay[], start = 0): number {
  return days.reduce((m, day) => stepMomentum(m, day), start);
}

export function momentumStatus(score: number): MomentumStatus {
  return score >= 75 ? "On track" : score >= 50 ? "Building" : score >= 25 ? "Light" : "Quiet";
}

const shortDayFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });
const shortDateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * Momentum only ever adds: archiving never lowers it. A completed task keeps counting even after it is
 * archived; an archived task that was never done counts for nothing (not scheduled, not missed, not idle).
 */
function countsForMomentum(t: Pick<Task, "deletedAt" | "archivedAt" | "status">) {
  return !t.deletedAt && (!t.archivedAt || t.status === "Done");
}

export function computeMomentum(
  tasks: readonly Task[],
  projects: readonly Project[],
  timezone: string,
  windowDays: MomentumWindow = 7,
  now = new Date().toISOString(),
  context: MomentumContext = {},
): MomentumReport {
  const todayDate = Temporal.Instant.from(now).toZonedDateTimeISO(timezone).toPlainDate();
  const windowStart = todayDate.subtract({ days: windowDays - 1 });
  const prevStart = windowStart.subtract({ days: windowDays });
  const windowStartStr = windowStart.toString();
  const prevStartStr = prevStart.toString();
  const todayStr = todayDate.toString();

  // Map completed dates per day
  const countsByDate = new Map<string, number>();
  let completedCount = 0;
  let prevCompletedCount = 0;
  let scheduledInWindow = 0;
  let scheduledCompletedInWindow = 0;

  for (const t of tasks) {
    if (!countsForMomentum(t)) continue;

    if (t.status === "Done" && t.completedAt) {
      const doneDay = dateInTimezone(t.completedAt, timezone);
      if (doneDay >= windowStartStr && doneDay <= todayStr) {
        completedCount++;
        countsByDate.set(doneDay, (countsByDate.get(doneDay) ?? 0) + 1);
      } else if (doneDay >= prevStartStr && doneDay < windowStartStr) {
        prevCompletedCount++;
      }
    }

    const scheduledDay = t.executionDate
      ?? (t.startAt
        ? t.allDay
          ? t.startAt
          : dateInTimezone(t.startAt, timezone)
        : t.dueDate ?? (t.dueAt ? dateInTimezone(t.dueAt, timezone) : null));

    if (scheduledDay && scheduledDay >= windowStartStr && scheduledDay <= todayStr) {
      scheduledInWindow++;
      if (t.status === "Done") scheduledCompletedInWindow++;
    }
  }

  const dailyBars: DailyBar[] = [];
  for (let i = 0; i < windowDays; i++) {
    const d = windowStart.add({ days: i });
    const iso = d.toString();
    const label =
      windowDays === 7
        ? shortDayFmt.format(new Date(`${iso}T12:00:00Z`))
        : shortDateFmt.format(new Date(`${iso}T12:00:00Z`));
    dailyBars.push({ date: iso, label, count: countsByDate.get(iso) ?? 0 });
  }

  const activeDays = dailyBars.filter((b) => b.count > 0).length;

  // Follow-through: % of scheduled/due items in window completed (shown as a count, not scored).
  const followThroughPct =
    scheduledInWindow > 0 ? Math.round((scheduledCompletedInWindow / scheduledInWindow) * 100) : null;

  const days = momentumDays(tasks, timezone, todayDate, context);
  const score = Math.round(simulateMomentum(days.map((d) => d.day)));
  const status = momentumStatus(score);

  // Streak: walk back from today; today only adds, rest days are skipped, a working day with no completion ends it.
  let streakDays = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    const { day } = days[i];
    if (day.kind === "today") { if (day.completed > 0) streakDays++; continue; }
    if (day.kind === "rest") continue;
    if (day.completed === 0) break;
    streakDays++;
  }
  let breakDays = 0;
  for (let i = days.length - 2; i >= 0; i--) {
    const { kind } = days[i].day;
    if (kind === "rest") continue;
    if (kind !== "idle") break;
    breakDays++;
  }
  const missedTasks = days.slice(-8, -1).reduce((sum, d) => sum + d.day.missed, 0);

  const activeProjects: ActiveProjectMomentum[] = projects
    .filter((p) => !p.deletedAt && !p.archivedAt && p.status === "Active")
    .map((p) => {
      const pTasks = tasks.filter((t) => isLive(t) && t.projectId === p.id);
      const done = pTasks.filter((t) => t.status === "Done").length;
      const completedInWindow = pTasks.filter((t) => {
        if (t.status !== "Done" || !t.completedAt) return false;
        const d = dateInTimezone(t.completedAt, timezone);
        return d >= windowStartStr && d <= todayStr;
      }).length;
      return { id: p.id, name: p.name, done, total: pTasks.length, completedInWindow };
    })
    .slice(0, 5);

  return {
    windowDays,
    score,
    status,
    completedCount,
    deltaCompleted: completedCount - prevCompletedCount,
    activeDays,
    followThroughPct,
    dailyBars,
    activeProjects,
    streakDays,
    breakDays,
    missedTasks,
  };
}

/** Classify each day from `historyDays` ago up to today (last entry). */
function momentumDays(
  tasks: readonly Task[],
  timezone: string,
  todayDate: Temporal.PlainDate,
  { workingHours = DEFAULT_WORKING_HOURS, workingHoursOverrides = {}, events = [] }: MomentumContext,
): Array<{ date: string; day: MomentumDay }> {
  const completedByDate = new Map<string, number>();
  const scheduledByDate = new Map<string, number>();
  const missedByDate = new Map<string, number>();
  // Days before the first task existed are not idle; the workspace simply wasn't in use yet.
  let firstDay: string | null = null;
  for (const t of tasks) {
    if (!countsForMomentum(t)) continue;
    for (const day of [dateInTimezone(t.createdAt, timezone), t.executionDate, t.completedAt && dateInTimezone(t.completedAt, timezone)]) {
      if (day && (!firstDay || day < firstDay)) firstDay = day;
    }
    if (t.status === "Done" && t.completedAt) {
      const d = dateInTimezone(t.completedAt, timezone);
      completedByDate.set(d, (completedByDate.get(d) ?? 0) + 1);
    }
    if (t.executionDate) {
      scheduledByDate.set(t.executionDate, (scheduledByDate.get(t.executionDate) ?? 0) + 1);
      if (t.status !== "Done") missedByDate.set(t.executionDate, (missedByDate.get(t.executionDate) ?? 0) + 1);
    }
  }

  const out: Array<{ date: string; day: MomentumDay }> = [];
  for (let i: number = MOMENTUM_TUNING.historyDays; i >= 0; i--) {
    const date = todayDate.subtract({ days: i }).toString();
    if (i > 0 && (!firstDay || date < firstDay)) continue;
    const completed = completedByDate.get(date) ?? 0;
    const scheduled = scheduledByDate.get(date) ?? 0;
    const window = resolveDayWorkingWindow(date, workingHours, workingHoursOverrides[date]);
    const rest = !window.enabled || isDayBlocked(date, events, timezone);
    if (i === 0) {
      // Today never costs anything until it ends; it only counts once it would not be idle.
      const kind = !rest && !isIdleDay(scheduled, completed) ? "work" : "today";
      out.push({ date, day: { kind, completed, missed: 0 } });
      continue;
    }
    const kind = rest ? "rest" : isIdleDay(scheduled, completed) ? "idle" : "work";
    out.push({ date, day: { kind, completed, missed: missedByDate.get(date) ?? 0 } });
  }
  return out;
}

/** Contribution-grid intensity 0–4 (0 = none), relative to the busiest day in view. */
export function contributionLevel(count: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0 || max <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil((count / max) * 4))) as 1 | 2 | 3 | 4;
}

/**
 * Rows for a contribution grid that fills its box with no blank cells: a divisor of the day count,
 * chosen so the columns stay roughly as wide as the rows are tall (30 → 3×10, 90 → 6×15, 365 → 5×73).
 */
export function contributionRows(dayCount: number): number {
  const target = dayCount <= 31 ? 3 : dayCount <= 100 ? 6 : 5;
  for (let delta = 0; delta < dayCount; delta++) {
    for (const rows of [target - delta, target + delta]) if (rows >= 1 && dayCount % rows === 0) return rows;
  }
  return 1;
}

/** The minute count of a working window that has passed at `nowMinutes` (clock minutes), as a 0–1 share. */
export function elapsedShare(startMinutes: number, endMinutes: number, nowMinutes: number): number {
  if (endMinutes <= startMinutes) return 0;
  return Math.max(0, Math.min(1, (nowMinutes - startMinutes) / (endMinutes - startMinutes)));
}
