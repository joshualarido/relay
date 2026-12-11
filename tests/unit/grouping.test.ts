import { describe, expect, it } from "vitest";
import {
  countSwitches,
  focusCount,
  groupQueue,
  moveQueueBlock,
  orderGroupedByProject,
  suggestFocusProjects,
  type PlanProject,
  type PlanTask,
} from "@/lib/grouping";

const t = (id: string, projectId: string | null, extra: Partial<PlanTask> = {}): PlanTask => ({
  id, projectId, status: "To do", important: null, minutes: 45, ...extra,
});

const projects: PlanProject[] = [
  { id: "a", name: "Artefak IG", deadline: null },
  { id: "b", name: "Talentor", deadline: "2026-12-20" },
  { id: "c", name: "Relay", deadline: "2026-12-14" },
];

describe("groupQueue", () => {
  it("merges consecutive same-project runs and keeps loose tasks apart", () => {
    const groups = groupQueue([t("1", "a"), t("2", "a"), t("3", null), t("4", null), t("5", "b"), t("6", "a")]);
    expect(groups.map((g) => [g.projectId, g.tasks.map((x) => x.id)])).toEqual([
      ["a", ["1", "2"]],
      [null, ["3"]],
      [null, ["4"]],
      ["b", ["5"]],
      ["a", ["6"]],
    ]);
  });
});

describe("countSwitches", () => {
  it("counts distinct projects and changes, ignoring loose tasks", () => {
    expect(countSwitches([t("1", "a"), t("2", null), t("3", "a"), t("4", "b"), t("5", "a")])).toEqual({
      projectsTouched: 2,
      projectSwitches: 2,
    });
    expect(countSwitches([t("1", null)])).toEqual({ projectsTouched: 0, projectSwitches: 0 });
  });
});

describe("suggestFocusProjects", () => {
  const tasks = [
    t("1", "a", { minutes: 120 }),
    t("2", "b", { important: true }),
    t("3", "c"),
    t("4", "c", { minutes: 15 }),
  ];

  it("suggests 1 project on a short day", () => {
    const day = { workingMinutes: 240, eventMinutes: 0, usableMinutes: 240, tasks, projects };
    expect(focusCount(day)).toBe(1);
    expect(suggestFocusProjects(day)).toEqual([{ id: "b", name: "Talentor" }]);
  });

  it("suggests 1 project when events take most of the window", () => {
    expect(focusCount({ workingMinutes: 600, eventMinutes: 320, usableMinutes: 280 })).toBe(1);
    expect(focusCount({ workingMinutes: 720, eventMinutes: 380, usableMinutes: 340 })).toBe(1);
  });

  it("suggests 2 projects on a full day: ★ first, then nearest deadline", () => {
    const day = { workingMinutes: 480, eventMinutes: 60, usableMinutes: 420, tasks, projects };
    expect(focusCount(day)).toBe(2);
    expect(suggestFocusProjects(day).map((p) => p.name)).toEqual(["Talentor", "Relay"]);
  });

  it("falls back to most planned minutes when ★ and deadlines tie", () => {
    const flat = projects.map((p) => ({ ...p, deadline: null }));
    const day = { workingMinutes: 480, eventMinutes: 0, usableMinutes: 480, tasks: tasks.map((x) => ({ ...x, important: null })), projects: flat };
    expect(suggestFocusProjects(day).map((p) => p.id)).toEqual(["a", "c"]);
  });

  it("ignores done ★ tasks and returns nothing without projects", () => {
    const day = { workingMinutes: 480, eventMinutes: 0, usableMinutes: 480, projects, tasks: [t("1", "b", { important: true, status: "Done" }), t("2", "c")] };
    expect(suggestFocusProjects(day)[0]!.id).toBe("c");
    expect(suggestFocusProjects({ ...day, tasks: [t("3", null)] })).toEqual([]);
  });
});

describe("orderGroupedByProject", () => {
  it("puts focus projects first, then ★, due date and size inside each block, loose last", () => {
    const tasks = [
      t("loose", null),
      t("a-big", "a", { minutes: 90 }),
      t("c-1", "c"),
      t("a-small", "a", { minutes: 15 }),
      t("a-star", "a", { important: true, minutes: 90 }),
      t("a-due", "a", { due: "2026-12-12", minutes: 90 }),
    ];
    expect(orderGroupedByProject(tasks, projects, ["a"]).map((x) => x.id)).toEqual([
      "a-star", "a-due", "a-small", "a-big", "c-1", "loose",
    ]);
  });
});

describe("moveQueueBlock", () => {
  const order = ["1", "2", "3", "4", "5"];
  it("moves a group block down after the target and up before it", () => {
    expect(moveQueueBlock(order, ["1", "2"], ["4"])).toEqual(["3", "4", "1", "2", "5"]);
    expect(moveQueueBlock(order, ["4", "5"], ["2"])).toEqual(["1", "4", "5", "2", "3"]);
  });
  it("moves a group past a whole group when dropped on its header", () => {
    expect(moveQueueBlock(order, ["1", "2"], ["3", "4"], true)).toEqual(["3", "4", "1", "2", "5"]);
  });
  it("puts a single task at the top of a group when dropped on its header", () => {
    expect(moveQueueBlock(order, ["1"], ["3", "4"], true)).toEqual(["2", "1", "3", "4", "5"]);
    expect(moveQueueBlock(order, ["5"], ["3", "4"], true)).toEqual(["1", "2", "5", "3", "4"]);
  });
  it("does nothing when dropped onto itself", () => {
    expect(moveQueueBlock(order, ["1", "2"], ["2"])).toEqual(order);
  });
});
