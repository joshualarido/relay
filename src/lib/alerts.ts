import type { Project, Task } from "./db/schema";
import { dateInTimezone } from "./dates";
import type { NeglectedState } from "../services/planning";

/** A task row in the alerts panel: enough to show it and move it to a day. */
export type AlertTask = {
  id: string;
  title: string;
  projectName: string | null;
  revision: number;
  dueDate: string | null;
  dueAt: string | null;
  /** Short context line, e.g. "3 days overdue". */
  meta: string;
};

export type AlertProject = { id: string; name: string; meta: string; tasks: AlertTask[] };

/** Sections in render and priority order; a task appears in only one of them. */
export type Alerts = {
  count: number;
  overdue: AlertTask[];
  deadlineRisk: AlertProject[];
  unscheduled: { total: number; tasks: AlertTask[] };
  stalled: AlertProject[];
};

const UNSCHEDULED_TOP = 5;
const PROJECT_TASKS = 3;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const inDays = (n: number) => (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

/**
 * Badge total: unique tasks across Overdue, Deadline risk and Unscheduled, plus stalled projects.
 * Every open task with no planned day is in the backlog count (deadline-risk tasks included), so
 * only overdue tasks that do have a planned day add to it.
 */
export function alertBadgeCount(state: NeglectedState): number {
  const datedOverdue = state.overdueTasks.filter((t) => t.executionDate).length;
  return state.summary.unplannedTaskCount + datedOverdue + state.summary.stalledActiveProjectCount;
}

/**
 * Shapes the neglected state into panel sections. Each task shows once, in its highest section:
 * Overdue, then Deadline risk, then Unscheduled, then a stalled project's next task.
 * `tasks` and `projects` are the same live (non-archived) lists the service reads.
 */
export function buildAlerts(state: NeglectedState, tasks: Task[], projects: Project[]): Alerts {
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const deadlineOf = (projectId: string | null) => {
    const p = projectId ? projectById.get(projectId) : undefined;
    if (!p) return null;
    return p.deadline ?? (p.deadlineAt ? dateInTimezone(p.deadlineAt, p.deadlineTimezone ?? state.timezone) : null);
  };
  const row = (t: Task, meta: string): AlertTask => ({
    id: t.id,
    title: t.title,
    projectName: t.projectId ? (projectById.get(t.projectId)?.name ?? null) : null,
    revision: t.revision,
    dueDate: t.dueDate,
    dueAt: t.dueAt,
    meta,
  });
  const byOrder = (a: Task, b: Task) => a.position - b.position || a.createdAt.localeCompare(b.createdAt);

  // 1. Overdue.
  const overdue: AlertTask[] = state.overdueTasks.map((t) => ({
    id: t.id, title: t.title, projectName: t.projectName, revision: t.revision, dueDate: t.dueDate, dueAt: t.dueAt,
    meta: `${plural(t.daysOverdue, "day")} overdue`,
  }));
  const claimed = new Set(overdue.map((t) => t.id));
  // Same rule as summary.unplannedTaskCount: open tasks with no planned day.
  const backlog = tasks.filter((t) => t.status !== "Done" && !t.executionDate && !claimed.has(t.id)).sort(byOrder);

  // 2. Deadline risk: undated tasks on projects due within the window.
  const deadlineRisk: AlertProject[] = [];
  for (const p of state.upcomingProjectDeadlines) {
    const undated = backlog.filter((t) => t.projectId === p.id);
    if (!undated.length) continue;
    undated.forEach((t) => claimed.add(t.id));
    deadlineRisk.push({
      id: p.id,
      name: p.name,
      meta: `Due ${inDays(p.daysUntilDeadline)} · ${plural(undated.length, "undated task")}`,
      tasks: undated.slice(0, PROJECT_TASKS).map((t) => row(t, "")),
    });
  }

  // 3. Unscheduled: the rest of the backlog, nearest project deadline first.
  const rest = backlog.filter((t) => !claimed.has(t.id));
  const unscheduledTasks = rest
    .map((t) => ({ t, deadline: deadlineOf(t.projectId) }))
    .sort((a, b) =>
      a.deadline && b.deadline ? a.deadline.localeCompare(b.deadline) || byOrder(a.t, b.t)
        : a.deadline ? -1 : b.deadline ? 1 : byOrder(a.t, b.t))
    .slice(0, UNSCHEDULED_TOP)
    .map(({ t, deadline }) => row(t, deadline ? `Project due ${formatDay(deadline)}` : ""));

  // 4. Stalled projects, with a next task that is not already listed above.
  const shown = new Set([...overdue, ...deadlineRisk.flatMap((p) => p.tasks), ...unscheduledTasks].map((t) => t.id));
  const stalled = state.stalledActiveProjects.map((p) => {
    // Undated work first: it is the most likely next step to pick up.
    const next = tasks
      .filter((t) => t.projectId === p.id && t.status !== "Done" && !shown.has(t.id))
      .sort((a, b) => Number(Boolean(a.executionDate)) - Number(Boolean(b.executionDate)) || byOrder(a, b))
      .slice(0, 1);
    return { id: p.id, name: p.name, meta: `No movement for ${plural(p.daysSinceMovement, "day")}`, tasks: next.map((t) => row(t, "Next task")) };
  });

  return {
    count: alertBadgeCount(state),
    overdue,
    deadlineRisk,
    unscheduled: { total: rest.length, tasks: unscheduledTasks },
    stalled,
  };
}

function formatDay(date: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}
