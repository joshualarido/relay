import { test, expect } from "@playwright/test";
import { Temporal } from "temporal-polyfill";

test("all-day events block days, today is marked, Agenda shows one day, Today screen warns", async ({ page, request, baseURL }, info) => {
  test.skip(info.project.name === "mobile", "Desktop layout");
  const headers = { origin: baseURL! };
  const out = ".artifacts/day-blocking";
  const stamp = crypto.randomUUID().slice(0, 6);
  const { timezone: tz } = (await (await request.get("/api/preferences")).json()) as { timezone: string };
  const today = Temporal.Now.plainDateISO(tz);
  const post = async (path: string, data: Record<string, unknown>) =>
    (await request.post(path, { headers, data: { ...data, mutationId: crypto.randomUUID() } })).json();

  const title = `Offsite ${stamp}`;
  await post("/api/events", { title, start: today.toString(), end: today.add({ days: 1 }).toString(), allDay: true, timezone: tz, projectId: null, taskId: null, location: "" });
  for (let i = 0; i < 6; i++) await post("/api/tasks", { title: `Filler ${i} ${stamp}`, taskType: "Medium", executionDate: today.add({ days: 1 }).toString(), dayOrder: i });
  await post("/api/tasks", { title: `Untimed ${stamp}`, taskType: "Instant", executionDate: today.toString(), dayOrder: 0 });

  // Week: today marked, blocked day hatched and labelled, pill says Blocked.
  await page.goto("/calendar?view=week");
  const todayCell = page.locator(".calendar-day-cell.calendar-today");
  await expect(todayCell).toHaveCount(1);
  await expect(page.locator(".calendar-day-cell.is-blocked [data-blocked]")).toContainText(`Unavailable · ${title}`);
  await expect(page.locator(".calendar-capacity-pill.is-blocked")).toHaveText("Blocked");
  await expect(page.locator(".calendar-today-word").first()).toHaveText("Today");
  await page.screenshot({ path: `${out}/week.png`, fullPage: true });

  // Month: blocked label and today marker.
  await page.getByRole("button", { name: "Month", exact: true }).click();
  await expect(page.locator(".calendar-day-cell.is-blocked [data-blocked]")).toContainText(`Unavailable · ${title}`);
  await expect(page.locator(".calendar-day-cell.calendar-today .calendar-date-circle")).toHaveCount(1);
  await page.screenshot({ path: `${out}/month.png`, fullPage: true });

  // Agenda: one day, opens on today, all-day first, untimed group after.
  await page.goto("/calendar?view=agenda");
  await expect(page.locator(".agenda-heading .agenda-today-pill")).toHaveText("Today");
  await expect(page.locator(".agenda-capacity")).toHaveText(`Blocked by ${title}`);
  const allDay = page.getByRole("link", { name: new RegExp(`Event.*${title}`) });
  const untimed = page.getByRole("link", { name: new RegExp(`Task.*Untimed ${stamp}`) });
  await expect(allDay).toBeVisible();
  await expect(page.getByText("No time set")).toBeVisible();
  expect((await allDay.boundingBox())!.y).toBeLessThan((await untimed.boundingBox())!.y);
  await page.screenshot({ path: `${out}/agenda.png`, fullPage: true });

  // Next / previous / Today and arrow keys move one day.
  await page.getByRole("button", { name: "Next period" }).click();
  await expect(page.locator(".agenda-today-pill")).toHaveCount(0);
  await expect(page.locator(".agenda-capacity")).toHaveText(/free of |Day off/);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".agenda-heading h2")).toContainText(today.add({ days: 2 }).toLocaleString("en-GB", { day: "numeric", month: "long" }));
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".agenda-today-pill")).toHaveText("Today");
  await page.getByRole("button", { name: "Next period" }).click();
  await page.getByRole("button", { name: "Go to today" }).click();
  await expect(page.locator(".agenda-today-pill")).toHaveText("Today");

  // Today screen.
  await page.goto("/");
  await expect(page.getByText(`Today is blocked by ${title}`)).toBeVisible();
});
