import { test, expect, type Locator, type Page } from "@playwright/test";

const markdown = [
  "Plan **the launch**",
  "",
  "## Steps",
  "- first *step*",
  "- [ ] not a checkbox",
  "1. numbered",
  "",
  "See [docs](https://example.com) and `npm run dev`. <b>raw</b>",
].join("\n");

test.beforeEach(({}, info) => { test.skip(info.project.name === "mobile", "Desktop spec"); });

async function expectCollapsedThenFormatted(page: Page, field: Locator, label: string) {
  await expect(field.getByRole("button", { name: `Expand ${label}` })).toHaveAttribute("aria-expanded", "false");
  await expect(field.locator(".description-summary")).toHaveText("Plan the launch");
  await expect(field.locator(".description-markdown")).toHaveCount(0);

  await field.getByRole("button", { name: `Expand ${label}` }).click();
  const body = field.locator(".description-markdown");
  await expect(body.locator("strong")).toHaveText("the launch");
  await expect(body.locator("h2")).toHaveText("Steps");
  await expect(body.locator("ul > li em")).toHaveText("step");
  await expect(body.locator("ol > li")).toHaveText("numbered");
  await expect(body.locator("code")).toHaveText("npm run dev");
  const link = body.getByRole("link", { name: "docs" });
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /noopener/);
  // No task lists and no raw HTML.
  await expect(body.locator("input")).toHaveCount(0);
  await expect(body.getByText("[ ] not a checkbox")).toBeVisible();
  await expect(body.locator("b")).toHaveCount(0);
}

test("task description: collapsed, formatted, Ctrl+B and list continuation save", async ({ page, request, baseURL }) => {
  const task = await (await request.post("/api/tasks", { headers: { origin: baseURL! }, data: { title: `Described ${crypto.randomUUID().slice(0, 6)}`, description: markdown, mutationId: crypto.randomUUID() } })).json();
  await page.goto(`/?task=${task.id}`);
  const field = page.locator(".detail-notes-section .description-field");
  await expectCollapsedThenFormatted(page, field, "task notes");

  // Clicking the rendered text edits it in the textarea.
  await field.locator(".description-markdown h2").click();
  const textarea = page.getByRole("textbox", { name: "task notes" });
  await expect(textarea).toHaveValue(markdown);
  await textarea.press("Control+End");
  await textarea.pressSequentially("\n- alpha");
  await textarea.press("Enter");
  await textarea.pressSequentially("beta");
  await textarea.press("Enter");
  await textarea.press("Enter"); // empty item ends the list
  await textarea.pressSequentially("bold");
  for (let i = 0; i < 4; i++) await textarea.press("Shift+ArrowLeft");
  await textarea.press("Control+b");
  const expected = `${markdown}\n- alpha\n- beta\n**bold**`;
  await expect(textarea).toHaveValue(expected);
  await textarea.press("Control+Enter");
  await expect(page.getByText("Notes saved.").first()).toBeVisible();
  await expect.poll(async () => (await (await request.get(`/api/tasks/${task.id}`)).json()).description).toBe(expected);
  await expect(field.locator(".description-markdown strong").last()).toHaveText("bold");
});

test("project description on the board starts collapsed and expands to Markdown", async ({ page, request, baseURL }) => {
  const project = await (await request.post("/api/projects", { headers: { origin: baseURL! }, data: { name: `Described project ${crypto.randomUUID().slice(0, 6)}`, description: markdown, mutationId: crypto.randomUUID() } })).json();
  await page.goto(`/projects?project=${project.id}`);
  await expectCollapsedThenFormatted(page, page.locator(".description-field.board-description"), "project description");
});

test("event description starts collapsed and expands to Markdown", async ({ page, request, baseURL }) => {
  const event = await (await request.post("/api/events", { headers: { origin: baseURL! }, data: {
    title: `Described event ${crypto.randomUUID().slice(0, 6)}`, description: markdown, allDay: true, start: "2027-02-10", end: "2027-02-11", timezone: "Asia/Jakarta", mutationId: crypto.randomUUID(),
  } })).json();
  await page.goto(`/calendar?event=${event.id}&date=2027-02-10`);
  await expectCollapsedThenFormatted(page, page.locator(".detail-notes-section .description-field"), "event notes");
});
