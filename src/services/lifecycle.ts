import { and, desc, eq, isNull, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "../lib/db";
import { activity, checkIn, dependency, event, habit, habitLog, project, task, type Snapshot } from "../lib/db/schema";
import { normalizeSnapshot } from "../lib/legacy";
import { AppError } from "../lib/errors";
import { dateInTimezone } from "../lib/dates";
import { getPreferences } from "../lib/preferences";
import { mutationIdSchema, recordOperation, replayMutation, requestHash } from "../lib/activity";
import { assertNoCycle } from "../lib/dependencies";

export const deletionPreviewSchema = z.object({
  entityType: z.enum(["project", "task", "event", "habit"]),
  id: z.string().min(1),
  records: z.array(z.object({
    entityType: z.enum(["project", "task", "event", "habit", "check-in", "dependency"]),
    id: z.string(),
    revision: z.number().int().positive(),
    label: z.string(),
  }).strict()),
}).strict();

export type DeletionPreview = z.infer<typeof deletionPreviewSchema>;

export function previewDeletion(
  db: Pick<AppDatabase, "select">,
  ownerId: string,
  entityType: DeletionPreview["entityType"],
  id: string,
): DeletionPreview {
  if (entityType === "event") {
    const e = db.select().from(event).where(and(eq(event.id, id), eq(event.ownerId, ownerId), isNull(event.deletedAt))).get();
    if (!e) throw new AppError(404, "Event not found.");
    if (e.recurrenceRule && e.recurrenceSeriesId) {
      const overrides = db.select().from(event).where(
        and(eq(event.ownerId, ownerId), eq(event.recurrenceSeriesId, e.recurrenceSeriesId), isNull(event.deletedAt)),
      ).all().filter((o) => o.id !== e.id).sort((a, b) => a.id.localeCompare(b.id));
      return {
        entityType,
        id,
        records: [
          { entityType, id, revision: e.revision, label: e.title },
          ...overrides.map((o) => ({ entityType: "event" as const, id: o.id, revision: o.revision, label: o.title })),
        ],
      };
    }
    return { entityType, id, records: [{ entityType, id, revision: e.revision, label: e.title }] };
  }
  if (entityType === "habit") {
    const h = db.select().from(habit).where(and(eq(habit.id, id), eq(habit.ownerId, ownerId), isNull(habit.deletedAt))).get();
    if (!h) throw new AppError(404, "Habit not found.");
    return { entityType, id, records: [{ entityType, id, revision: h.revision, label: h.name }] };
  }
  let records: DeletionPreview["records"];
  if (entityType === "task") {
    const t = db.select().from(task).where(and(eq(task.id, id), eq(task.ownerId, ownerId), isNull(task.deletedAt))).get();
    if (!t) throw new AppError(404, "Task not found.");
    records = [{ entityType, id, revision: t.revision, label: t.title }];
  } else {
    const p = db.select().from(project).where(and(eq(project.id, id), eq(project.ownerId, ownerId), isNull(project.deletedAt))).get();
    if (!p) throw new AppError(404, "Project not found.");
    const children = db.select().from(task).where(and(eq(task.projectId, id), eq(task.ownerId, ownerId), isNull(task.deletedAt))).all();
    records = [
      { entityType: "project", id, revision: p.revision, label: p.name },
      ...children.sort((a, b) => a.id.localeCompare(b.id)).map((t) => ({ entityType: "task" as const, id: t.id, revision: t.revision, label: t.title })),
    ];
  }
  const taskIds = new Set(records.filter((r) => r.entityType === "task").map((r) => r.id));
  const children = db.select().from(event).where(and(eq(event.ownerId, ownerId), isNull(event.deletedAt))).all()
    .filter((e) => (entityType === "project" && e.projectId === id) || (e.taskId && taskIds.has(e.taskId)));
  records.push(...children.sort((a, b) => a.id.localeCompare(b.id)).map((e) => ({ entityType: "event" as const, id: e.id, revision: e.revision, label: e.title })));
  const checkins = db.select().from(checkIn).where(and(eq(checkIn.ownerId, ownerId), isNull(checkIn.deletedAt))).all()
    .filter((c) => (entityType === "project" && c.projectId === id) || (c.taskId && taskIds.has(c.taskId)));
  records.push(...checkins.sort((a, b) => a.id.localeCompare(b.id)).map((c) => ({ entityType: "check-in" as const, id: c.id, revision: c.revision, label: c.content })));
  const edges = db.select().from(dependency).where(and(eq(dependency.ownerId, ownerId), isNull(dependency.deletedAt))).all()
    .filter((d) => taskIds.has(d.taskId) || taskIds.has(d.prerequisiteId));
  records.push(...edges.sort((a, b) => a.id.localeCompare(b.id)).map((d) => ({ entityType: "dependency" as const, id: d.id, revision: d.revision, label: "Task dependency reference" })));
  return { entityType, id, records };
}

export function applyDeletionInTx(
  tx: Pick<AppDatabase, "select" | "update">,
  ownerId: string,
  preview: DeletionPreview,
  operationId: string,
  now: string,
): { beforeState: Snapshot[]; afterState: Snapshot[] } {
  const current = previewDeletion(tx, ownerId, preview.entityType, preview.id);
  if (JSON.stringify(current) !== JSON.stringify(preview)) {
    throw new AppError(409, "Affected records changed. Review a new deletion preview.");
  }
  const beforeState: Snapshot[] = [];
  const afterState: Snapshot[] = [];
  for (const record of current.records) {
    const data = { deletedAt: now, deletionOperationId: operationId, revision: record.revision + 1, updatedAt: now };
    if (record.entityType === "project") {
      const before = tx.select().from(project).where(and(eq(project.id, record.id), eq(project.ownerId, ownerId))).get()!;
      beforeState.push({ entityType: "project", record: before });
      afterState.push({ entityType: "project", record: tx.update(project).set(data).where(eq(project.id, record.id)).returning().get()! });
    } else if (record.entityType === "task") {
      const before = tx.select().from(task).where(and(eq(task.id, record.id), eq(task.ownerId, ownerId))).get()!;
      beforeState.push({ entityType: "task", record: before });
      afterState.push({ entityType: "task", record: tx.update(task).set(data).where(eq(task.id, record.id)).returning().get()! });
    } else if (record.entityType === "event") {
      const before = tx.select().from(event).where(and(eq(event.id, record.id), eq(event.ownerId, ownerId))).get()!;
      beforeState.push({ entityType: "event", record: before });
      afterState.push({ entityType: "event", record: tx.update(event).set(data).where(eq(event.id, record.id)).returning().get()! });
    } else if (record.entityType === "habit") {
      // Its ticks stay in place, so Undo brings the habit back with its history.
      const before = tx.select().from(habit).where(and(eq(habit.id, record.id), eq(habit.ownerId, ownerId))).get()!;
      beforeState.push({ entityType: "habit", record: before });
      afterState.push({ entityType: "habit", record: tx.update(habit).set(data).where(eq(habit.id, record.id)).returning().get()! });
    } else if (record.entityType === "check-in") {
      const before = tx.select().from(checkIn).where(and(eq(checkIn.id, record.id), eq(checkIn.ownerId, ownerId))).get()!;
      beforeState.push({ entityType: "check-in", record: before });
      afterState.push({ entityType: "check-in", record: tx.update(checkIn).set(data).where(eq(checkIn.id, record.id)).returning().get()! });
    } else {
      const before = tx.select().from(dependency).where(and(eq(dependency.id, record.id), eq(dependency.ownerId, ownerId))).get()!;
      beforeState.push({ entityType: "dependency", record: before });
      afterState.push({ entityType: "dependency", record: tx.update(dependency).set(data).where(eq(dependency.id, record.id)).returning().get()! });
    }
  }
  return { beforeState, afterState };
}

export function confirmDeletion(db: AppDatabase, ownerId: string, input: unknown) {
  const { mutationId, ...preview } = deletionPreviewSchema.extend({ mutationId: mutationIdSchema }).parse(input);
  const hash = requestHash("soft-delete", preview.id, preview);
  return db.transaction((tx) => {
    const previous = replayMutation(tx, ownerId, mutationId, hash);
    if (previous) return previous.result as { operationId: string };
    const operationId = crypto.randomUUID();
    const now = new Date().toISOString();
    const { beforeState, afterState } = applyDeletionInTx(tx, ownerId, preview, operationId, now);
    const result = { operationId };
    recordOperation(tx, {
      id: operationId, ownerId, mutationId, requestHash: hash, action: "soft-delete", entityType: preview.entityType, entityId: preview.id,
      beforeState, afterState, result,
    });
    return result;
  }, { behavior: "immediate" });
}

const tables = { project, task, event, habit, "check-in": checkIn, dependency };
const snapshotKey = (s: Snapshot) => `${s.entityType}:${s.record.id}`;
const snapshotValuesEqual = (a: unknown, b: unknown) =>
  a === b || (typeof a === "object" && typeof b === "object" && a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));

function recoverOperation(db: AppDatabase, ownerId: string, operationId: string, input: unknown, restore: boolean) {
  const { mutationId } = z.object({ mutationId: mutationIdSchema }).strict().parse(input);
  z.string().min(1).parse(operationId);
  const action = restore ? "restore" : "undo";
  const hash = requestHash(action, operationId, {});
  return db.transaction((tx) => {
    const replay = replayMutation(tx, ownerId, mutationId, hash);
    if (replay) return replay.result as { operationId: string };
    const stored = tx.select().from(activity).where(and(eq(activity.id, operationId), eq(activity.ownerId, ownerId))).get();
    // Pre-v3 snapshots may hold legacy statuses; normalize once so comparisons and re-applied states use v3 values.
    const original = stored && { ...stored, beforeState: stored.beforeState.map(normalizeSnapshot), afterState: stored.afterState.map(normalizeSnapshot) };
    if (!original) throw new AppError(404, "Operation not found.");
    if (original.undoneAt) throw new AppError(409, "This operation was already undone or restored.");
    const deletion = original.beforeState.length > 0 && original.beforeState.every((s) => !s.record.deletedAt) &&
      original.afterState.every((s) => Boolean(s.record.deletedAt));
    if (restore ? !deletion : ["undo", "restore"].includes(original.action)) {
      throw new AppError(409, "This recovery operation is not supported. Use a deletion's Restore action where available.");
    }
    for (const expected of original.afterState) {
      const table = tables[expected.entityType];
      const current = tx.select().from(table).where(and(eq(table.id, expected.record.id), eq(table.ownerId, ownerId))).get();
      if (!current || Object.entries(expected.record).some(([key, value]) => !snapshotValuesEqual(current[key as keyof typeof current], value))) {
        throw new AppError(409, "Affected records changed. Recovery would overwrite later work; nothing was changed.");
      }
    }
    const now = new Date().toISOString();
    const timezone = getPreferences(tx, ownerId).timezone;
    // A habit's schedule change may only be undone the day it was made; later it would rewrite days already lived under it.
    if (dateInTimezone(original.createdAt, timezone) !== dateInTimezone(now, timezone) && original.beforeState.some((s) => {
      const after = original.afterState.find((a) => snapshotKey(a) === snapshotKey(s));
      return s.entityType === "habit" && after?.entityType === "habit" && !snapshotValuesEqual(s.record.schedule, after.record.schedule);
    })) throw new AppError(409, "This change already applies to past days. Edit or restore the habit instead.");
    const id = crypto.randomUUID();
    const beforeKeys = new Set(original.beforeState.map(snapshotKey));
    const createdSnapshots = original.afterState.filter((s) => !beforeKeys.has(snapshotKey(s)));
    const createdKeys = new Set(createdSnapshots.map(snapshotKey));

    for (const s of createdSnapshots) {
      if (s.record.deletedAt) continue;
      const related = s.entityType === "project"
        ? (
            tx.select({ id: task.id }).from(task).where(and(eq(task.ownerId, ownerId), eq(task.projectId, s.record.id))).all()
              .some((r) => !createdKeys.has(`task:${r.id}`)) ||
            tx.select({ id: event.id }).from(event).where(and(eq(event.ownerId, ownerId), eq(event.projectId, s.record.id))).all()
              .some((r) => !createdKeys.has(`event:${r.id}`)) ||
            tx.select({ id: checkIn.id }).from(checkIn).where(and(eq(checkIn.ownerId, ownerId), eq(checkIn.projectId, s.record.id))).all()
              .some((r) => !createdKeys.has(`check-in:${r.id}`))
          )
        : s.entityType === "habit"
        ? Boolean(tx.select({ id: habitLog.id }).from(habitLog).where(and(eq(habitLog.ownerId, ownerId), eq(habitLog.habitId, s.record.id))).limit(1).get())
        : s.entityType === "task" && (
            tx.select({ id: event.id }).from(event).where(and(eq(event.ownerId, ownerId), eq(event.taskId, s.record.id))).all()
              .some((r) => !createdKeys.has(`event:${r.id}`)) ||
            tx.select({ id: checkIn.id }).from(checkIn).where(and(eq(checkIn.ownerId, ownerId), eq(checkIn.taskId, s.record.id))).all()
              .some((r) => !createdKeys.has(`check-in:${r.id}`)) ||
            tx.select().from(dependency).where(eq(dependency.ownerId, ownerId)).all()
              .some((d) => !createdKeys.has(`dependency:${d.id}`) && (d.taskId === s.record.id || d.prerequisiteId === s.record.id))
          );
      if (related) {
        throw new AppError(409, "Later dependent records exist, including recoverable children. Use the normal previewed deletion instead.");
      }
    }

    const restoredStates = original.beforeState.map((s): Snapshot => {
      const current = original.afterState.find((a) => snapshotKey(a) === snapshotKey(s))!;
      return {
        ...s,
        record: {
          ...s.record,
          revision: current.record.revision + 1,
          updatedAt: now,
        },
      } as Snapshot;
    });

    const softDeletedCreatedStates = createdSnapshots.map((s): Snapshot => ({
      ...s,
      record: {
        ...s.record,
        revision: s.record.revision + 1,
        updatedAt: now,
        deletedAt: now,
        deletionOperationId: id,
      },
    } as Snapshot));

    const afterState: Snapshot[] = [...restoredStates, ...softDeletedCreatedStates];

    // Validate the resulting graph before writing, including parents restored in this operation.
    const proposed = new Map(afterState.map((s) => [snapshotKey(s), s.record]));
    function parent(kind: "project" | "task", parentId: string) {
      const table = tables[kind];
      const value = proposed.get(`${kind}:${parentId}`) ??
        tx.select().from(table).where(and(eq(table.id, parentId), eq(table.ownerId, ownerId))).get();
      if (!value || value.ownerId !== ownerId || value.deletedAt) {
        throw new AppError(409, "A required parent is no longer available. Restore its deletion first.");
      }
    }
    for (const s of afterState) {
      if (s.record.deletedAt) continue;
      if ("projectId" in s.record && s.record.projectId) parent("project", s.record.projectId);
      if ("taskId" in s.record && s.record.taskId) parent("task", s.record.taskId);
      if (s.entityType === "dependency") parent("task", s.record.prerequisiteId);
    }
    if (afterState.some((s) => s.entityType === "dependency")) {
      const edges = tx.select().from(dependency).where(eq(dependency.ownerId, ownerId)).all()
        .filter((d) => !proposed.has(`dependency:${d.id}`));
      edges.push(...afterState.flatMap((s) => s.entityType === "dependency" ? [s.record] : []));
      const live = edges.filter((d) => !d.deletedAt);
      const pairs = new Set<string>();
      for (const d of live) {
        const pair = JSON.stringify([d.taskId, d.prerequisiteId]);
        if (pairs.has(pair)) throw new AppError(409, "A matching dependency exists. Recovery would duplicate it.");
        pairs.add(pair);
      }
      assertNoCycle(live);
    }
    for (const s of afterState) {
      const table = tables[s.entityType];
      tx.update(table).set(s.record).where(and(eq(table.id, s.record.id), eq(table.ownerId, ownerId))).run();
    }
    tx.update(activity).set({ undoneAt: now }).where(and(eq(activity.id, operationId), eq(activity.ownerId, ownerId))).run();
    const result = { operationId: id };
    recordOperation(tx, {
      id, ownerId, mutationId, requestHash: hash, action, entityType: original.entityType, entityId: original.entityId,
      beforeState: original.afterState, afterState, result,
    });
    return result;
  }, { behavior: "immediate" });
}

export function undoOperation(db: AppDatabase, ownerId: string, operationId: string, input: unknown) {
  return recoverOperation(db, ownerId, operationId, input, false);
}

export function restoreDeletion(db: AppDatabase, ownerId: string, operationId: string, input: unknown) {
  return recoverOperation(db, ownerId, operationId, input, true);
}

export const undoLastActionSchema = z.object({
  operationId: z.string().min(1).optional(),
  mutationId: mutationIdSchema.optional(),
}).strict();

export type UndoLastActionResult = {
  operationId: string;
  undoneOperationId: string;
  undoneAction: string;
  entityType: string;
  entityId: string;
};

export function undoLastAction(db: AppDatabase, ownerId: string, input: unknown = {}): UndoLastActionResult {
  const data = undoLastActionSchema.parse(input);
  const mutationId = data.mutationId ?? crypto.randomUUID();
  const target = data.operationId
    ? db.select().from(activity)
      .where(and(eq(activity.id, data.operationId), eq(activity.ownerId, ownerId)))
      .get()
    : db.select().from(activity)
      .where(and(
        eq(activity.ownerId, ownerId),
        isNull(activity.undoneAt),
        notInArray(activity.action, ["undo", "restore"]),
      ))
      .orderBy(desc(activity.createdAt), desc(sql`rowid`))
      .limit(1)
      .get();

  if (!target) {
    throw new AppError(404, data.operationId ? "Operation not found." : "No undoable action found.");
  }
  const { operationId } = undoOperation(db, ownerId, target.id, { mutationId });
  return {
    operationId,
    undoneOperationId: target.id,
    undoneAction: target.action,
    entityType: target.entityType,
    entityId: target.entityId,
  };
}
