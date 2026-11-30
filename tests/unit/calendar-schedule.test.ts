import { describe, expect, it } from "vitest";
import type { Event, Project, Task } from "@/lib/db/schema";
import {
  buildEventDropAction,
  NO_PROJECT_KEY,
  addMinutesInstant,
  buildEventResizeEnd,
  buildInlineEventPayload,
  buildProjectDropAction,
  buildTaskDropAction,
  defaultInlineTimedRange,
  groupUnscheduledTasks,
  isWorkingHour,
  listDatelessProjects,
  nextCalendarDate,
} from "@/lib/calendar-schedule";

const now = "2026-11-21T00:00:00.000Z";

function makeProject(overrides: Partial<Project> & { id: string; name: string }): Project {
  return {
    ownerId: "u1",
    description: "",
    status: "Active",
    position: 0,
    deadline: null,
    archivedAt: null,
    deletedAt: null,
    deletionOperationId: null,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  } as Project;
}

function makeTask(overrides: Partial<Task> & { id: string; title: string }): Task {
  return {
    ownerId: "u1",
    projectId: null,
    description: "",
    status: "To do",
    important: null,
    urgent: null,
    position: 0,
    dueDate: null,
    dueAt: null,
    timezone: null,
    completedAt: null,
    deletedAt: null,
    deletionOperationId: null,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  } as Task;
}

describe("calendar-schedule", () => {
  it("groups open unscheduled tasks with No project first and excludes done/scheduled tasks", () => {
    const p1 = makeProject({ id: "p1", name: "Alpha" });
    const p2 = makeProject({ id: "p2", name: "Beta" });
    const tasks = [
      makeTask({ id: "t1", title: "Loose task", projectId: null }),
      makeTask({ id: "t2", title: "Alpha task", projectId: "p1" }),
      makeTask({ id: "t3", title: "Done task", projectId: "p1", status: "Done" }),
      makeTask({ id: "t4", title: "Scheduled task", projectId: "p2", executionDate: "2027-02-10" }),
      makeTask({ id: "t5", title: "Beta open", projectId: "p2" }),
    ];
    const events: Event[] = [];

    const groups = groupUnscheduledTasks(tasks, [p1, p2], events);
    expect(groups.map((g) => ({ key: g.key, name: g.name, ids: g.tasks.map((t) => t.id) }))).toEqual([
      { key: NO_PROJECT_KEY, name: "No project", ids: ["t1"] },
      { key: "p1", name: "Alpha", ids: ["t2"] },
      { key: "p2", name: "Beta", ids: ["t5"] },
    ]);

    // Highlighted or Shift-kept tasks stay visible even when already scheduled
    const withKept = groupUnscheduledTasks(tasks, [p1, p2], events, {
      includeTaskIds: new Set(["t4"]),
    });
    expect(withKept.find((g) => g.key === "p2")?.tasks.map((t) => t.id)).toEqual(["t4", "t5"]);

    // Search filters by title or project name
    const filtered = groupUnscheduledTasks(tasks, [p1, p2], events, { query: "alpha" });
    expect(filtered.map((g) => g.key)).toEqual(["p1"]);
  });

  it("lists only non-archived, non-Done projects with null deadline", () => {
    const projects = [
      makeProject({ id: "p1", name: "Needs date", status: "Active", deadline: null }),
      makeProject({ id: "p2", name: "Has date", status: "Active", deadline: "2027-03-01" }),
      makeProject({ id: "p3", name: "Finished", status: "Done", deadline: null }),
      makeProject({ id: "p4", name: "Archived", status: "Active", deadline: null, archivedAt: now }),
      makeProject({ id: "p5", name: "Planned", status: "Planned", deadline: null }),
    ];
    expect(listDatelessProjects(projects).map((p) => p.id)).toEqual(["p1", "p5"]);
    expect(listDatelessProjects(projects, "plan").map((p) => p.id)).toEqual(["p5"]);
  });

  it("rejects task-to-time drops (no task time-blocking) and preserves DST-safe inline event ranges", () => {
    const task = makeTask({ id: "t1", title: "Focus block", revision: 3 });
    expect(buildTaskDropAction(task, { kind: "time", startInstant: "2027-03-14T09:30:00Z" })).toBeNull();
    // Spring-forward in America/Los_Angeles: 2027-03-14 01:30 PST (09:30Z) + 60m = 03:30 PDT (10:30Z)
    expect(defaultInlineTimedRange("2027-03-14T09:30:00Z", "America/Los_Angeles")).toEqual({
      start: "2027-03-14T01:30",
      end: "2027-03-14T03:30",
    });
  });

  it("builds task-to-day drop payload setting executionDate", () => {
    const task = makeTask({
      id: "t2",
      title: "Submit report",
      revision: 4,
    });
    const action = buildTaskDropAction(task, { kind: "day", date: "2027-03-12" });
    expect(action).toEqual({
      endpoint: "/api/tasks/t2",
      method: "PATCH",
      entityKey: "task:t2",
      payload: {
        executionDate: "2027-03-12",
        expectedRevision: 4,
      },
    });
  });

  it("builds project-to-day drop payload and rejects project-to-time drop", () => {
    const project = makeProject({ id: "p1", name: "Launch", revision: 2 });
    expect(buildProjectDropAction(project, { kind: "time", startInstant: "2027-03-12T10:00:00Z" })).toBeNull();
    expect(buildProjectDropAction(project, { kind: "day", date: "2027-03-20" })).toEqual({
      endpoint: "/api/projects/p1",
      method: "PATCH",
      entityKey: "project:p1",
      payload: {
        deadline: "2027-03-20",
        deadlineAt: null,
        deadlineTimezone: null,
        expectedRevision: 2,
      },
    });
  });

  it("computes resize end for timed and all-day events and rejects invalid ends", () => {
    expect(
      buildEventResizeEnd(
        { allDay: false, start: "2027-02-10T10:00:00.000Z" },
        { endStr: "2027-02-10T12:00:00.000Z", endDate: new Date("2027-02-10T12:00:00.000Z") },
      ),
    ).toBe("2027-02-10T12:00:00.000Z");

    expect(
      buildEventResizeEnd(
        { allDay: false, start: "2027-02-10T10:00:00.000Z" },
        { endStr: "2027-02-10T09:00:00.000Z", endDate: new Date("2027-02-10T09:00:00.000Z") },
      ),
    ).toBeNull();

    expect(
      buildEventResizeEnd(
        { allDay: true, start: "2027-02-10" },
        { endStr: "2027-02-13", endDate: new Date("2027-02-13T00:00:00.000Z") },
      ),
    ).toBe("2027-02-13");

    expect(
      buildEventResizeEnd(
        { allDay: true, start: "2027-02-10" },
        { endStr: "2027-02-10", endDate: new Date("2027-02-10T00:00:00.000Z") },
      ),
    ).toBeNull();
  });

  it("builds inline event payloads and working hours helpers", () => {
    expect(nextCalendarDate("2027-02-28")).toBe("2027-03-01");
    expect(addMinutesInstant("2027-02-10T10:00:00Z", 60)).toBe("2027-02-10T11:00:00Z");
    expect(
      buildInlineEventPayload({
        title: "Offsite",
        allDay: true,
        start: "2027-02-10",
        end: "",
        timezone: "UTC",
      }),
    ).toEqual({
      title: "Offsite",
      start: "2027-02-10",
      end: "2027-02-11",
      allDay: true,
      timezone: "UTC",
      projectId: null,
      taskId: null,
    });
    expect(isWorkingHour(8)).toBe(false);
    expect(isWorkingHour(9)).toBe(true);
    expect(isWorkingHour(17)).toBe(true);
    expect(isWorkingHour(18)).toBe(false);
  });
});

describe("dropping a timed event onto a day", () => {
  it("keeps its local time and duration instead of making it all-day", () => {
    const action = buildEventDropAction(
      { id: "e1", revision: 3, start: "2026-11-23T03:00:00.000Z", end: "2026-11-23T04:30:00.000Z", allDay: false },
      { kind: "day", date: "2026-11-26" },
      "Asia/Jakarta",
    );
    expect(action.payload).toMatchObject({ start: "2026-11-26T03:00:00Z", end: "2026-11-26T04:30:00Z", allDay: false });
  });
});

describe("time ruler helpers", () => {
  it("snaps to 15 minutes", async () => {
    const { snapMinutes } = await import("@/lib/calendar-schedule");
    expect(snapMinutes(607)).toBe(600);
    expect(snapMinutes(608)).toBe(615);
  });
  it("finds the first free slot around overlapping and adjacent events", async () => {
    const { firstFreeSlot } = await import("@/lib/calendar-schedule");
    const win = { start: 540, end: 1080 };
    expect(firstFreeSlot([], win, 60)).toBe(540);
    expect(firstFreeSlot([{ start: 540, end: 600 }], win, 60)).toBe(600); // adjacent is fine
    expect(firstFreeSlot([{ start: 540, end: 610 }, { start: 600, end: 700 }], win, 60)).toBe(705);
    expect(firstFreeSlot([{ start: 540, end: 1080 }], win, 60)).toBeNull();
  });
  it("turns local minutes into instants, across DST, clamping past midnight to 23:59", async () => {
    const { rangeToInstants } = await import("@/lib/calendar-schedule");
    expect(rangeToInstants("2027-03-10", 600, 690, "Asia/Jakarta")).toEqual({ start: "2027-03-10T03:00:00Z", end: "2027-03-10T04:30:00Z" });
    // US spring-forward day: 10:00 is already EDT (UTC-4).
    expect(rangeToInstants("2027-03-14", 600, 660, "America/New_York").start).toBe("2027-03-14T14:00:00Z");
    expect(rangeToInstants("2027-03-10", 1380, 1500, "UTC").end).toBe("2027-03-10T23:59:00Z");
  });
});
