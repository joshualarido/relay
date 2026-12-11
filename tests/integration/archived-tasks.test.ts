import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcpHandlers } from "../../src/mcp/handlers";
import { archiveTask, listArchivedTasks } from "../../src/services/tasks";
import { getProjectProgress, previewProjectCompletion } from "../../src/services/projects";
import { testWorkspace } from "../support/auth";

describe("archived tasks never count outside the Archives view", () => {
  let w: Awaited<ReturnType<typeof testWorkspace>>;
  let mcp: ReturnType<typeof createMcpHandlers>;
  beforeAll(async () => {
    w = await testWorkspace();
    mcp = createMcpHandlers({ db: w.db, resolveOwnerId: () => w.alice.id });
  });
  afterAll(() => w?.close());

  const archive = (id: string, revision: number) =>
    archiveTask(w.db, w.alice.id, id, revision, { archived: true, mutationId: crypto.randomUUID() });

  it("a project whose only open task is archived is 100% and completes with no prompt", () => {
    const p = mcp.create_project({ name: "Archived leftovers", status: "Active" });
    mcp.create_task({ title: "Shipped", projectId: p.id, status: "Done" });
    const open = mcp.create_task({ title: "Parked idea", projectId: p.id });
    archive(open.id, open.revision);

    expect(getProjectProgress(w.db, w.alice.id, p.id)).toEqual({ total: 1, done: 1, percent: 100 });
    const preview = previewProjectCompletion(w.db, w.alice.id, p.id);
    expect(preview.tasks.map((t) => t.title)).toEqual(["Shipped"]);
    expect(preview.tasks.some((t) => t.status !== "Done")).toBe(false);

    // The UI only prompts for unfinished tasks; with none, it sends the preview silently.
    const done = mcp.update_project({ id: p.id, status: "Done", completionPreview: preview });
    expect(done.status).toBe("Done");
    expect(listArchivedTasks(w.db, w.alice.id).find((t) => t.id === open.id)).toMatchObject({ status: "To do" });
  });

  it("MCP today, project progress, day plans, tasks and neglected state ignore archived tasks", () => {
    const p = mcp.create_project({ name: "Mixed", status: "Active" });
    const live = mcp.create_task({ title: "Live overdue", projectId: p.id, dueDate: "2026-12-01", executionDate: "2026-12-11", taskType: "Deep" });
    const gone = mcp.create_task({ title: "Archived overdue", projectId: p.id, dueDate: "2026-12-01", executionDate: "2026-12-11", taskType: "Deep" });
    archive(gone.id, gone.revision);
    const now = "2026-12-11T09:00:00+07:00";
    const timezone = "Asia/Jakarta";

    const today = mcp.get_today({ now, timezone });
    expect(today.activeProjects.find((x) => x.id === p.id)?.progress).toEqual({ total: 1, done: 0, percent: 0 });
    expect(JSON.stringify(today)).not.toContain(gone.id);

    const projects = mcp.list_projects({ includeProgress: true }) as Array<{ id: string; progress?: { total: number } }>;
    expect(projects.find((x) => x.id === p.id)?.progress?.total).toBe(1);

    const tasks = mcp.list_tasks({}).tasks.map((t) => t.id);
    expect(tasks).toContain(live.id);
    expect(tasks).not.toContain(gone.id);
    expect(mcp.list_tasks({ includeArchived: true }).tasks.map((t) => t.id)).toContain(gone.id);

    const plans = mcp.get_day_plans({ startDate: "2026-12-11", endDate: "2026-12-11", timezone });
    expect(JSON.stringify(plans)).not.toContain(gone.id);
    expect(plans.days[0].plannedMinutes).toBe(90);

    // Overdue follows the planned day, so check neglected state the next day.
    const neglected = mcp.get_neglected_state({ now: "2026-12-12T09:00:00+07:00", timezone });
    const overdue = neglected.overdueTasks.map((t) => t.id);
    expect(overdue).toContain(live.id);
    expect(overdue).not.toContain(gone.id);
  });

  it("the Archives view still lists archived tasks", () => {
    const t = mcp.create_task({ title: "Archive me" });
    archive(t.id, t.revision);
    expect(listArchivedTasks(w.db, w.alice.id).map((x) => x.id)).toContain(t.id);
  });
});
