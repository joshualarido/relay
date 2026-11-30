import { test, expect, type APIRequestContext, type Page } from "@playwright/test";

const PX_PER_MIN = 0.8, FIRST = 360;
const localHM = (iso: string, tz: string) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

async function post<T>(request: APIRequestContext, baseURL: string, path: string, data: object) {
  const res = await request.post(path, { headers: { origin: baseURL }, data: { ...data, mutationId: crypto.randomUUID() } });
  expect(res.ok()).toBe(true);
  return (await res.json()) as T;
}
const getEvent = async (request: APIRequestContext, id: string) =>
  (await (await request.get(`/api/events/${id}`)).json()) as { start: string; end: string; allDay: boolean; timezone: string };

async function dropFromPanel(page: Page, eventId: string, date: string) {
  const panel = page.getByRole("region", { name: "Schedule panel" });
  // Retry until the page is hydrated and the S shortcut is live.
  await expect(async () => {
    if (!(await panel.isVisible())) { await page.locator("body").click({ position: { x: 5, y: 5 } }); await page.keyboard.press("s"); }
    await expect(panel).toBeVisible({ timeout: 1000 });
  }).toPass();
  const item = panel.locator(`[data-schedule-item="event:${eventId}"]`);
  await expect(item).toBeVisible();
  const a = (await item.boundingBox())!;
  const b = (await page.locator(`.calendar-day-cell[data-date="${date}"]`).first().boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2 + 12, { steps: 4 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
  await page.mouse.up();
  const ruler = page.getByRole("dialog", { name: /^Set time for/ });
  await expect(ruler).toBeVisible();
  return ruler;
}

async function yFor(page: Page, minutes: number) {
  const box = (await page.locator("[data-time-ruler-track]").boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + (minutes - FIRST) * PX_PER_MIN + 1 };
}

test("time ruler: drop an event on a day, paint a range, chips, Esc keeps all-day, busy blocks", async ({ page, request, baseURL }, info) => {
  test.skip(info.project.name === "mobile", "Desktop spec");
  const s = crypto.randomUUID().slice(0, 6);
  const tz = "Asia/Jakarta";
  const paint = await post<{ id: string }>(request, baseURL!, "/api/events", { title: `Paint ${s}`, start: "", end: "", timezone: tz });
  const keep = await post<{ id: string }>(request, baseURL!, "/api/events", { title: `Keep ${s}`, start: "", end: "", timezone: tz });
  const chip = await post<{ id: string }>(request, baseURL!, "/api/events", { title: `Chip ${s}`, start: "", end: "", timezone: tz });
  // Busy 09:00–10:00 on the chip day, so the ghost (first free hour) starts at 10:00.
  await post(request, baseURL!, "/api/events", { title: `Busy ${s}`, allDay: false, start: "2027-03-11T02:00:00Z", end: "2027-03-11T03:00:00Z", timezone: tz });

  await page.goto("/calendar?date=2027-03-10&view=week");

  // Paint 10:00–11:30 by mouse.
  let ruler = await dropFromPanel(page, paint.id, "2027-03-10");
  const from = await yFor(page, 600), to = await yFor(page, 690);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  await expect(ruler).toHaveCount(0);
  await expect.poll(async () => { const e = await getEvent(request, paint.id); return e.allDay ? "all-day" : `${localHM(e.start, e.timezone)}-${localHM(e.end, e.timezone)}`; }).toBe("10:00-11:30");
  await page.reload();
  await expect(page.locator(`[data-calendar-record="event:${paint.id}"]`).first()).toContainText("10:00");

  // Esc keeps it all-day.
  ruler = await dropFromPanel(page, keep.id, "2027-03-10");
  await page.keyboard.press("Escape");
  await expect(ruler).toHaveCount(0);
  expect((await getEvent(request, keep.id)).allDay).toBe(true);

  // Busy time shows; chip 1h uses the ghost start.
  ruler = await dropFromPanel(page, chip.id, "2027-03-11");
  await expect(ruler.locator("[data-busy]")).toHaveCount(1);
  await expect(ruler.locator("[data-ghost]")).toContainText("10:00–11:00");
  await ruler.getByRole("button", { name: "1h", exact: true }).click();
  await expect.poll(async () => { const e = await getEvent(request, chip.id); return e.allDay ? "all-day" : `${localHM(e.start, e.timezone)}-${localHM(e.end, e.timezone)}`; }).toBe("10:00-11:00");
});

test("mobile time ruler: Set time in the event panel, tap start then tap end", async ({ page, request, baseURL }, info) => {
  test.skip(info.project.name !== "mobile", "Mobile spec");
  const s = crypto.randomUUID().slice(0, 6);
  const ev = await post<{ id: string }>(request, baseURL!, "/api/events", { title: `Tap ${s}`, allDay: true, start: "2027-03-12", end: "2027-03-13", timezone: "Asia/Jakarta" });
  await page.goto(`/calendar?date=2027-03-12&view=week&event=${ev.id}`);
  await page.getByRole("button", { name: "Set time", exact: true }).tap();
  const ruler = page.getByRole("dialog", { name: /^Set time for/ });
  await expect(ruler).toBeVisible();
  const a = await yFor(page, 600), b = await yFor(page, 660);
  await page.touchscreen.tap(a.x, a.y);
  await expect(ruler).toContainText("From 10:00");
  await page.touchscreen.tap(b.x, b.y);
  await expect(ruler).toHaveCount(0);
  await expect.poll(async () => { const e = await getEvent(request, ev.id); return e.allDay ? "all-day" : `${localHM(e.start, e.timezone)}-${localHM(e.end, e.timezone)}`; }).toBe("10:00-11:00");
});
