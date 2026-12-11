/**
 * Project grouping for a day's queue. Switching between projects has a real cost,
 * so a day should finish one or two projects rather than nudge five forward.
 * Pure: no database access; callers resolve minutes and deadlines first.
 */
import { taskMinutes, type TaskTypeMinutes } from "./capacity";
import { dateInTimezone } from "./dates";
import type { Project, Task } from "./db/schema";

export type GroupableTask = { id: string; projectId: string | null };

export type QueueGroup<T extends GroupableTask> = {
  /** null for a loose task (no project); loose tasks are always their own group. */
  projectId: string | null;
  tasks: T[];
};

/** Runs of consecutive same-project tasks become one group; each loose task is its own group. */
export function groupQueue<T extends GroupableTask>(tasks: readonly T[]): QueueGroup<T>[] {
  const groups: QueueGroup<T>[] = [];
  for (const task of tasks) {
    const last = groups[groups.length - 1];
    if (task.projectId && last && last.projectId === task.projectId) last.tasks.push(task);
    else groups.push({ projectId: task.projectId, tasks: [task] });
  }
  return groups;
}

export type SwitchCount = { projectsTouched: number; projectSwitches: number };

/** Distinct projects in the queue and how often the queue changes project. Loose tasks are ignored. */
export function countSwitches(tasks: readonly GroupableTask[]): SwitchCount {
  const ids = tasks.map((t) => t.projectId).filter((id): id is string => Boolean(id));
  let projectSwitches = 0;
  for (let i = 1; i < ids.length; i++) if (ids[i] !== ids[i - 1]) projectSwitches++;
  return { projectsTouched: new Set(ids).size, projectSwitches };
}

export type PlanTask = GroupableTask & {
  status: string;
  important: boolean | null;
  minutes: number;
  /** The task's own due date (YYYY-MM-DD), if any. */
  due?: string | null;
};

/** A project with its deadline resolved to a local date (YYYY-MM-DD). */
export type PlanProject = { id: string; name: string; deadline: string | null };

export type FocusDay = {
  workingMinutes: number;
  eventMinutes: number;
  usableMinutes: number;
  /** The day's planned tasks. */
  tasks: readonly PlanTask[];
  projects: readonly PlanProject[];
};

export type FocusProject = { id: string; name: string };

/** Under this much usable time a day gets one focus project. */
export const SHORT_DAY_MINUTES = 5 * 60;

/** How many projects a day can focus on: 1 when short or mostly events, otherwise 2. */
export function focusCount(day: Pick<FocusDay, "workingMinutes" | "eventMinutes" | "usableMinutes">): 1 | 2 {
  const mostlyEvents = day.workingMinutes > 0 && day.eventMinutes * 2 > day.workingMinutes;
  return day.usableMinutes < SHORT_DAY_MINUTES || mostlyEvents ? 1 : 2;
}

type ProjectRank = { id: string; important: number; deadline: string | null; minutes: number; firstIndex: number };

function rankProjects(tasks: readonly PlanTask[], projects: readonly PlanProject[]): ProjectRank[] {
  const deadlines = new Map(projects.map((p) => [p.id, p.deadline]));
  const ranks = new Map<string, ProjectRank>();
  tasks.forEach((t, index) => {
    if (!t.projectId || !deadlines.has(t.projectId)) return;
    const rank = ranks.get(t.projectId) ?? { id: t.projectId, important: 0, deadline: deadlines.get(t.projectId) ?? null, minutes: 0, firstIndex: index };
    if (t.important && t.status !== "Done") rank.important++;
    rank.minutes += t.minutes;
    ranks.set(t.projectId, rank);
  });
  return [...ranks.values()].sort(
    (a, b) =>
      b.important - a.important ||
      compareDates(a.deadline, b.deadline) ||
      b.minutes - a.minutes ||
      a.firstIndex - b.firstIndex,
  );
}

/** Nearest date first; no date sorts last. */
function compareDates(a: string | null | undefined, b: string | null | undefined): number {
  if (a && b) return a.localeCompare(b);
  return a ? -1 : b ? 1 : 0;
}

/**
 * Suggest the day's focus projects among the projects it already touches: by ★ open tasks,
 * then nearest project deadline, then most planned minutes that day.
 */
export function suggestFocusProjects(day: FocusDay): FocusProject[] {
  const names = new Map(day.projects.map((p) => [p.id, p.name]));
  return rankProjects(day.tasks, day.projects)
    .slice(0, focusCount(day))
    .map((r) => ({ id: r.id, name: names.get(r.id)! }));
}

export type DayFocus = SwitchCount & { focusCount: 1 | 2; focusProjects: FocusProject[] };

/** Switch counts plus focus suggestion for one day. `tasks` must be in queue order. */
export function dayFocus(day: FocusDay): DayFocus {
  return { ...countSwitches(day.tasks), focusCount: focusCount(day), focusProjects: suggestFocusProjects(day) };
}

/**
 * Order tasks by project block (focus projects first, then the rest ranked like focus
 * candidates, loose tasks last); inside a block ★ first, then nearest due date, then
 * shortest first. Ties keep the current order.
 */
export function orderGroupedByProject<T extends PlanTask>(
  tasks: readonly T[],
  projects: readonly PlanProject[],
  focusProjectIds: readonly string[] = [],
): T[] {
  const ranked = rankProjects(tasks, projects).map((r) => r.id);
  const blockOrder = [...focusProjectIds.filter((id) => ranked.includes(id)), ...ranked.filter((id) => !focusProjectIds.includes(id))];
  const blockIndex = (t: T) => {
    const i = t.projectId ? blockOrder.indexOf(t.projectId) : -1;
    return i < 0 ? blockOrder.length : i;
  };
  return tasks
    .map((task, index) => ({ task, index }))
    .sort(
      (a, b) =>
        blockIndex(a.task) - blockIndex(b.task) ||
        Number(Boolean(b.task.important)) - Number(Boolean(a.task.important)) ||
        compareDates(a.task.due, b.task.due) ||
        a.task.minutes - b.task.minutes ||
        a.index - b.index,
    )
    .map(({ task }) => task);
}

/**
 * Move a contiguous block of ids (one task, or a whole group) onto a drop target.
 * `target` is the unit dropped on: a single task id, or every id of a group when
 * dropped on its header. Moving down lands after the target, moving up lands before it;
 * a single task dropped on a group header joins the top of that group.
 */
export function moveQueueBlock(order: readonly string[], block: readonly string[], target: readonly string[], targetIsGroup = false): string[] {
  if (block.length === 0 || target.length === 0 || target.some((id) => block.includes(id))) return [...order];
  const from = order.indexOf(block[0]!);
  const to = order.indexOf(target[0]!);
  if (from < 0 || to < 0) return [...order];
  const rest = order.filter((id) => !block.includes(id));
  const movingDown = to > from;
  const joinsGroupTop = targetIsGroup && block.length === 1;
  const at = movingDown && !joinsGroupTop ? rest.indexOf(target[target.length - 1]!) + 1 : rest.indexOf(target[0]!);
  return [...rest.slice(0, at), ...block, ...rest.slice(at)];
}

/** Adapt a task row for the grouping helpers. */
export function toPlanTask<T extends Task>(task: T, weights: TaskTypeMinutes, timezone: string): T & PlanTask {
  const due = task.dueDate ?? (task.dueAt ? dateInTimezone(task.dueAt, task.timezone ?? timezone) : null);
  return Object.assign({}, task, { minutes: taskMinutes(task, weights), due });
}

/** Adapt a project row: its deadline as a local date. */
export function toPlanProject(project: Project, timezone: string): PlanProject {
  const deadline = project.deadline ?? (project.deadlineAt ? dateInTimezone(project.deadlineAt, project.deadlineTimezone ?? timezone) : null);
  return { id: project.id, name: project.name, deadline };
}
