import { test, expect } from "@playwright/test";
import { Temporal } from "temporal-polyfill";

test("an idle working day breaks momentum; a rest day keeps the streak", async ({ page, request, baseURL }, info) => {
  test.skip(info.project.name === "mobile", "Desktop layout");
  const headers = { origin: baseURL! };
  const out = ".artifacts/momentum-break";
  const stamp = crypto.randomUUID().slice(0, 6);
  const { timezone: tz } = (await (await request.get("/api/preferences")).json()) as { timezone: string };
  const today = Temporal.Now.plainDateISO(tz);
  const yesterday = today.subtract({ days: 1 }).toString();
  const post = async (path: string, data: Record<string, unknown>) =>
    (await request.post(path, { headers, data: { ...data, mutationId: crypto.randomUUID() } })).json();

  // Yesterday is a working day with 3 scheduled tasks left undone: idle.
  expect((await request.put(`/api/working-hours/${yesterday}`, { headers, data: { enabled: true, start: "09:00", end: "17:00" } })).ok()).toBe(true);
  for (let i = 0; i < 3; i++) await post("/api/tasks", { title: `Missed ${i} ${stamp}`, taskType: "Medium", executionDate: yesterday, dayOrder: i });
  await post("/api/tasks", { title: `Done today ${stamp}`, status: "Done" });

  await page.goto("/");
  const run = page.locator(".momentum-run");
  await expect(run).toHaveText(/^Broken · \d+ idle days? · \d+ missed tasks?$/);
  await expect(run).toHaveAttribute("data-broken", "true");
  await expect(page.getByText("Momentum · today")).toBeVisible();
  await page.locator(".progress-section").screenshot({ path: `${out}/broken.png` });

  // Make every past day a rest day: the break disappears and today's completion starts a streak.
  const past = Array.from({ length: 61 }, (_, i) => today.subtract({ days: i + 1 }).toString());
  for (const date of past) await request.put(`/api/working-hours/${date}`, { headers, data: { enabled: false, start: "09:00", end: "17:00" } });
  await page.reload();
  await expect(run).toHaveText("Streak 1 day");
  await page.locator(".progress-section").screenshot({ path: `${out}/streak.png` });
  for (const date of past) await request.delete(`/api/working-hours/${date}`, { headers });
});
