import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { Temporal } from "temporal-polyfill";

const out = ".artifacts/alerts-bell";

async function seed(request: APIRequestContext, baseURL: string) {
  const headers = { origin: baseURL };
  const stamp = crypto.randomUUID().slice(0, 6);
  const { timezone } = (await (await request.get("/api/preferences")).json()) as { timezone: string };
  const today = Temporal.Now.plainDateISO(timezone);
  const post = async (path: string, data: Record<string, unknown>) =>
    (await (await request.post(path, { headers, data: { ...data, mutationId: crypto.randomUUID() } })).json()) as { id: string; title: string };
  const later = await post("/api/projects", { name: `Later ${stamp}`, status: "Active", deadline: today.add({ days: 10 }).toString() });
  const dueSoon = await post("/api/projects", { name: `Due soon ${stamp}`, status: "Active", deadline: today.add({ days: 2 }).toString() });
  return {
    today: today.toString(),
    tomorrow: today.add({ days: 1 }).toString(),
    inTwo: today.add({ days: 2 }).toString(),
    backlog: await post("/api/tasks", { title: `Backlog ${stamp}`, projectId: later.id }),
    risk: await post("/api/tasks", { title: `Risk ${stamp}`, projectId: dueSoon.id }),
    overdue: await post("/api/tasks", { title: `Overdue ${stamp}`, executionDate: today.subtract({ days: 2 }).toString() }),
    dueSoon,
  };
}

const executionDate = async (request: APIRequestContext, id: string) =>
  ((await (await request.get(`/api/tasks/${id}`)).json()) as { executionDate: string | null }).executionDate;
const section = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(`^${name}`) });
const taskRow = (page: Page, name: string, id: string) => section(page, name).locator(`[data-alert-task="${id}"]`);

test("desktop popover schedules unscheduled, overdue and deadline-risk tasks", async ({ page, request, baseURL }, info) => {
  test.skip(info.project.name === "mobile", "Desktop popover");
  const s = await seed(request, baseURL!);
  await page.goto("/");
  const bell = page.locator(".today-header").getByRole("button", { name: /^Alerts/ });
  await expect(bell).toBeVisible();
  await expect(bell.locator(".alerts-badge")).toHaveText(/^\d+\+?$/);
  await bell.click();
  const panel = page.getByRole("dialog", { name: "Alerts" });
  await expect(panel).toBeVisible();
  await expect(section(page, "Deadline risk").locator(`[data-alert-project="${s.dueSoon.id}"]`)).toContainText("Due in 2 days");
  await expect.poll(() => panel.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await page.screenshot({ path: `${out}/desktop-popover.png` });
  // Sections in priority order, and each task listed once.
  await expect(panel.locator(".alerts-section > h3")).toHaveText([/^Overdue/, /^Deadline risk/, /^Unscheduled/]);
  for (const id of [s.backlog.id, s.risk.id, s.overdue.id]) await expect(panel.locator(`[data-alert-task="${id}"]`)).toHaveCount(1);

  await taskRow(page, "Unscheduled", s.backlog.id).getByRole("button", { name: "Today" }).click();
  await expect.poll(() => executionDate(request, s.backlog.id)).toBe(s.today);
  await expect(page.locator("[data-sonner-toast]").last()).toContainText("Undo");
  await expect(taskRow(page, "Unscheduled", s.backlog.id)).toHaveCount(0);

  await taskRow(page, "Overdue", s.overdue.id).getByRole("button", { name: "Tomorrow" }).click();
  await expect.poll(() => executionDate(request, s.overdue.id)).toBe(s.tomorrow);

  const risk = taskRow(page, "Deadline risk", s.risk.id);
  await risk.getByRole("button", { name: "Pick day" }).click();
  await risk.getByLabel(/New due date for/).fill(s.inTwo);
  await risk.getByRole("button", { name: "Move" }).click();
  await expect.poll(() => executionDate(request, s.risk.id)).toBe(s.inTwo);
  await expect(section(page, "Deadline risk").locator(`[data-alert-project="${s.dueSoon.id}"]`)).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(bell).toBeFocused();
});

test("mobile dialog schedules a task and opens it", async ({ page, request, baseURL }, info) => {
  test.skip(info.project.name !== "mobile", "Mobile dialog");
  const s = await seed(request, baseURL!);
  await page.goto("/");
  const bell = page.locator(".today-header").getByRole("button", { name: /^Alerts/ });
  await bell.tap();
  const sheet = page.getByRole("dialog", { name: "Alerts" });
  await expect(sheet).toBeVisible();
  // Centred on the screen once the open animation settles.
  await expect.poll(async () => { const b = (await sheet.boundingBox())!; return [Math.abs(b.x * 2 + b.width - 390) <= 1, Math.abs(b.y * 2 + b.height - 844) <= 1]; }).toEqual([true, true]);
  await page.screenshot({ path: `${out}/mobile-sheet.png` });

  await taskRow(page, "Overdue", s.overdue.id).getByRole("button", { name: "Today" }).tap();
  await expect.poll(() => executionDate(request, s.overdue.id)).toBe(s.today);

  await taskRow(page, "Unscheduled", s.backlog.id).getByRole("link", { name: "Open" }).tap();
  await expect(page).toHaveURL(new RegExp(`task=${s.backlog.id}`));
  await expect(sheet).toBeHidden();
});
