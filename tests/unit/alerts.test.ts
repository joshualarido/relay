import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { testWorkspace } from "../support/auth";
import { createProject } from "../../src/lib/projects";
import { createTask, listTasks } from "../../src/lib/tasks";
import { listProjects } from "../../src/services/projects";
import { getNeglectedState, type NeglectedState } from "../../src/services/planning";
import { alertBadgeCount, buildAlerts, type Alerts } from "../../src/lib/alerts";
import type { Project, Task } from "../../src/lib/db/schema";

const now = "2026-12-11T09:00:00+07:00";
const timezone = "Asia/Jakarta";
const mut = () => ({ mutationId: crypto.randomUUID() });

/** Every task id listed anywhere in the panel. */
const listedIds = (a: Alerts) => [
  ...a.overdue, ...a.deadlineRisk.flatMap((p) => p.tasks), ...a.unscheduled.tasks, ...a.stalled.flatMap((p) => p.tasks),
].map((t) => t.id);
const sectionTotal = (a: Alerts) =>
  a.overdue.length + a.deadlineRisk.reduce((n, p) => n + Number(p.meta.match(/(\d+) undated/)![1]), 0) + a.unscheduled.total + a.stalled.length;

describe("alertBadgeCount", () => {
  it("counts the backlog once, adds only overdue tasks that have a planned day, plus stalled projects", () => {
    const state = {
      summary: { unplannedTaskCount: 4, overdueCount: 2, upcomingDeadlineCount: 1, unscheduledDueSoonCount: 0, stalledActiveProjectCount: 3, totalOpenTasks: 9, activeProjectCount: 3 },
      // One overdue task is undated (legacy due date), so it is already inside the backlog count.
      overdueTasks: [{ executionDate: "2026-12-08" }, { executionDate: null }],
      // Deadline-risk tasks are undated, so they are already inside the backlog count too.
      upcomingProjectDeadlines: [{ unplannedTaskCount: 3 }],
    } as unknown as NeglectedState;
    expect(alertBadgeCount(state)).toBe(4 + 1 + 3);
  });
});

describe("buildAlerts", () => {
  let w: Awaited<ReturnType<typeof testWorkspace>>;
  beforeEach(async () => { w = await testWorkspace(); });
  afterEach(() => w.close());

  it("lists each task once, in Overdue > Deadline risk > Unscheduled order, and the badge matches", () => {
    const soon = createProject(w.db, w.alice.id, { name: "Soon", status: "Active", deadline: "2026-12-13", ...mut() });
    const later = createProject(w.db, w.alice.id, { name: "Later", status: "Active", deadline: "2026-12-30", ...mut() });
    createTask(w.db, w.alice.id, { title: "Loose", ...mut() });
    createTask(w.db, w.alice.id, { title: "Later work", projectId: later.id, ...mut() });
    createTask(w.db, w.alice.id, { title: "Soon a", projectId: soon.id, ...mut() });
    createTask(w.db, w.alice.id, { title: "Soon b", projectId: soon.id, ...mut() });
    createTask(w.db, w.alice.id, { title: "Soon planned", projectId: soon.id, executionDate: "2026-12-12", ...mut() });
    createTask(w.db, w.alice.id, { title: "Missed", executionDate: "2026-12-08", ...mut() });
    // Undated, on an at-risk project, and overdue by its legacy due date: belongs to Overdue only.
    createTask(w.db, w.alice.id, { title: "Soon late", projectId: soon.id, dueDate: "2026-12-09", ...mut() });

    const state = getNeglectedState(w.db, w.alice.id, { now, timezone });
    const alerts = buildAlerts(state, listTasks(w.db, w.alice.id), listProjects(w.db, w.alice.id));

    expect(Object.keys(alerts)).toEqual(["count", "overdue", "deadlineRisk", "unscheduled", "stalled"]);
    expect(alerts.overdue.map((t) => [t.title, t.meta])).toEqual([["Missed", "3 days overdue"], ["Soon late", "2 days overdue"]]);
    expect(alerts.deadlineRisk).toHaveLength(1);
    expect(alerts.deadlineRisk[0]).toMatchObject({ name: "Soon", meta: "Due in 2 days · 2 undated tasks" });
    expect(alerts.deadlineRisk[0]!.tasks.map((t) => t.title)).toEqual(["Soon a", "Soon b"]);
    expect(alerts.unscheduled.total).toBe(2);
    expect(alerts.unscheduled.tasks.map((t) => t.title)).toEqual(["Later work", "Loose"]);
    expect(alerts.stalled).toEqual([]);

    const ids = listedIds(alerts);
    expect(new Set(ids).size).toBe(ids.length);
    // 5 undated open tasks + 1 overdue task with a planned day.
    expect(alerts.count).toBe(alertBadgeCount(state));
    expect(alerts.count).toBe(6);
    expect(sectionTotal(alerts)).toBe(alerts.count);
  });

  it("gives a stalled project a next task that is not already listed above", () => {
    const tasks = [
      { id: "a", title: "Undated a", projectId: "p", status: "To do", executionDate: null, position: 0, createdAt: "1" },
      { id: "b", title: "Planned b", projectId: "p", status: "To do", executionDate: "2026-12-20", position: 1, createdAt: "2" },
    ] as Task[];
    const projects = [{ id: "p", name: "Quiet", status: "Active", deadline: null, deadlineAt: null }] as unknown as Project[];
    const state = {
      timezone,
      summary: { unplannedTaskCount: 1, stalledActiveProjectCount: 1 },
      overdueTasks: [],
      upcomingProjectDeadlines: [],
      stalledActiveProjects: [{ id: "p", name: "Quiet", daysSinceMovement: 9 }],
    } as unknown as NeglectedState;

    const alerts = buildAlerts(state, tasks, projects);
    expect(alerts.unscheduled.tasks.map((t) => t.id)).toEqual(["a"]);
    expect(alerts.stalled).toEqual([expect.objectContaining({ name: "Quiet", meta: "No movement for 9 days" })]);
    expect(alerts.stalled[0]!.tasks.map((t) => t.id)).toEqual(["b"]);
    expect(alerts.count).toBe(2);
    expect(sectionTotal(alerts)).toBe(alerts.count);
  });

  it("is all clear with no open work", () => {
    const state = getNeglectedState(w.db, w.alice.id, { now, timezone });
    const alerts = buildAlerts(state, [], []);
    expect(alerts.count).toBe(0);
    expect(listedIds(alerts)).toEqual([]);
  });
});
