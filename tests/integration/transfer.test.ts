import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProject } from "../../src/lib/projects";
import { createTask, listTasks } from "../../src/lib/tasks";
import { exportWorkspace, importWorkspace } from "../../src/lib/transfer";
import { testWorkspace } from "../support/auth";

describe("workspace export and import", () => {
  let source: Awaited<ReturnType<typeof testWorkspace>>;
  let target: Awaited<ReturnType<typeof testWorkspace>>;
  beforeAll(async () => { source = await testWorkspace(); target = await testWorkspace(); });
  afterAll(() => { source?.close(); target?.close(); });

  it("moves a workspace to another instance through JSON", () => {
    const p = createProject(source.db, source.alice.id, { name: "Relay", mutationId: crypto.randomUUID() });
    createTask(source.db, source.alice.id, { title: "Ship export", projectId: p.id, mutationId: crypto.randomUUID() });
    const file = JSON.parse(JSON.stringify(exportWorkspace(source.db, source.alice.id)));

    createTask(target.db, target.alice.id, { title: "Replaced", mutationId: crypto.randomUUID() });
    expect(importWorkspace(target.db, target.alice.id, file)).toEqual({ projects: 1, tasks: 1, events: 0, habits: 0 });
    const tasks = listTasks(target.db, target.alice.id);
    expect(tasks.map((t) => t.title)).toEqual(["Ship export"]);
    expect(tasks[0]).toMatchObject({ ownerId: target.alice.id, projectId: p.id });
  });

  it("rejects files that would reach other owners' records, changing nothing", () => {
    const file = JSON.parse(JSON.stringify(exportWorkspace(source.db, source.alice.id)));
    const before = exportWorkspace(source.db, source.bob.id);
    expect(() => importWorkspace(source.db, source.bob.id, file)).toThrow(/conflict/);
    expect(() => importWorkspace(source.db, source.bob.id, { ...file, projects: [] })).toThrow(/references/);
    expect(() => importWorkspace(source.db, source.bob.id, { hello: 1 })).toThrow(/not a Relay export/);
    expect({ ...exportWorkspace(source.db, source.bob.id), exportedAt: "" }).toEqual({ ...before, exportedAt: "" });
  });
});
