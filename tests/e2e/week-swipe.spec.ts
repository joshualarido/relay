import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { Temporal } from "temporal-polyfill";
import { formatVisibleRange } from "../../src/lib/calendar-range";

const outDir = "docs/week-swipe-screens";
const heading = (page: Page) => page.locator(".calendar-controls h2");
const firstDay = async (page: Page) => (await page.locator(".calendar-day-cell[data-date]").first().getAttribute("data-date"))!;
const weekLabel = (start: string) => formatVisibleRange(start, Temporal.PlainDate.from(start).add({ days: 7 }).toString(), "Week");

async function expectWeekHeader(page: Page) {
  await expect(page.locator(".calendar-day-cell[data-date]")).toHaveCount(7);
  const start = await firstDay(page);
  await expect(heading(page)).toHaveText(weekLabel(start));
  return start;
}

test("Week and Month step with arrows and trackpad swipe; header shows the range", async ({ page }, info) => {
  test.skip(info.project.name === "mobile", "Desktop keyboard and trackpad");
  mkdirSync(outDir, { recursive: true });
  await page.goto("/calendar?view=week");
  const start = await expectWeekHeader(page);
  await page.screenshot({ path: `${outDir}/week-header.png` });
  const plus = (days: number) => Temporal.PlainDate.from(start).add({ days }).toString();

  // Arrow keys step one week; up/down never change the period.
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("ArrowRight");
  await expect(heading(page)).toHaveText(weekLabel(plus(7)));
  await page.keyboard.press("ArrowLeft");
  await expect(heading(page)).toHaveText(weekLabel(start));
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await expect(heading(page)).toHaveText(weekLabel(start));

  // Trackpad: swiping content left (positive deltaX) goes forward, right goes back.
  const frame = page.locator(".calendar-frame");
  const box = (await frame.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 80);
  await page.mouse.wheel(200, 0);
  await expect(heading(page)).toHaveText(weekLabel(plus(7)));
  await page.waitForTimeout(500);
  await page.mouse.wheel(-200, 0);
  await expect(heading(page)).toHaveText(weekLabel(start));
  await page.waitForTimeout(500);

  // A vertical scroll and a small horizontal nudge never change the week.
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(400);
  await page.mouse.wheel(30, 0);
  await page.waitForTimeout(400);
  await expect(heading(page)).toHaveText(weekLabel(start));

  // Month: header shows the month; swipe and arrows step one month.
  await page.getByRole("button", { name: "Month", exact: true }).click();
  const month = (offset: number) => {
    const d = Temporal.PlainDate.from(start).add({ days: 3 }).with({ day: 1 }).add({ months: offset });
    return formatVisibleRange(d.toString(), d.add({ months: 1 }).toString(), "Month");
  };
  await expect(heading(page)).toHaveText(month(0));
  await page.mouse.move(box.x + box.width / 2, box.y + 80);
  await page.mouse.wheel(200, 0);
  await expect(heading(page)).toHaveText(month(1));
  await page.screenshot({ path: `${outDir}/month-after-swipe.png` });
  await page.keyboard.press("ArrowLeft");
  await expect(heading(page)).toHaveText(month(0));
});

test("touch flick steps the week on mobile", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "Touch only");
  await page.goto("/calendar?view=week");
  const start = await expectWeekHeader(page);
  const box = (await page.locator(".calendar-frame").boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const flick = async (fromX: number, toX: number) => {
    const y = box.y + 40;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: fromX, y }] });
    for (let i = 1; i <= 5; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: fromX + ((toX - fromX) * i) / 5, y }] });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await flick(box.x + box.width - 40, box.x + 40);
  await expect(heading(page)).toHaveText(weekLabel(Temporal.PlainDate.from(start).add({ days: 7 }).toString()));
  await expect(page).toHaveURL(/date=/);
  await page.waitForTimeout(600);
  await flick(box.x + 40, box.x + box.width - 40);
  await expect(heading(page)).toHaveText(weekLabel(start));
});
