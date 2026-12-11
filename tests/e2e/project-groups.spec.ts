import { test, expect, type Locator, type Page } from "@playwright/test";
import { join } from "node:path";
import { Temporal } from "temporal-polyfill";
import { testWorkspace } from "../support/auth";
import { createProject } from "../../src/lib/projects";
import { createTask } from "../../src/lib/tasks";
import { setWorkingHoursOverride } from "../../src/lib/preferences";

const zone = "Asia/Jakarta";

async function drag(page: Page, from: Locator, to: Locator) {
  const a = (await from.boundingBox())!, b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 + 8, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 15 });
  await page.mouse.up();
}

test("same-project tasks group under a header, move as a block, and the day shows its focus", async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== "desktop", "One desktop flow is enough.");
  const now = Temporal.Now.zonedDateTimeISO(zone);
  const minutesIntoDay = now.hour * 60 + now.minute;
  test.skip(minutesIntoDay < 60 || minutesIntoDay > 23 * 60, "Near local midnight the seeded day could straddle two dates.");

  const workspace = await testWorkspace({ path: join(process.env.RELAY_TEST_DIR!, "workspace.db"), baseURL: baseURL!, secret: process.env.RELAY_TEST_SECRET! });
  const owner = workspace.alice.id, today = now.toPlainDate().toString(), mutationId = () => crypto.randomUUID();
  setWorkingHoursOverride(workspace.db, owner, today, { enabled: true, start: "08:00", end: "20:00" });
  const project = (name: string) => createProject(workspace.db, owner, { name, status: "Active", mutationId: mutationId() });
  const [alpha, beta, gamma, delta] = ["Alpha", "Beta", "Gamma", "Delta"].map(project);
  const seeded = [
    ["Alpha one", alpha], ["Alpha two", alpha], ["Beta one", beta], ["Beta two", beta], ["Gamma one", gamma], ["Delta one", delta],
  ] as const;
  const ids = Object.fromEntries(seeded.map(([title, p], dayOrder) => [
    title,
    createTask(workspace.db, owner, { title, projectId: p!.id, executionDate: today, dayOrder, mutationId: mutationId() }).id,
  ]));
  const cookies = await workspace.helpers.getCookies({ userId: owner });
  workspace.close();

  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
  await context.addCookies(cookies);
  try {
    const page = await context.newPage();
    await page.goto("/");
    const queue = page.locator("ol.today-queue");
    const order = () => queue.locator("li[data-task-row]").evaluateAll((rows) => rows.map((r) => r.getAttribute("data-task-row")));

    // Two groups with headers; single-project runs stay plain rows.
    await expect(queue.locator(".queue-group-header")).toHaveCount(2);
    await expect(queue.locator(".queue-group-header").first()).toContainText("Alpha");
    await expect(queue.locator(".queue-group-header").first()).toContainText("1h 30m · 0/2 done");
    await expect(page.locator("[data-queue-focus]")).toContainText("Focus: Alpha · Beta");
    await expect(page.locator("[data-switch-hint]")).toContainText("4 projects today");

    // Dragging the Beta header moves both Beta tasks above Alpha.
    let saved = page.waitForResponse((r) => r.url().includes("/api/tasks/day-order") && r.request().method() === "POST");
    await drag(page, page.getByRole("button", { name: "Move Beta group" }), page.getByRole("button", { name: "Move Alpha group" }));
    expect((await saved).ok()).toBe(true);
    const blockMoved = ["Beta one", "Beta two", "Alpha one", "Alpha two", "Gamma one", "Delta one"].map((t) => ids[t]);
    await expect.poll(order).toEqual(blockMoved);

    // A single task still drags on its own.
    saved = page.waitForResponse((r) => r.url().includes("/api/tasks/day-order") && r.request().method() === "POST");
    await drag(page, page.getByRole("button", { name: "Reorder Delta one" }), page.getByRole("button", { name: "Reorder Gamma one" }));
    expect((await saved).ok()).toBe(true);
    const singleMoved = ["Beta one", "Beta two", "Alpha one", "Alpha two", "Delta one", "Gamma one"].map((t) => ids[t]);
    await expect.poll(order).toEqual(singleMoved);

    await page.reload();
    await expect.poll(order).toEqual(singleMoved);
    await page.screenshot({ path: join(process.env.RELAY_TEST_DIR!, "project-groups.png"), fullPage: false });
  } finally {
    await context.close();
  }
});
