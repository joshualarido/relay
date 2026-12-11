import { describe, expect, it } from "vitest";
import { computeMomentum } from "@/lib/momentum";
import type { Project, Task } from "@/lib/db/schema";
import type { WeeklyWorkingHours } from "@/lib/capacity";

const now = "2026-11-21T15:00:00Z";
const tz = "Asia/Jakarta";

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: crypto.randomUUID(),
    ownerId: "u1",
    projectId: null,
    title: "Task",
    description: "",
    status: "To do",
    taskType: "Medium",
    durationMinutes: null,
    priority: "Medium",
    important: null,
    urgent: null,
    plannedDate: null,
    executionDate: null,
    dayOrder: 0,
    recurrenceRule: null,
    recurrenceSeriesId: null,
    dueDate: null,
    dueAt: null,
    startAt: null,
    endAt: null,
    allDay: false,
    timezone: null,
    estimateMinutes: null,
    blockerReason: "",
    completedAt: null,
    position: 0,
    revision: 1,
    archivedAt: null,
    deletedAt: null,
    deletionOperationId: null,
    createdAt: "2026-09-01T00:00:00Z",
    updatedAt: now,
    ...overrides,
  };
}

describe("computeMomentum", () => {
  it("reports window counts, follow-through and active projects", () => {
    const project: Project = {
      id: "p1",
      ownerId: "u1",
      name: "Relay",
      description: "",
      status: "Active",
      deadline: null,
      deadlineAt: null,
      deadlineTimezone: null,
      position: 0,
      revision: 1,
      archivedAt: null,
      deletedAt: null,
      deletionOperationId: null,
      createdAt: now,
      updatedAt: now,
    };
    const days = ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-20", "2026-11-21"];
    const tasks = days.flatMap((d) => [
      makeTask({ projectId: "p1", status: "Done", startAt: d, endAt: d, allDay: true, completedAt: `${d}T08:00:00Z` }),
      makeTask({ projectId: "p1", status: "Done", completedAt: `${d}T10:00:00Z` }),
    ]);
    const report = computeMomentum(tasks, [project], tz, 7, now);
    // Thursday Nov 19 is an idle working day, so the running score sits in "Light".
    expect(report.breakDays).toBe(0);
    expect(report.status).toBe("Light");
    expect(report.activeDays).toBe(5);
    expect(report.completedCount).toBe(10);
    expect(report.followThroughPct).toBe(100);
    expect(report.dailyBars).toHaveLength(7);
    expect(report.activeProjects[0]).toMatchObject({ name: "Relay", done: 10, total: 10, completedInWindow: 10 });
  });

  it("returns Quiet on an empty workspace", () => {
    const report = computeMomentum([], [], tz, 7, now);
    expect(report.score).toBe(0);
    expect(report.status).toBe("Quiet");
    expect(report.followThroughPct).toBeNull();
  });
});

describe("contribution grid", () => {
  it("maps counts to 0-4 levels relative to the busiest day", async () => {
    const { contributionLevel } = await import("@/lib/momentum");
    expect([0, 1, 2, 3, 4, 8].map((n) => contributionLevel(n, 8))).toEqual([0, 1, 1, 2, 2, 4]);
    expect(contributionLevel(3, 0)).toBe(0);
  });
  it("picks grid rows that leave no blank cells", async () => {
    const { contributionRows } = await import("@/lib/momentum");
    expect([30, 90, 365].map(contributionRows)).toEqual([3, 6, 5]);
    for (const n of [30, 90, 365]) expect(n % contributionRows(n)).toBe(0);
  });
  it("measures how much of the working window has passed", async () => {
    const { elapsedShare } = await import("@/lib/momentum");
    expect(elapsedShare(540, 1260, 540)).toBe(0);
    expect(elapsedShare(540, 1260, 900)).toBe(0.5);
    expect(elapsedShare(540, 1260, 2000)).toBe(1);
    expect(elapsedShare(540, 1260, 100)).toBe(0);
    expect(elapsedShare(600, 600, 700)).toBe(0);
  });
  it("supports a 1y window", async () => {
    const { computeMomentum } = await import("@/lib/momentum");
    expect(computeMomentum([], [], "UTC", 365, "2026-11-30T12:00:00Z").dailyBars).toHaveLength(365);
  });
});

describe("running momentum", () => {
  const work = { kind: "work", completed: 1, missed: 0 } as const;
  const idle = { kind: "idle", completed: 0, missed: 0 } as const;

  it("ramps slowly from cold: 8, 17, 28, 40, 54, 70, 89", async () => {
    const { simulateMomentum } = await import("@/lib/momentum");
    const ramp = [1, 2, 3, 4, 5, 6, 7].map((n) => Math.round(simulateMomentum(Array(n).fill(work))));
    expect(ramp).toEqual([8, 17, 28, 40, 54, 70, 89]);
  });

  it("drops hard on idle working days: 90 -> 50 -> 27 -> 15", async () => {
    const { simulateMomentum, momentumStatus } = await import("@/lib/momentum");
    const after = [1, 2, 3].map((n) => Math.round(simulateMomentum(Array(n).fill(idle), 90)));
    expect(after).toEqual([50, 27, 15]);
    expect(after.map(momentumStatus)).toEqual(["Building", "Light", "Quiet"]);
  });

  it("subtracts 6 per missed task, capped at 24 per day", async () => {
    const { stepMomentum } = await import("@/lib/momentum");
    expect(stepMomentum(90, { kind: "work", completed: 1, missed: 3 })).toBe(93.5);
    expect(Math.round(stepMomentum(90, { kind: "idle", completed: 0, missed: 3 }))).toBe(32);
    expect(stepMomentum(50, { kind: "rest", completed: 0, missed: 10 })).toBeCloseTo(50 * 0.97 - 24);
    expect(stepMomentum(10, { kind: "idle", completed: 0, missed: 4 })).toBe(0);
  });

  it("applies the idle-day rule", async () => {
    const { isIdleDay } = await import("@/lib/momentum");
    expect(isIdleDay(4, 1)).toBe(true);
    expect(isIdleDay(4, 2)).toBe(false);
    expect(isIdleDay(0, 0)).toBe(true);
    expect(isIdleDay(0, 1)).toBe(false);
  });
});

describe("computeMomentum day classification", () => {
  // 2026-11-21 is a Saturday. Working days Mon-Fri by default; make every day a working day here.
  const allWeek = Object.fromEntries(["0", "1", "2", "3", "4", "5", "6"].map((k) => [k, { enabled: true, start: "09:00", end: "17:00" }])) as WeeklyWorkingHours;
  const done = (d: string, time = "10:00") => makeTask({ status: "Done", completedAt: `${d}T${time}:00+07:00` });
  const week = ["2026-11-14", "2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20"];

  it("breaks after an idle day with fewer than half the scheduled tasks done", () => {
    const tasks = [
      ...week.slice(0, 6).map((d) => done(d)),
      done("2026-11-20"),
      ...[1, 2, 3].map(() => makeTask({ executionDate: "2026-11-20" })),
    ];
    const r = computeMomentum(tasks, [], tz, 7, now, { workingHours: allWeek });
    expect(r.breakDays).toBe(1);
    expect(r.missedTasks).toBe(3);
    expect(r.streakDays).toBe(7);
    expect(r.score).toBeLessThan(50);
  });

  it("barely changes on rest days (working hours off)", () => {
    const tasks = week.slice(0, 6).map((d) => done(d));
    const restWeekend = { ...allWeek, "5": { enabled: false, start: "09:00", end: "17:00" }, "6": { enabled: false, start: "09:00", end: "17:00" } };
    const before = computeMomentum(week.slice(0, 6).map((d) => done(d)), [], tz, 7, "2026-11-19T15:00:00Z", { workingHours: restWeekend }).score;
    const r = computeMomentum(tasks, [], tz, 7, now, { workingHours: restWeekend });
    // Nov 20 (Fri) is a rest day, today (Sat) unpenalised.
    expect(r.breakDays).toBe(0);
    expect(r.score).toBeGreaterThanOrEqual(Math.floor(before * 0.97));
    expect(r.score).toBeLessThanOrEqual(before);
  });

  it("treats a day blocked by an all-day event as a rest day", () => {
    const tasks = week.slice(0, 6).map((d) => done(d));
    const event = {
      id: "e1", ownerId: "u1", projectId: null, taskId: null, title: "Offsite", description: "", location: "",
      start: "2026-11-20", end: "2026-11-21", allDay: true, timezone: tz, recurrenceRule: null, recurrenceSeriesId: null,
      revision: 1, archivedAt: null, deletedAt: null, deletionOperationId: null, createdAt: now, updatedAt: now,
    } as never;
    const blocked = computeMomentum(tasks, [], tz, 7, now, { workingHours: allWeek, events: [event] });
    const unblocked = computeMomentum(tasks, [], tz, 7, now, { workingHours: allWeek });
    expect(blocked.breakDays).toBe(0);
    expect(unblocked.breakDays).toBe(1);
    expect(blocked.score).toBeGreaterThan(unblocked.score);
  });

  it("does not penalise today before it ends", () => {
    const tasks = [...week.map((d) => done(d)), makeTask({ executionDate: "2026-11-21" })];
    const yesterday = computeMomentum(week.map((d) => done(d)), [], tz, 7, "2026-11-20T15:30:00Z", { workingHours: allWeek });
    const r = computeMomentum(tasks, [], tz, 7, now, { workingHours: allWeek });
    expect(r.score).toBe(Math.round(yesterday.score)); // today adds nothing, takes nothing
    expect(r.breakDays).toBe(0);
  });

  it("does not count days before the first task as idle", () => {
    const r = computeMomentum([makeTask({ createdAt: now, status: "Done", completedAt: now })], [], tz, 7, now, { workingHours: allWeek });
    expect(r.breakDays).toBe(0);
    expect(r.streakDays).toBe(1);
    expect(r.score).toBe(8);
  });

  it("keeps counting a completed task after it is archived", () => {
    const archived = "2026-11-21T01:00:00Z";
    const live = week.map((d) => done(d));
    const archivedLater = live.map((t) => ({ ...t, archivedAt: archived }));
    const before = computeMomentum(live, [], tz, 7, now, { workingHours: allWeek });
    const after = computeMomentum(archivedLater, [], tz, 7, now, { workingHours: allWeek });
    expect(after.completedCount).toBe(before.completedCount);
    expect(after.completedCount).toBeGreaterThan(0);
    expect(after.streakDays).toBe(before.streakDays);
    expect(after.score).toBe(before.score);
    expect(after.dailyBars).toEqual(before.dailyBars);
  });

  it("never counts an archived, never-done task as scheduled, missed or idle", () => {
    const base = week.slice(0, 6).map((d) => done(d)).concat(done("2026-11-20"));
    const archivedOpen = [1, 2, 3].map(() => makeTask({ executionDate: "2026-11-20", archivedAt: "2026-11-20T12:00:00Z" }));
    const withArchived = computeMomentum([...base, ...archivedOpen], [], tz, 7, now, { workingHours: allWeek });
    const without = computeMomentum(base, [], tz, 7, now, { workingHours: allWeek });
    expect(withArchived.breakDays).toBe(0);
    expect(withArchived.missedTasks).toBe(0);
    expect(withArchived.followThroughPct).toBe(without.followThroughPct);
    expect(withArchived.score).toBe(without.score);
    // An old archived task does not stretch history back into idle days either.
    const early = makeTask({ createdAt: "2026-08-01T00:00:00Z", archivedAt: "2026-08-02T00:00:00Z" });
    expect(computeMomentum([...base, early], [], tz, 7, now, { workingHours: allWeek }).score).toBe(without.score);
  });

  it("counts a 23:30 local completion for that local day", () => {
    // 23:30 Jakarta on Nov 20 = 16:30Z Nov 20; must count for Nov 20, not Nov 21.
    const tasks = [...week.slice(0, 6).map((d) => done(d)), done("2026-11-20", "23:30")];
    const r = computeMomentum(tasks, [], tz, 7, now, { workingHours: allWeek });
    expect(r.breakDays).toBe(0);
    expect(r.dailyBars.find((b) => b.date === "2026-11-20")?.count).toBe(1);
  });
});
