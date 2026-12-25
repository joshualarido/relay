import { and, asc, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "../lib/db";
import { habit, habitLog, type Habit } from "../lib/db/schema";
import { mutationIdSchema, recordOperation, replayMutation, requestHash } from "../lib/activity";
import { dateInTimezone, dateOnlySchema } from "../lib/dates";
import { AppError } from "../lib/errors";
import { changeSchedule, currentStretch, hasPast, isHabitDue, type HabitWithDays } from "../lib/habits";
import { getPreferences } from "../lib/preferences";
import { recurrenceRuleSchema } from "../lib/recurrence";

const fields = {
  name: z.string().max(200).refine((v) => v.trim().length > 0, "Enter a habit name."),
  startDate: dateOnlySchema.refine((v) => v >= "2000-01-01", "Choose a date from 2000 on."),
  recurrenceRule: recurrenceRuleSchema,
};
const createSchema = z.object({ ...fields, mutationId: mutationIdSchema }).strict();
const updateSchema = z.object(fields).partial().extend({ mutationId: mutationIdSchema }).strict();
const archiveSchema = z.object({ archived: z.boolean(), mutationId: mutationIdSchema }).strict();
const logSchema = z.object({ date: dateOnlySchema, done: z.boolean() }).strict();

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

export type DueHabit = { id: string; name: string; done: boolean };

/** Habits due on one date, in list order, with whether they were done. */
export function listDueHabits(db: Pick<AppDatabase, "select">, ownerId: string, date: string): DueHabit[] {
  const done = new Set(db.select({ habitId: habitLog.habitId }).from(habitLog)
    .where(and(eq(habitLog.ownerId, ownerId), eq(habitLog.date, date))).all().map((l) => l.habitId));
  return db.select().from(habit).where(and(eq(habit.ownerId, ownerId), isNull(habit.deletedAt), isNull(habit.archivedAt)))
    .orderBy(asc(habit.position), asc(habit.createdAt)).all()
    .filter((h) => isHabitDue(h.schedule, date))
    .map((h) => ({ id: h.id, name: h.name, done: done.has(h.id) }));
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
