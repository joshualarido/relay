import { test, expect } from "@playwright/test";

test("archived tasks drop out of project progress and completion but stay in Archives", async ({ page, request, baseURL }, info) => {
  test.skip(info.project.name !== "desktop", "Desktop spec");
  const headers = { origin: baseURL! };
  const stamp = crypto.randomUUID().slice(0, 6);
  const post = async (path: string, data: Record<string, unknown>) =>
    (await request.post(path, { headers, data: { ...data, mutationId: crypto.randomUUID() } })).json();

  const project = await post("/api/projects", { name: `Archived leftovers ${stamp}`, status: "Active" });
  await post("/api/tasks", { title: `Shipped ${stamp}`, projectId: project.id, status: "Done" });
  const parked = await post("/api/tasks", { title: `Parked idea ${stamp}`, projectId: project.id });
  const archived = await request.patch(`/api/tasks/${parked.id}`, {
    headers, data: { archived: true, expectedRevision: parked.revision, mutationId: crypto.randomUUID() },
  });
  expect(archived.ok()).toBe(true);

  // Completing the project has nothing unfinished to confirm.
  const preview = await (await request.get(`/api/projects/${project.id}/completion`)).json();
  expect(preview.tasks.map((t: { title: string }) => t.title)).toEqual([`Shipped ${stamp}`]);

  await page.goto(`/projects?project=${project.id}`);
  await expect(page.locator(".board-progress")).toHaveText("1 of 1 done");
  await expect(page.getByText(`Parked idea ${stamp}`)).toHaveCount(0);
  await page.screenshot({ path: "docs/archived-tasks-screens/project-progress.png" });

  await page.goto("/archives");
  await expect(page.getByText(`Parked idea ${stamp}`)).toBeVisible();
  await page.screenshot({ path: "docs/archived-tasks-screens/archives.png" });
});
