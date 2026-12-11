import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { testWorkspace } from "../support/auth";
import { createProject } from "../../src/lib/projects";
import { createTask, listTasks } from "../../src/lib/tasks";
import { listProjects } from "../../src/services/projects";
import { getNeglectedState, type NeglectedState } from "../../src/services/planning";
import { alertBadgeCount, buildAlerts } from "../../src/lib/alerts";

const now = "2026-12-11T09:00:00+07:00";
const timezone = "Asia/Jakarta";
const mut = () => ({ mutationId: crypto.randomUUID() });

describe("alertBadgeCount", () => {
  it("adds unscheduled, overdue and deadline-risk task counts from the summary", () => {
    const state = {
      summary: { unplannedTaskCount: 4, overdueCount: 2, upcomingDeadlineCount: 2, unscheduledDueSoonCount: 0, stalledActiveProjectCount: 3, totalOpenTasks: 9, activeProjectCount: 3 },
      upcomingProjectDeadlines: [{ unplannedTaskCount: 3 }, { unplannedTaskCount: 0 }],
    } as unknown as NeglectedState;
    expect(alertBadgeCount(state)).toBe(4 + 2 + 3);
  });
});

describe("buildAlerts", () => {
  let w: Awaited<ReturnType<typeof testWorkspace>>;
  beforeEach(async () => { w = await testWorkspace(); });
  afterEach(() => w.close());

  it("matches neglected-state totals and lists backlog by nearest project deadline", () => {
    const soon = createProject(w.db, w.alice.id, { name: "Soon", status: "Active", deadline: "2026-12-13", ...mut() });
    const later = createProject(w.db, w.alice.id, { name: "Later", status: "Active", deadline: "2026-12-30", ...mut() });
    createTask(w.db, w.alice.id, { title: "Loose", ...mut() });
    createTask(w.db, w.alice.id, { title: "Later work", projectId: later.id, ...mut() });
    createTask(w.db, w.alice.id, { title: "Soon a", projectId: soon.id, ...mut() });
    createTask(w.db, w.alice.id, { title: "Soon b", projectId: soon.id, ...mut() });
    createTask(w.db, w.alice.id, { title: "Soon planned", projectId: soon.id, executionDate: "2026-12-12", ...mut() });
    createTask(w.db, w.alice.id, { title: "Missed", executionDate: "2026-12-08", ...mut() });

    const state = getNeglectedState(w.db, w.alice.id, { now, timezone });
    const alerts = buildAlerts(state, listTasks(w.db, w.alice.id), listProjects(w.db, w.alice.id));

    // 4 backlog + 1 overdue + 2 undated on "Soon" (due in 2 days).
    expect(state.summary.unplannedTaskCount).toBe(4);
    expect(alerts.count).toBe(alertBadgeCount(state));
    expect(alerts.count).toBe(7);
    expect(alerts.unscheduled.total).toBe(4);
    expect(alerts.unscheduled.tasks.map((t) => t.title)).toEqual(["Soon a", "Soon b", "Later work", "Loose"]);
    expect(alerts.overdue.map((t) => [t.title, t.meta])).toEqual([["Missed", "3 days overdue"]]);
    expect(alerts.deadlineRisk).toHaveLength(1);
    expect(alerts.deadlineRisk[0]).toMatchObject({ name: "Soon", meta: "Due in 2 days · 2 undated tasks" });
    expect(alerts.deadlineRisk[0]!.tasks.map((t) => t.title)).toEqual(["Soon a", "Soon b"]);
    expect(alerts.stalled).toEqual([]);
  });

  it("is all clear with no open work", () => {
    const state = getNeglectedState(w.db, w.alice.id, { now, timezone });
    const alerts = buildAlerts(state, [], []);
    expect(alerts.count).toBe(0);
    expect(alerts.unscheduled.tasks).toEqual([]);
  });
});
