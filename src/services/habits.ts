import { and, asc, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "../lib/db";
import { habit, habitLog, type Habit } from "../lib/db/schema";
import { mutationIdSchema, recordOperation, replayMutation, requestHash } from "../lib/activity";
import { dateInTimezone, dateOnlySchema } from "../lib/dates";
import { AppError } from "../lib/errors";
import { addDays, changeSchedule, currentStretch, habitDays, habitStreaks, hasPast, isHabitDue, type HabitWithDays } from "../lib/habits";
import { getPreferences } from "../lib/preferences";
import { formatRecurrenceSummary, recurrenceRuleSchema } from "../lib/recurrence";

export const habitFields = {
  name: z.string().max(200).refine((v) => v.trim().length > 0, "Enter a habit name."),
  startDate: dateOnlySchema.refine((v) => v >= "2000-01-01", "Choose a date from 2000 on."),
  recurrenceRule: recurrenceRuleSchema,
};
const createSchema = z.object({ ...habitFields, mutationId: mutationIdSchema }).strict();
const updateSchema = z.object(habitFields).partial().extend({ mutationId: mutationIdSchema }).strict();
const archiveSchema = z.object({ archived: z.boolean(), mutationId: mutationIdSchema }).strict();
const logSchema = z.object({ date: dateOnlySchema, done: z.boolean() }).strict();
const overviewSchema = z.object({
  includeArchived: z.boolean().optional(), from: dateOnlySchema.optional(), to: dateOnlySchema.optional(),
}).strict();

const OVERVIEW_DAYS = 14, OVERVIEW_MAX_DAYS = 366;

/** Today in the owner's preferred timezone. */
export function habitToday(db: Pick<AppDatabase, "select">, ownerId: string, now = new Date().toISOString()) {
  return dateInTimezone(now, getPreferences(db, ownerId).timezone);
}

function fieldError(path: string, message: string) {
  return new z.ZodError([{ code: "custom", path: [path], message, input: undefined }]);
}

function assertEndDate(startDate: string, endDate: string | null | undefined) {
  if (endDate && endDate < startDate) throw fieldError("recurrenceRule", "The until date must be on or after the start date.");
}

/** Live habits with every date they were done, in list order. Archived ones keep their past days. */
export function listHabits(db: Pick<AppDatabase, "select">, ownerId: string, includeArchived = false): HabitWithDays[] {
  const rows = db.select().from(habit)
    .where(and(eq(habit.ownerId, ownerId), isNull(habit.deletedAt), includeArchived ? undefined : isNull(habit.archivedAt)))
    .orderBy(asc(habit.position), asc(habit.createdAt)).all();
  // ponytail: the whole tick history loads at once (best streak needs it); aggregate in SQL if it ever gets large.
  const dates = new Map<string, string[]>(rows.map((h) => [h.id, []]));
  for (const log of db.select({ habitId: habitLog.habitId, date: habitLog.date }).from(habitLog)
    .where(eq(habitLog.ownerId, ownerId)).orderBy(asc(habitLog.date)).all()) dates.get(log.habitId)?.push(log.date);
  return rows.map((h) => ({ ...h, doneDates: dates.get(h.id)! }));
}

/** `streakBefore` is the run up to the day before, so a tick on the day itself adds one. */
export type DueHabit = { id: string; name: string; done: boolean; streakBefore: number };

/** Habits due on one date, in list order, with whether they were done and the streak leading up to it. */
export function listDueHabits(db: Pick<AppDatabase, "select">, ownerId: string, date: string): DueHabit[] {
  return listHabits(db, ownerId).filter((h) => isHabitDue(h.schedule, date)).map((h) => ({
    id: h.id, name: h.name, done: h.doneDates.includes(date),
    streakBefore: habitStreaks([{ schedule: h.schedule, doneDates: h.doneDates.filter((d) => d < date) }], date).current,
  }));
}

/** Every habit with its schedule, streaks and the days kept and missed in a date range (default: the last 14 days). */
export function getHabitsOverview(db: Pick<AppDatabase, "select">, ownerId: string, input: unknown = {}) {
  const data = overviewSchema.parse(input);
  const today = habitToday(db, ownerId);
  const to = data.to && data.to < today ? data.to : today;
  const from = data.from ?? addDays(to, 1 - OVERVIEW_DAYS);
  if (from > to) throw fieldError("from", "The from date must be on or before the to date and today.");
  if (from <= addDays(to, -OVERVIEW_MAX_DAYS)) throw fieldError("from", `Choose a range of ${OVERVIEW_MAX_DAYS} days or less.`);
  // Archived habits count toward the combined streak, as on the Habits screen.
  const all = listHabits(db, ownerId, true);
  return {
    today, from, to,
    allHabits: habitStreaks(all, today),
    habits: all.filter((h) => data.includeArchived || !h.archivedAt).map((h) => {
      const { startDate, rule } = currentStretch(h.schedule);
      const dueToday = isHabitDue(h.schedule, today);
      const due = habitDays([h], from, to).filter((d) => d.due > 0);
      return {
        id: h.id, name: h.name, revision: h.revision, archivedAt: h.archivedAt,
        startDate, recurrenceRule: rule, scheduleSummary: formatRecurrenceSummary(rule),
        dueToday, doneToday: dueToday && h.doneDates.includes(today),
        streak: habitStreaks([h], today),
        keptDays: due.filter((d) => d.done > 0).map((d) => d.date),
        // Today is still open, so it is never missed.
        missedDays: due.filter((d) => d.done === 0 && d.date !== today).map((d) => d.date),
      };
    }),
  };
}

export function listArchivedHabits(db: Pick<AppDatabase, "select">, ownerId: string): Habit[] {
  return db.select().from(habit).where(and(eq(habit.ownerId, ownerId), isNull(habit.deletedAt), isNotNull(habit.archivedAt)))
    .orderBy(desc(habit.archivedAt), asc(habit.createdAt)).all();
}

export function getHabit(db: Pick<AppDatabase, "select">, ownerId: string, id: string): Habit {
  const result = db.select().from(habit).where(and(eq(habit.id, id), eq(habit.ownerId, ownerId), isNull(habit.deletedAt))).get();
  if (!result) throw new AppError(404, "Habit not found.");
  return result;
}

export function createHabit(db: AppDatabase, ownerId: string, input: unknown): Habit {
  const { mutationId, ...data } = createSchema.parse(input);
  assertEndDate(data.startDate, data.recurrenceRule.endDate);
  const hash = requestHash("habit-create", null, data);
  return db.transaction((tx) => {
    const previous = replayMutation(tx, ownerId, mutationId, hash);
    if (previous) return previous.result as Habit;
    const now = new Date().toISOString();
    const last = tx.select({ position: habit.position }).from(habit).where(eq(habit.ownerId, ownerId)).orderBy(desc(habit.position)).limit(1).get();
    const result = tx.insert(habit).values({
      id: crypto.randomUUID(), ownerId, name: data.name, position: (last?.position ?? -1) + 1, createdAt: now, updatedAt: now,
      schedule: changeSchedule([], { startDate: data.startDate, rule: data.recurrenceRule }, habitToday(tx, ownerId, now)),
    }).returning().get();
    recordOperation(tx, {
      ownerId, mutationId, requestHash: hash, action: "create", entityType: "habit", entityId: result.id,
      beforeState: [], afterState: [{ entityType: "habit", record: result }], result,
    });
    return result;
  }, { behavior: "immediate" });
}

/** Shared by edit and archive: replay, revision check, write and before/after history in one transaction. */
function saveHabit(
  db: AppDatabase, ownerId: string, id: string, expectedRevision: number, mutationId: string,
  action: "edit" | "archive" | "unarchive", data: unknown,
  change: (before: Habit, today: string, now: string) => Partial<Pick<Habit, "name" | "schedule" | "archivedAt">>,
): Habit {
  z.number().int().positive().parse(expectedRevision);
  const hash = requestHash(`habit-${action}`, id, { expectedRevision, data });
  return db.transaction((tx) => {
    const previous = replayMutation(tx, ownerId, mutationId, hash);
    if (previous) return previous.result as Habit;
    const before = getHabit(tx, ownerId, id);
    if (before.revision !== expectedRevision) throw new AppError(409, "Habit changed. Reload and try again.");
    const now = new Date().toISOString();
    const result = tx.update(habit).set({ ...change(before, habitToday(tx, ownerId, now), now), revision: before.revision + 1, updatedAt: now })
      .where(and(eq(habit.id, id), eq(habit.ownerId, ownerId))).returning().get()!;
    recordOperation(tx, {
      ownerId, mutationId, requestHash: hash, action, entityType: "habit", entityId: id,
      beforeState: [{ entityType: "habit", record: before }], afterState: [{ entityType: "habit", record: result }], result,
    });
    return result;
  }, { behavior: "immediate" });
}

export function updateHabit(db: AppDatabase, ownerId: string, id: string, expectedRevision: number, input: unknown): Habit {
  const { mutationId, ...data } = updateSchema.parse(input);
  return saveHabit(db, ownerId, id, expectedRevision, mutationId, "edit", data, (before, today) => {
    if (before.archivedAt) throw new AppError(409, "Restore this habit before editing it.");
    const current = currentStretch(before.schedule);
    const startDate = data.startDate ?? current.startDate, rule = data.recurrenceRule ?? current.rule;
    assertEndDate(startDate, rule.endDate);
    if (startDate !== current.startDate && startDate < today && hasPast(before.schedule, today)) {
      throw fieldError("startDate", "This habit already has past days. Choose today or later.");
    }
    return { ...(data.name !== undefined ? { name: data.name } : {}), schedule: changeSchedule(before.schedule, { startDate, rule }, today) };
  });
}

export function archiveHabit(db: AppDatabase, ownerId: string, id: string, expectedRevision: number, input: unknown): Habit {
  const { mutationId, archived } = archiveSchema.parse(input);
  return saveHabit(db, ownerId, id, expectedRevision, mutationId, archived ? "archive" : "unarchive", { archived }, (before, today, now) => {
    if (Boolean(before.archivedAt) === archived) throw new AppError(409, archived ? "This habit is already archived." : "This habit is not archived.");
    const { startDate, rule } = currentStretch(before.schedule);
    // The archived stretch is paused, so days spent in the archive are never counted as missed.
    return { archivedAt: archived ? now : null, schedule: changeSchedule(before.schedule, { startDate, rule, ...(archived ? { paused: true } : {}) }, today) };
  });
}

/** Sets one date to done or not done. Setting the same value again changes nothing, so retries are safe. */
export function setHabitDone(db: AppDatabase, ownerId: string, id: string, input: unknown) {
  const { date, done } = logSchema.parse(input);
  return db.transaction((tx) => {
    const target = getHabit(tx, ownerId, id);
    if (done) {
      if (date > habitToday(tx, ownerId)) throw new AppError(400, "You can only tick today or a past day.");
      if (!isHabitDue(target.schedule, date)) throw new AppError(400, "This habit is not scheduled on that day.");
      tx.insert(habitLog).values({ id: crypto.randomUUID(), ownerId, habitId: id, date, createdAt: new Date().toISOString() })
        .onConflictDoNothing({ target: [habitLog.habitId, habitLog.date] }).run();
    } else {
      tx.delete(habitLog).where(and(eq(habitLog.ownerId, ownerId), eq(habitLog.habitId, id), eq(habitLog.date, date))).run();
    }
    return { habitId: id, date, done };
  }, { behavior: "immediate" });
}
