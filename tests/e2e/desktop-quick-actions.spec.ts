import { test, expect, type Page } from "@playwright/test";
import { Temporal } from "temporal-polyfill";

const out = ".artifacts/desktop-quick-actions";

async function seed(request: import("@playwright/test").APIRequestContext, baseURL: string, titles: string[]) {
  const headers = { origin: baseURL };
  const { timezone } = (await (await request.get("/api/preferences")).json()) as { timezone: string };
  const today = Temporal.Now.plainDateISO(timezone);
  const tasks: { id: string; title: string }[] = [];
  for (const [i, title] of titles.entries()) {
    tasks.push(
      (await (
        await request.post("/api/tasks", {
          headers,
          data: { title, executionDate: today.toString(), dayOrder: i, taskType: "Medium", mutationId: crypto.randomUUID() },
        })
      ).json()) as { id: string; title: string },
    );
  }
  return { tasks, tomorrow: today.add({ days: 1 }).toString() };
}

/** Dispatches trackpad-style pixel wheel events (deltaMode 0) at a row, one every ~16ms. */
async function wheelRow(page: Page, taskId: string, deltas: number[], deltaMode = 0) {
  await page.evaluate(
    async ({ id, deltas, deltaMode }) => {
      const el = document.querySelector(`ol.today-queue > li[data-task-row="${id}"] .swipe-row`)!;
      for (const deltaX of deltas) {
        el.dispatchEvent(new WheelEvent("wheel", { deltaX, deltaY: 0, deltaMode, bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 16));
      }
    },
    { id: taskId, deltas, deltaMode },
  );
}

const row = (page: Page, id: string) => page.locator(`ol.today-queue > li[data-task-row="${id}"]`);
const getTask = async (request: import("@playwright/test").APIRequestContext, id: string) =>
  (await (await request.get(`/api/tasks/${id}`)).json()) as { status: string; executionDate: string | null };

test("hover Tomorrow button moves a task to tomorrow with an Undo toast", async ({ page, request, baseURL }, info) => {
  test.skip(info.project.name === "mobile", "Desktop pointer interaction");
  const stamp = crypto.randomUUID().slice(0, 6);
  const { tasks, tomorrow } = await seed(request, baseURL!, [`Hover keep ${stamp}`, `Hover move ${stamp}`]);
  const [keep, move] = tasks;
  await page.goto("/");
  await expect(page.locator(`[data-task-link="${move.id}"]`)).toBeVisible();

  const button = row(page, move.id).getByRole("button", { name: "Move to tomorrow" });
  await expect.poll(() => button.evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
  await row(page, move.id).hover();
  await expect(button).toHaveAttribute("title", "Tomorrow");
  await expect.poll(() => button.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await row(page, move.id).screenshot({ path: `${out}/hover-button.png` });

  await button.click();
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Moved to tomorrow." }).last()).toBeVisible();
  await expect.poll(async () => (await getTask(request, move.id)).executionDate).toBe(tomorrow);
  // The task link was not opened by the click.
  await expect(page).not.toHaveURL(/task=/);
  expect((await getTask(request, keep.id)).executionDate).not.toBe(tomorrow);
});

test("two-finger trackpad swipe completes, defers, snaps back; mouse wheel is ignored", async ({ page, request, baseURL }, info) => {
  test.skip(info.project.name === "mobile", "Desktop trackpad interaction");
  const stamp = crypto.randomUUID().slice(0, 6);
  const { tasks, tomorrow } = await seed(request, baseURL!, [
    `Wheel done ${stamp}`,
    `Wheel tomorrow ${stamp}`,
    `Wheel short ${stamp}`,
    `Wheel mouse ${stamp}`,
  ]);
  const [done, later, short, mouse] = tasks;
  await page.goto("/");
  await expect(page.locator(`[data-task-link="${done.id}"]`)).toBeVisible();

  const offsetOf = (id: string) =>
    row(page, id).locator(".swipe-row-content").evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);

  // Short swipe and mouse wheel never trigger anything; the row ends back at 0.
  await wheelRow(page, short.id, [-10, -10, -10]);
  await expect.poll(() => offsetOf(short.id)).toBe(0);
  await wheelRow(page, mouse.id, [-120, -120, -120], 1);
  await expect.poll(() => offsetOf(mouse.id)).toBe(0);
  expect((await getTask(request, short.id)).status).toBe("To do");
  expect((await getTask(request, mouse.id)).status).toBe("To do");

  // Mid-swipe screenshot: hold just under the threshold with tiny follow-up deltas.
  await page.evaluate((id) => {
    const el = document.querySelector(`ol.today-queue > li[data-task-row="${id}"] .swipe-row`)!;
    const send = (deltaX: number) =>
      el.dispatchEvent(new WheelEvent("wheel", { deltaX, deltaY: 0, deltaMode: 0, bubbles: true, cancelable: true }));
    [-20, -20, -20].forEach(send);
    (window as unknown as { __hold: number }).__hold = window.setInterval(() => send(-0.01), 40);
  }, short.id);
  await expect(row(page, short.id).locator(".swipe-row")).toHaveAttribute("data-swiping", "right");
  await row(page, short.id).screenshot({ path: `${out}/mid-swipe.png` });
  await page.evaluate(() => clearInterval((window as unknown as { __hold: number }).__hold));
  await expect.poll(() => offsetOf(short.id)).toBe(0);
  expect((await getTask(request, short.id)).status).toBe("To do");

  // Swipe right completes.
  await wheelRow(page, done.id, [-30, -30, -30, -30]);
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Task completed." }).last()).toBeVisible();
  await expect.poll(async () => (await getTask(request, done.id)).status).toBe("Done");

  // Swipe left moves to tomorrow.
  await wheelRow(page, later.id, [30, 30, 30, 30]);
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Moved to tomorrow." }).last()).toBeVisible();
  await expect.poll(async () => (await getTask(request, later.id)).executionDate).toBe(tomorrow);
});
