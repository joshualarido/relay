import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listActivity } from "../../src/lib/activity";
import { openDatabase } from "../../src/lib/db";
import { habitLog } from "../../src/lib/db/schema";
import { currentStretch, habitDays, habitStreaks, isHabitDue } from "../../src/lib/habits";
import { confirmDeletion, previewDeletion, undoOperation } from "../../src/lib/lifecycle";
import { createTask, updateTask } from "../../src/lib/tasks";
import { todayTimeline } from "../../src/lib/today";
import { exportWorkspace, importWorkspace } from "../../src/lib/transfer";
import { archiveHabit, createHabit, getHabit, habitToday, listArchivedHabits, listDueHabits, listHabits, setHabitDone, updateHabit } from "../../src/services/habits";
import { migrateThrough } from "../support/migrations";
import { testWorkspace } from "../support/auth";

const TZ = "Asia/Jakarta", TODAY = "2026-12-25"; // Friday
const daily = { frequency: "daily", interval: 1 }, mwf = { frequency: "weekly", interval: 1, weekdays: [1, 3, 5] };

describe("habits", () => {
  let w: Awaited<ReturnType<typeof testWorkspace>>;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T18:30:00Z") }); // 01:30 on the 25th in Jakarta
    w = await testWorkspace();
  });
  afterEach(() => { w?.close(); vi.useRealTimers(); });
  const m = () => ({ mutationId: crypto.randomUUID() });
  const make = (input: Record<string, unknown> = {}) =>
    createHabit(w.db, w.alice.id, { name: "Read", startDate: TODAY, recurrenceRule: daily, ...input, ...m() });
  const tick = (id: string, date = TODAY, done = true) => setHabitDone(w.db, w.alice.id, id, { date, done });
  const dates = (id: string) => listHabits(w.db, w.alice.id, true).find((h) => h.id === id)!.doneDates;
  const undoLast = (entityId: string) => {
    const revision = (a: { afterState: { record: { revision: number } }[] }) => a.afterState[0].record.revision;
    const last = listActivity(w.db, w.alice.id).filter((a) => a.entityId === entityId).sort((a, b) => revision(b) - revision(a))[0];
    return undoOperation(w.db, w.alice.id, last.id, m());
  };
  const later = (iso: string) => vi.setSystemTime(new Date(iso));

  it("uses the preferred timezone for today", () => expect(habitToday(w.db, w.alice.id)).toBe(TODAY));

  it("creates every repeat option, replays retries and keeps the name literal", () => {
    const rules = [daily, { frequency: "weekdays", interval: 1 }, mwf, { frequency: "monthly", interval: 1 }, { frequency: "custom", interval: 2, unit: "weeks" }];
    for (const recurrenceRule of rules) expect(currentStretch(make({ recurrenceRule }).schedule).rule).toMatchObject(recurrenceRule);
    const input = { name: "  Read & rest ", startDate: "2026-01-31", recurrenceRule: { frequency: "monthly", interval: 1 }, ...m() };
    const first = createHabit(w.db, w.alice.id, input);
    expect(createHabit(w.db, w.alice.id, input).id).toBe(first.id);
    expect(first.name).toBe(input.name);
    expect(currentStretch(first.schedule).rule.dayOfMonth).toBe(31);
    expect(listHabits(w.db, w.alice.id)).toHaveLength(6);
    expect(() => make({ name: " " })).toThrow(/habit name/);
    expect(() => make({ recurrenceRule: { ...daily, endDate: "2026-12-01" } })).toThrow(/until date/);
  });

  it("ticks idempotently, unticks, and refuses future or unscheduled days", () => {
    const h = make({ startDate: "2026-12-01", recurrenceRule: mwf });
    tick(h.id); tick(h.id); tick(h.id, "2026-12-23");
    expect(dates(h.id)).toEqual(["2026-12-23", TODAY]);
    tick(h.id, TODAY, false); tick(h.id, TODAY, false);
    expect(dates(h.id)).toEqual(["2026-12-23"]);
    expect(() => tick(h.id, "2026-12-24")).toThrow(/not scheduled/);
    expect(() => tick(h.id, "2026-12-28")).toThrow(/today or a past day/);
  });

  it("keeps habits private to their owner", () => {
    const h = make(), bob = w.bob.id;
    expect(listHabits(w.db, bob)).toEqual([]);
    expect(() => getHabit(w.db, bob, h.id)).toThrow(/not found/);
    expect(() => setHabitDone(w.db, bob, h.id, { date: TODAY, done: true })).toThrow(/not found/);
    expect(() => updateHabit(w.db, bob, h.id, 1, { name: "Mine", ...m() })).toThrow(/not found/);
    expect(() => archiveHabit(w.db, bob, h.id, 1, { archived: true, ...m() })).toThrow(/not found/);
    expect(() => previewDeletion(w.db, bob, "habit", h.id)).toThrow(/not found/);
    tick(h.id);
    expect(() => setHabitDone(w.db, bob, h.id, { date: TODAY, done: false })).toThrow(/not found/);
    expect(dates(h.id)).toEqual([TODAY]);
  });

  it("applies a schedule edit from today on, rejects stale edits and undoes the same day", () => {
    const h = make({ startDate: "2026-12-14" });
    for (let d = 14; d <= 24; d++) tick(h.id, `2026-12-${d}`);
    const before = habitDays(listHabits(w.db, w.alice.id), "2026-12-01", "2026-12-24");
    const edited = updateHabit(w.db, w.alice.id, h.id, 1, { recurrenceRule: mwf, ...m() });
    const [now] = listHabits(w.db, w.alice.id);
    expect(habitDays([now], "2026-12-01", "2026-12-24")).toEqual(before);
    expect(habitStreaks([now], TODAY)).toEqual({ current: 11, best: 11 });
    expect(isHabitDue(edited.schedule, "2026-12-26")).toBe(false);
    expect(() => updateHabit(w.db, w.alice.id, h.id, 1, { name: "Stale", ...m() })).toThrow(/changed/);
    expect(() => updateHabit(w.db, w.alice.id, h.id, 2, { startDate: "2026-12-20", ...m() })).toThrow(/today or later/);
    undoLast(h.id);
    expect(getHabit(w.db, w.alice.id, h.id).schedule).toEqual(h.schedule);
  });

  it("refuses to undo a schedule change once days have passed under it, but still undoes a rename", () => {
    const h = make({ startDate: "2026-12-14" });
    updateHabit(w.db, w.alice.id, h.id, 1, { recurrenceRule: mwf, ...m() });
    later("2026-12-27T05:00:00Z");
    expect(() => undoLast(h.id)).toThrow(/past days/);
    updateHabit(w.db, w.alice.id, h.id, 2, { name: "Renamed", ...m() });
    later("2026-12-29T05:00:00Z");
    undoLast(h.id);
    expect(getHabit(w.db, w.alice.id, h.id).name).toBe("Read");
  });

  it("gives Today the streak before today, whether or not today is ticked", () => {
    const h = make({ startDate: "2026-12-20" });
    for (const d of [22, 23, 24]) tick(h.id, `2026-12-${d}`);
    expect(listDueHabits(w.db, w.alice.id, TODAY)).toEqual([{ id: h.id, name: h.name, done: false, streakBefore: 3 }]);
    tick(h.id);
    expect(listDueHabits(w.db, w.alice.id, TODAY)).toEqual([{ id: h.id, name: h.name, done: true, streakBefore: 3 }]);
  });

  it("archives without rewriting the past or counting archived days, and restores", () => {
    const h = make({ startDate: "2026-12-20" });
    tick(h.id, "2026-12-24");
    archiveHabit(w.db, w.alice.id, h.id, 1, { archived: true, ...m() });
    expect(listDueHabits(w.db, w.alice.id, TODAY)).toEqual([]);
    expect(listHabits(w.db, w.alice.id)).toEqual([]);
    expect(listArchivedHabits(w.db, w.alice.id).map((x) => x.id)).toEqual([h.id]);
    later("2026-12-28T05:00:00Z");
    archiveHabit(w.db, w.alice.id, h.id, 2, { archived: false, ...m() });
    const due = habitDays(listHabits(w.db, w.alice.id), "2026-12-18", "2026-12-28").filter((d) => d.due).map((d) => Number(d.date.slice(8)));
    expect(due).toEqual([20, 21, 22, 23, 24, 28]);
  });

  it("deletes with Undo bringing the ticks back, and will not undo a creation that has ticks", () => {
    const h = make();
    tick(h.id);
    expect(() => undoLast(h.id)).toThrow(/dependent records/);
    const { operationId } = confirmDeletion(w.db, w.alice.id, { ...previewDeletion(w.db, w.alice.id, "habit", h.id), ...m() });
    expect(listHabits(w.db, w.alice.id, true)).toEqual([]);
    undoOperation(w.db, w.alice.id, operationId, m());
    expect(dates(h.id)).toEqual([TODAY]);
    const fresh = make({ name: "Untouched" });
    later("2026-12-24T18:31:00Z");
    undoLast(fresh.id);
    expect(() => getHabit(w.db, w.alice.id, fresh.id)).toThrow(/not found/);
  });

  it("drives Today: habits-only days are not empty and Day clear waits for them", () => {
    const run = () => todayTimeline(w.db, w.alice.id, TZ, new Date().toISOString());
    expect(run().dayState).toBe("empty");
    const t = createTask(w.db, w.alice.id, { title: "Task", executionDate: TODAY, ...m() });
    const without = run();
    const h = make(), missed = make({ name: "Old", startDate: "2026-12-01", recurrenceRule: { frequency: "weekly", interval: 1, weekdays: [4] } });
    const day = run();
    expect(day.habits).toEqual([{ id: h.id, name: "Read", done: false, streakBefore: 0 }]);
    expect(day.overdue).toEqual([]);
    expect(isHabitDue(missed.schedule, "2026-12-24")).toBe(true);
    for (const key of ["capacity", "summary", "focus", "tasks"] as const) expect(day[key]).toEqual(without[key]);
    updateTask(w.db, w.alice.id, t.id, 1, { status: "Done", ...m() });
    expect(run().dayState).toBe("active");
    tick(h.id);
    expect(run()).toMatchObject({ dayState: "clear", habits: [{ done: true }] });
  });

  it("treats a habits-only day as active, then clear", () => {
    const h = make(), state = () => todayTimeline(w.db, w.alice.id, TZ, new Date().toISOString()).dayState;
    expect(state()).toBe("active");
    tick(h.id);
    expect(state()).toBe("clear");
  });

  it("exports and imports habits with their ticks, and still imports older files", async () => {
    const h = make({ startDate: "2026-12-20" });
    tick(h.id, "2026-12-24");
    const gone = make({ name: "Deleted" });
    tick(gone.id);
    confirmDeletion(w.db, w.alice.id, { ...previewDeletion(w.db, w.alice.id, "habit", gone.id), ...m() });
    const file = JSON.parse(JSON.stringify(exportWorkspace(w.db, w.alice.id)));
    expect(file).toMatchObject({ habits: [{ id: h.id }], habitLogs: [{ habitId: h.id, date: "2026-12-24" }] });
    const target = await testWorkspace();
    try {
      expect(importWorkspace(target.db, target.alice.id, file)).toMatchObject({ habits: 1 });
      expect(listHabits(target.db, target.alice.id)).toMatchObject([{ name: "Read", schedule: h.schedule, doneDates: ["2026-12-24"] }]);
      expect(() => importWorkspace(target.db, target.alice.id, { ...file, habits: [] })).toThrow(/references/);
      expect(() => importWorkspace(target.db, target.alice.id, { ...file, habits: [{ ...file.habits[0], schedule: [] }] })).toThrow(/not a Relay export/);
      const older = { ...file, habits: undefined, habitLogs: undefined };
      expect(importWorkspace(target.db, target.alice.id, older)).toMatchObject({ habits: 0 });
      expect(target.db.select().from(habitLog).where(eq(habitLog.ownerId, target.alice.id)).all()).toEqual([]);
    } finally { target.close(); }
  });
});

it("upgrades an existing database by only adding the habit tables", () => {
  const db = openDatabase(join(mkdtempSync(join(tmpdir(), "relay-test-")), "test.db"));
  try {
    migrateThrough(db, "0018_api_tokens");
    db.$client.prepare("INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('u1','U','u@example.test',1,0,0)").run();
    db.$client.prepare("INSERT INTO task (id, owner_id, title, created_at, updated_at) VALUES ('t1','u1','Kept','2026-01-01','2026-01-01')").run();
    const tables = () => db.$client.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string; sql: string }[];
    const before = tables();
    migrate(db, { migrationsFolder: "./drizzle" });
    const after = tables();
    expect(after.filter((t) => !before.some((b) => b.name === t.name)).map((t) => t.name)).toEqual(["habit", "habit_log"]);
    expect(after).toEqual(expect.arrayContaining(before));
    expect(db.$client.prepare("SELECT title FROM task").all()).toEqual([{ title: "Kept" }]);
    expect(db.$client.pragma("foreign_key_check")).toEqual([]);
    expect(db.$client.pragma("integrity_check", { simple: true })).toBe("ok");
  } finally { db.$client.close(); }
});
