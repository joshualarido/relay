import { Temporal } from "temporal-polyfill";
import type { Event, Project, Task } from "./db/schema";
import { isLive } from "./live-tasks";
import { dateOnlySchema, instantToLocal, localToInstant } from "./dates";

export const WORKING_HOURS_START = 9;
export const WORKING_HOURS_END = 18;
export const NO_PROJECT_KEY = "__none__";

export type ScheduleTaskGroup = {
  key: string;
  name: string;
  tasks: Task[];
};

export type ScheduleDropTarget =
  | { kind: "time"; startInstant: string }
  | { kind: "day"; date: string };

export type ScheduleDropAction =
  | {
      endpoint: `/api/tasks/${string}`;
      method: "PATCH";
      entityKey: string;
      payload: {
        executionDate: string;
        expectedRevision: number;
      };
    }
  | {
      endpoint: `/api/events/${string}`;
      method: "PATCH";
      entityKey: string;
      payload: {
        start: string;
        end: string;
        allDay: boolean;
        timezone: string;
        expectedRevision: number;
      };
    }
  | {
      endpoint: `/api/projects/${string}`;
      method: "PATCH";
      entityKey: string;
      payload: {
        deadline: string;
        deadlineAt: null;
        deadlineTimezone: null;
        expectedRevision: number;
      };
    };

export function isWorkingHour(hour: number): boolean {
  return hour >= WORKING_HOURS_START && hour < WORKING_HOURS_END;
}

/**
 * Open tasks with no linked events, grouped by project with "No project" first.
 * `includeTaskIds` keeps highlighted or Shift+dropped tasks visible even if they already have an event.
 */
export function groupUnscheduledTasks(
  tasks: readonly Task[],
  projects: readonly Project[],
  events: readonly Event[],
  options?: {
    query?: string;
    includeTaskIds?: ReadonlySet<string>;
  },
): ScheduleTaskGroup[] {
  const scheduledTaskIds = new Set<string>();
  for (const e of events) {
    if (e.taskId && !e.deletedAt) scheduledTaskIds.add(e.taskId);
  }
  const q = options?.query?.trim().toLowerCase() ?? "";
  const include = options?.includeTaskIds;
  const projectMap = new Map(projects.map((p) => [p.id, p]));

  const eligible = tasks.filter((t) => {
    if (!isLive(t) || t.status === "Done") return false;
    const forceInclude = include?.has(t.id) ?? false;
    if (!forceInclude && Boolean(t.executionDate)) return false;
    if (!q) return true;
    const projectName = t.projectId ? (projectMap.get(t.projectId)?.name ?? "") : "No project";
    return t.title.toLowerCase().includes(q) || projectName.toLowerCase().includes(q);
  });

  const byKey = new Map<string, Task[]>();
  for (const t of eligible) {
    const key = t.projectId && projectMap.has(t.projectId) ? t.projectId : NO_PROJECT_KEY;
    const list = byKey.get(key);
    if (list) list.push(t);
    else byKey.set(key, [t]);
  }

  const groups: ScheduleTaskGroup[] = [];
  const noProject = byKey.get(NO_PROJECT_KEY);
  if (noProject && noProject.length > 0) {
    groups.push({ key: NO_PROJECT_KEY, name: "No project", tasks: noProject });
  }
  for (const p of projects) {
    const list = byKey.get(p.id);
    if (list && list.length > 0) {
      groups.push({ key: p.id, name: p.name, tasks: list });
    }
  }
  return groups;
}

/** Open tasks with no deadline (`dueDate === null && dueAt === null`), grouped by project with "No project" first. */
export function groupDatelessTasks(
  tasks: readonly Task[],
  projects: readonly Project[],
  options?: {
    query?: string;
  },
): ScheduleTaskGroup[] {
  const q = options?.query?.trim().toLowerCase() ?? "";
  const projectMap = new Map(projects.map((p) => [p.id, p]));

  const eligible = tasks.filter((t) => {
    if (!isLive(t) || t.status === "Done") return false;
    if (t.dueDate !== null || t.dueAt !== null) return false;
    if (!q) return true;
    const projectName = t.projectId ? (projectMap.get(t.projectId)?.name ?? "") : "No project";
    return t.title.toLowerCase().includes(q) || projectName.toLowerCase().includes(q);
  });

  const byKey = new Map<string, Task[]>();
  for (const t of eligible) {
    const key = t.projectId && projectMap.has(t.projectId) ? t.projectId : NO_PROJECT_KEY;
    const list = byKey.get(key);
    if (list) list.push(t);
    else byKey.set(key, [t]);
  }

  const groups: ScheduleTaskGroup[] = [];
  const noProject = byKey.get(NO_PROJECT_KEY);
  if (noProject && noProject.length > 0) {
    groups.push({ key: NO_PROJECT_KEY, name: "No project", tasks: noProject });
  }
  for (const p of projects) {
    const list = byKey.get(p.id);
    if (list && list.length > 0) {
      groups.push({ key: p.id, name: p.name, tasks: list });
    }
  }
  return groups;
}

/** Non-archived, non-Done projects with no deadline. */
export function listDatelessProjects(
  projects: readonly Project[],
  query = "",
): Project[] {
  const q = query.trim().toLowerCase();
  return projects.filter((p) => {
    if (p.deletedAt || p.archivedAt || p.status === "Done" || Boolean(p.deadline || p.deadlineAt)) return false;
    if (!q) return true;
    return p.name.toLowerCase().includes(q);
  });
}

/** Add minutes to an ISO instant, preserving exact elapsed duration across DST. */
export function addMinutesInstant(startInstant: string, minutes = 60): string {
  return Temporal.Instant.from(startInstant).add({ minutes }).toString();
}

/** Exclusive next calendar date for a 1-day all-day event. */
export function nextCalendarDate(date: string): string {
  dateOnlySchema.parse(date);
  return Temporal.PlainDate.from(date).add({ days: 1 }).toString();
}

/** Non-deleted events with no scheduled start/end yet. */
export function listUnscheduledEvents(events: readonly Event[], query = ""): Event[] {
  const q = query.trim().toLowerCase();
  return events.filter((e) => {
    if (e.deletedAt || e.start) return false;
    return !q || e.title.toLowerCase().includes(q);
  });
}

/** Move an instant to another calendar date, keeping its local time of day in `timezone`. */
export function moveInstantToDate(instant: string, date: string, timezone: string): string {
  dateOnlySchema.parse(date);
  const from = Temporal.Instant.from(new Date(instant).toISOString()).toZonedDateTimeISO(timezone);
  return Temporal.PlainDate.from(date)
    .toZonedDateTime({ timeZone: timezone, plainTime: from.toPlainTime() })
    .toInstant()
    .toString();
}

/** Build the server mutation for dropping an unscheduled event onto a time slot or day/all-day row. */
export function buildEventDropAction(
  ev: Pick<Event, "id" | "revision"> & Partial<Pick<Event, "start" | "end" | "allDay">>,
  target: ScheduleDropTarget,
  timezone: string,
): ScheduleDropAction {
  // A timed event dropped onto a day keeps its time of day and duration (there is no time grid).
  if (target.kind === "day" && ev.start && ev.end && !ev.allDay) {
    const duration = Date.parse(ev.end) - Date.parse(ev.start);
    const start = Temporal.Instant.from(moveInstantToDate(ev.start, target.date, timezone));
    return {
      endpoint: `/api/events/${ev.id}`,
      method: "PATCH",
      entityKey: `event:${ev.id}`,
      payload: {
        start: start.toString(),
        end: start.add({ milliseconds: duration }).toString(),
        allDay: false,
        timezone,
        expectedRevision: ev.revision,
      },
    };
  }
  if (target.kind === "time") {
    const start = Temporal.Instant.from(target.startInstant).toString();
    const end = addMinutesInstant(start, 60);
    return {
      endpoint: `/api/events/${ev.id}`,
      method: "PATCH",
      entityKey: `event:${ev.id}`,
      payload: {
        start,
        end,
        allDay: false,
        timezone,
        expectedRevision: ev.revision,
      },
    };
  }
  dateOnlySchema.parse(target.date);
  return {
    endpoint: `/api/events/${ev.id}`,
    method: "PATCH",
    entityKey: `event:${ev.id}`,
    payload: {
      start: target.date,
      end: nextCalendarDate(target.date),
      allDay: true,
      timezone,
      expectedRevision: ev.revision,
    },
  };
}

/** Build the server mutation for dropping a task onto a day (sets executionDate; time slots are disallowed). */
export function buildTaskDropAction(
  task: Pick<Task, "id" | "title" | "revision"> & { taskType?: Task["taskType"] | null },
  target: ScheduleDropTarget,
): ScheduleDropAction | null {
  if (target.kind !== "day") return null;
  dateOnlySchema.parse(target.date);
  return {
    endpoint: `/api/tasks/${task.id}`,
    method: "PATCH",
    entityKey: `task:${task.id}`,
    payload: {
      executionDate: target.date,
      expectedRevision: task.revision,
    },
  };
}

/** Build the server mutation for dropping a project. Returns null for time slots (disallowed). */
export function buildProjectDropAction(
  project: Pick<Project, "id" | "revision">,
  target: ScheduleDropTarget,
): ScheduleDropAction | null {
  if (target.kind !== "day") return null;
  dateOnlySchema.parse(target.date);
  return {
    endpoint: `/api/projects/${project.id}`,
    method: "PATCH",
    entityKey: `project:${project.id}`,
    payload: {
      deadline: target.date,
      deadlineAt: null,
      deadlineTimezone: null,
      expectedRevision: project.revision,
    },
  };
}

/** Compute the validated `end` value for an event edge resize, without altering start/allDay/links. */
export function buildEventResizeEnd(
  event: Pick<Event, "allDay" | "start">,
  resizedEnd: { endStr: string; endDate: Date | null },
): string | null {
  if (event.allDay) {
    const nextEnd = resizedEnd.endStr.slice(0, 10);
    if (!dateOnlySchema.safeParse(nextEnd).success || nextEnd <= event.start) return null;
    return nextEnd;
  }
  if (!resizedEnd.endDate || Number.isNaN(resizedEnd.endDate.getTime())) return null;
  const nextEnd = resizedEnd.endDate.toISOString();
  if (Date.parse(nextEnd) <= Date.parse(event.start)) return null;
  return nextEnd;
}

/** Build default local start/end strings for inline event creation. */
export function defaultInlineTimedRange(startInstant: string, timezone: string): { start: string; end: string } {
  const startIso = Temporal.Instant.from(startInstant).toString();
  const endIso = addMinutesInstant(startIso, 60);
  return {
    start: instantToLocal(startIso, timezone).slice(0, 16),
    end: instantToLocal(endIso, timezone).slice(0, 16),
  };
}

/** Build POST /api/events payload for inline event creation. */
export function buildInlineEventPayload(input: {
  title: string;
  allDay: boolean;
  start: string;
  end: string;
  timezone: string;
}) {
  const title = input.title;
  if (input.allDay) {
    dateOnlySchema.parse(input.start);
    const end = input.end || nextCalendarDate(input.start);
    dateOnlySchema.parse(end);
    return {
      title,
      start: input.start,
      end,
      allDay: true as const,
      timezone: input.timezone,
      projectId: null,
      taskId: null,
    };
  }
  const start = localToInstant(input.start, input.timezone);
  const end = localToInstant(input.end, input.timezone);
  return {
    title,
    start,
    end,
    allDay: false as const,
    timezone: input.timezone,
    projectId: null,
    taskId: null,
  };
}

/* ---- Time ruler (events): minutes since local midnight ---- */

export type MinuteRange = { start: number; end: number };

/** Round to the nearest step (default 15 minutes). */
export function snapMinutes(minutes: number, step = 15): number {
  return Math.round(minutes / step) * step;
}

/** "HH:MM" to minutes since midnight. */
export function hhmmToMinutes(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

/** Earliest start inside `window` where `minutes` fit without overlapping a busy range (adjacent is fine). */
export function firstFreeSlot(busy: readonly MinuteRange[], window: MinuteRange, minutes: number, step = 15): number | null {
  const sorted = [...busy].sort((a, b) => a.start - b.start);
  for (let start = window.start; start + minutes <= window.end; start += step) {
    const end = start + minutes;
    const clash = sorted.find((b) => b.start < end && b.end > start);
    if (!clash) return start;
    // Jump past the clash, back onto the step grid.
    start = Math.ceil(clash.end / step) * step - step;
  }
  return null;
}

/** Local minutes on `date` in `timezone` to instants. End past midnight is clamped to 23:59 that day. */
export function rangeToInstants(date: string, start: number, end: number, timezone: string): { start: string; end: string } {
  dateOnlySchema.parse(date);
  const day = Temporal.PlainDate.from(date);
  const at = (m: number) => {
    const clamped = Math.max(0, Math.min(m, 23 * 60 + 59));
    return day.toZonedDateTime({ timeZone: timezone, plainTime: Temporal.PlainTime.from({ hour: Math.floor(clamped / 60), minute: clamped % 60 }) }).toInstant().toString();
  };
  return { start: at(start), end: at(Math.max(end, start + 1)) };
}

/** Busy minute ranges on `date` from timed events (all-day and undated events are not busy time). */
export function dayBusyRanges(events: readonly Pick<Event, "id" | "start" | "end" | "allDay" | "deletedAt">[], date: string, timezone: string, excludeId?: string): MinuteRange[] {
  const dayStart = Temporal.PlainDate.from(date).toZonedDateTime({ timeZone: timezone });
  const dayEnd = dayStart.add({ days: 1 });
  const ranges: MinuteRange[] = [];
  for (const e of events) {
    if (e.id === excludeId || e.deletedAt || e.allDay || !e.start || !e.end) continue;
    const s = Temporal.Instant.from(new Date(e.start).toISOString()).toZonedDateTimeISO(timezone);
    const en = Temporal.Instant.from(new Date(e.end).toISOString()).toZonedDateTimeISO(timezone);
    if (Temporal.ZonedDateTime.compare(en, dayStart) <= 0 || Temporal.ZonedDateTime.compare(s, dayEnd) >= 0) continue;
    // Wall-clock minutes, so a DST day still lines up with the ruler's labels.
    const startMin = Temporal.ZonedDateTime.compare(s, dayStart) < 0 ? 0 : s.hour * 60 + s.minute;
    const endMin = Temporal.ZonedDateTime.compare(en, dayEnd) >= 0 ? 24 * 60 : en.hour * 60 + en.minute;
    ranges.push({ start: startMin, end: endMin });
  }
  return ranges;
}
