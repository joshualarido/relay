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

export type Alerts = {
  count: number;
  unscheduled: { total: number; tasks: AlertTask[] };
  overdue: AlertTask[];
  deadlineRisk: AlertProject[];
  stalled: AlertProject[];
};

const UNSCHEDULED_TOP = 5;
const PROJECT_TASKS = 3;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const inDays = (n: number) => (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

/** Badge total: unscheduled backlog + overdue + undated tasks on projects due within the window. */
export function alertBadgeCount(state: NeglectedState): number {
  const deadlineRisk = state.upcomingProjectDeadlines.reduce((n, p) => n + p.unplannedTaskCount, 0);
  return state.summary.unplannedTaskCount + state.summary.overdueCount + deadlineRisk;
}

/**
 * Shapes the neglected state into panel sections. `tasks` and `projects` are the same live
 * (non-archived) lists the service reads; they only fill in the rows the summary counts.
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

  // Same rule as summary.unplannedTaskCount: open tasks with no planned day.
  const backlog = tasks.filter((t) => t.status !== "Done" && !t.executionDate);
  const unscheduledTasks = backlog
    .map((t) => ({ t, deadline: deadlineOf(t.projectId) }))
    .sort((a, b) =>
      a.deadline && b.deadline ? a.deadline.localeCompare(b.deadline) || byOrder(a.t, b.t)
        : a.deadline ? -1 : b.deadline ? 1 : byOrder(a.t, b.t))
    .slice(0, UNSCHEDULED_TOP)
    .map(({ t, deadline }) => row(t, deadline ? `Project due ${formatDay(deadline)}` : ""));

  const projectTasks = (projectId: string, undatedOnly: boolean) =>
    tasks.filter((t) => t.projectId === projectId && t.status !== "Done" && (!undatedOnly || !t.executionDate)).sort(byOrder);

  return {
    count: alertBadgeCount(state),
    unscheduled: { total: state.summary.unplannedTaskCount, tasks: unscheduledTasks },
    overdue: state.overdueTasks.map((t) => ({
      id: t.id, title: t.title, projectName: t.projectName, revision: t.revision, dueDate: t.dueDate, dueAt: t.dueAt,
      meta: `${plural(t.daysOverdue, "day")} overdue`,
    })),
    deadlineRisk: state.upcomingProjectDeadlines
      .filter((p) => p.unplannedTaskCount > 0)
      .map((p) => ({
        id: p.id,
        name: p.name,
        meta: `Due ${inDays(p.daysUntilDeadline)} · ${plural(p.unplannedTaskCount, "undated task")}`,
        tasks: projectTasks(p.id, true).slice(0, PROJECT_TASKS).map((t) => row(t, "")),
      })),
    stalled: state.stalledActiveProjects.map((p) => {
      // Undated work first: it is the most likely next step to pick up.
      const open = projectTasks(p.id, false).sort((a, b) => Number(Boolean(a.executionDate)) - Number(Boolean(b.executionDate)));
      return {
        id: p.id,
        name: p.name,
        meta: `No movement for ${plural(p.daysSinceMovement, "day")}`,
        tasks: open.slice(0, 1).map((t) => row(t, "Next task")),
      };
    }),
  };
}

function formatDay(date: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}
