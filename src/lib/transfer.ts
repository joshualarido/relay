import { eq, isNull, and } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "./db";
import { activity, checkIn, dayWorkingHoursOverride, dependency, event, habit, habitLog, preferences, project, task } from "./db/schema";
import { dateOnlySchema } from "./dates";
import { AppError } from "./errors";
import { recurrenceRuleSchema } from "./recurrence";

// Moves one owner's workspace between Relay instances. History (activity) and
// soft-deleted records stay behind: Undo/Restore only make sense where they happened.
export const TRANSFER_FORMAT = "relay-export";
export const TRANSFER_VERSION = 1;

type Row = Record<string, unknown>;
const omit = <T extends object, K extends keyof T>(row: T, key: K) => {
  const copy = { ...row };
  delete copy[key];
  return copy as Omit<T, K>;
};
export type WorkspaceExport = {
  format: typeof TRANSFER_FORMAT;
  version: typeof TRANSFER_VERSION;
  exportedAt: string;
  preferences: Row | null;
  workingHourOverrides: Row[];
  projects: Row[];
  tasks: Row[];
  events: Row[];
  checkIns: Row[];
  dependencies: Row[];
  habits: Row[];
  habitLogs: Row[];
};

export function exportWorkspace(db: AppDatabase, ownerId: string): WorkspaceExport {
  const live = <T extends { deletionOperationId: string | null }>(rows: T[]) =>
    rows.map((r) => ({ ...omit(r as T & { ownerId: string }, "ownerId"), deletionOperationId: null }));
  const projects = live(db.select().from(project).where(and(eq(project.ownerId, ownerId), isNull(project.deletedAt))).all());
  const projectIds = new Set(projects.map((p) => p.id));
  const tasks = live(db.select().from(task).where(and(eq(task.ownerId, ownerId), isNull(task.deletedAt))).all())
    .map((t) => ({ ...t, projectId: t.projectId && projectIds.has(t.projectId) ? t.projectId : null }));
  const taskIds = new Set(tasks.map((t) => t.id));
  const keepRefs = <T extends { projectId: string | null; taskId: string | null }>(r: T) => ({
    ...r,
    projectId: r.projectId && projectIds.has(r.projectId) ? r.projectId : null,
    taskId: r.taskId && taskIds.has(r.taskId) ? r.taskId : null,
  });
  const habits = live(db.select().from(habit).where(and(eq(habit.ownerId, ownerId), isNull(habit.deletedAt))).all());
  const habitIds = new Set(habits.map((h) => h.id));
  const prefs = db.select().from(preferences).where(eq(preferences.userId, ownerId)).get();
  return {
    format: TRANSFER_FORMAT,
    version: TRANSFER_VERSION,
    exportedAt: new Date().toISOString(),
    preferences: prefs ? omit(prefs, "userId") : null,
    workingHourOverrides: db.select().from(dayWorkingHoursOverride).where(eq(dayWorkingHoursOverride.ownerId, ownerId)).all()
      .map((r) => omit(r, "ownerId")),
    projects,
    tasks,
    events: live(db.select().from(event).where(and(eq(event.ownerId, ownerId), isNull(event.deletedAt))).all()).map(keepRefs),
    checkIns: live(db.select().from(checkIn).where(and(eq(checkIn.ownerId, ownerId), isNull(checkIn.deletedAt))).all()).map(keepRefs),
    dependencies: live(db.select().from(dependency).where(and(eq(dependency.ownerId, ownerId), isNull(dependency.deletedAt))).all())
      .filter((d) => taskIds.has(d.taskId) && taskIds.has(d.prerequisiteId)),
    habits,
    habitLogs: db.select().from(habitLog).where(eq(habitLog.ownerId, ownerId)).all()
      .filter((l) => habitIds.has(l.habitId)).map((l) => omit(l, "ownerId")),
  };
}

const rows = z.array(z.object({ id: z.string().min(1) }).passthrough());
const habitRows = z.array(z.object({
  id: z.string().min(1),
  schedule: z.array(z.object({
    from: dateOnlySchema, startDate: dateOnlySchema, rule: recurrenceRuleSchema, paused: z.literal(true).optional(),
  }).strict()).min(1),
}).passthrough());
const habitLogRows = z.array(z.object({ id: z.string().min(1), habitId: z.string(), date: dateOnlySchema }).passthrough());
const importSchema = z.object({
  format: z.literal(TRANSFER_FORMAT),
  version: z.literal(TRANSFER_VERSION),
  preferences: z.object({}).passthrough().nullable(),
  workingHourOverrides: rows,
  projects: rows,
  tasks: rows,
  events: rows,
  checkIns: rows,
  dependencies: rows,
  // Files exported before habits existed have neither key.
  habits: habitRows.default([]),
  habitLogs: habitLogRows.default([]),
}).passthrough();

export type ImportSummary = { projects: number; tasks: number; events: number; habits: number };

/** Replaces the owner's whole workspace with the file's contents, atomically. */
export function importWorkspace(db: AppDatabase, ownerId: string, input: unknown): ImportSummary {
  const parsed = importSchema.safeParse(input);
  if (!parsed.success) throw new AppError(400, "This is not a Relay export file, or it was made by an unsupported version.");
  const data = parsed.data;

  // Every reference must point inside the file, so an import can never attach to another owner's records.
  const projectIds = new Set(data.projects.map((p) => p.id));
  const taskIds = new Set(data.tasks.map((t) => t.id));
  const habitIds = new Set(data.habits.map((h) => h.id));
  const inside = (ids: Set<string>, value: unknown) => value == null || (typeof value === "string" && ids.has(value));
  const badRef = [...data.tasks, ...data.events, ...data.checkIns].some((r) => !inside(projectIds, r.projectId))
    || [...data.events, ...data.checkIns].some((r) => !inside(taskIds, r.taskId))
    || data.dependencies.some((d) => !inside(taskIds, d.taskId) || !inside(taskIds, d.prerequisiteId))
    || data.habitLogs.some((l) => !habitIds.has(l.habitId));
  if (badRef) throw new AppError(400, "The export file references records it does not contain.");

  const owned = (r: Row) => ({ ...r, ownerId, deletionOperationId: null });
  try {
    db.transaction((tx) => {
      for (const table of [activity, habitLog, habit, dependency, checkIn, event, task, project, dayWorkingHoursOverride]) {
        tx.delete(table).where(eq(table.ownerId, ownerId)).run();
      }
      tx.delete(preferences).where(eq(preferences.userId, ownerId)).run();
      for (const r of data.projects) tx.insert(project).values(owned(r) as typeof project.$inferInsert).run();
      for (const r of data.tasks) tx.insert(task).values(owned(r) as typeof task.$inferInsert).run();
      for (const r of data.events) tx.insert(event).values(owned(r) as typeof event.$inferInsert).run();
      for (const r of data.checkIns) tx.insert(checkIn).values(owned(r) as typeof checkIn.$inferInsert).run();
      for (const r of data.dependencies) tx.insert(dependency).values(owned(r) as typeof dependency.$inferInsert).run();
      for (const r of data.habits) tx.insert(habit).values(owned(r) as typeof habit.$inferInsert).run();
      for (const r of data.habitLogs) tx.insert(habitLog).values({ ...r, ownerId } as typeof habitLog.$inferInsert).run();
      for (const r of data.workingHourOverrides) {
        tx.insert(dayWorkingHoursOverride).values({ ...r, ownerId } as typeof dayWorkingHoursOverride.$inferInsert).run();
      }
      if (data.preferences) tx.insert(preferences).values({ ...data.preferences, userId: ownerId } as typeof preferences.$inferInsert).run();
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    const failure = error as { code?: string; cause?: { code?: string } };
    const code = failure.code ?? failure.cause?.code ?? "";
    if (code.startsWith("SQLITE_CONSTRAINT")) {
      throw new AppError(409, "The file could not be imported because its records conflict with data already on this server. Nothing was changed.");
    }
    throw error;
  }
  return { projects: data.projects.length, tasks: data.tasks.length, events: data.events.length, habits: data.habits.length };
}
