"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, useReducedMotion } from "motion/react";
import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, closestCorners, pointerWithin, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import type { Event, Project, Task } from "@/lib/db/schema";
import type { DeletionPreview } from "@/lib/lifecycle";
import { isShortcutBlocked } from "@/lib/screens";
import { dateInTimezone } from "@/lib/dates";
import { NO_PROJECT, columnDropTarget, groupProjects, planProjectMove, planTaskMove, summarize, tasksByProject, upcomingEvents, type Summary } from "@/lib/project-board";
import { notifyMutation } from "../mutation-notice";
import { useProjectCompletion } from "../project-completion";
import { useConfirmation, useRecurrenceScopeDialog } from "../confirm-dialog";
import { ProjectList } from "./project-list";
import { TaskBoard } from "./board";
import { DetailSheet } from "./detail-sheet";
import { UnassignedPanel } from "./unassigned-panel";
import { useWorkspace } from "../workspace-store";
import { DragMomentum } from "../drag-momentum";
import {
  DROP_ANIMATION,
  MOUSE_SENSOR_OPTIONS,
  POST_DRAG_CLICK_SUPPRESS_MOUSE_MS,
  POST_DRAG_CLICK_SUPPRESS_TOUCH_MS,
  TOUCH_SENSOR_OPTIONS,
  isTouchActivatorEvent,
  resolveDragOriginElement,
  setTouchDragBodyLock,
  suppressPostDragClick,
  triggerDragHaptic,
} from "../drag-feel";

type TaskTarget = { projectId: string | null; status: Task["status"]; index?: number };
type DragData =
  | { type: "task"; task: Task } | { type: "project"; project: Project }
  | { type: "column"; status: Task["status"]; projectKey: string } | { type: "target"; key: string } | { type: "group"; status: Project["status"] };

export type BoardApi = ReturnType<typeof useBoardState>;
const BoardContext = createContext<BoardApi | null>(null);
export function useBoard() { return useContext(BoardContext)!; }

// Where the details sheet grows from, and where focus returns when it closes. Set when a sheet opens.
let sheetOrigin: { rect: DOMRect | null; focus: string | null } = { rect: null, focus: null };
/** Read the opening card's box once (it is cleared), or with `close`, the element to refocus. */
export function takeSheetOrigin(close = false) {
  const current = sheetOrigin;
  sheetOrigin = close ? { rect: null, focus: null } : { ...current, rect: null };
  return current;
}

const narrow = () => matchMedia("(max-width: 760px)").matches;
const projectKey = (projectId: string | null) => projectId ?? NO_PROJECT;

// The page loads archived tasks too (for linked views); the board only shows live ones, so a refresh never revives an archived task.
const live = (tasks: Task[]) => tasks.filter((t) => !t.archivedAt);

function useBoardState({ projects: serverProjects, tasks: allServerTasks, events, timezone, now }: Props) {
  const serverTasks = useMemo(() => live(allServerTasks), [allServerTasks]);
  const router = useRouter();
  const params = useSearchParams();
  const workspace = useWorkspace();
  const [projects, setProjectsState] = useState(workspace?.projects ?? serverProjects);
  const [tasks, setTasksState] = useState(workspace?.tasks ?? serverTasks);
  const activeEvents = workspace?.events ?? events;
  const scheduledTaskIds = useMemo(
    () => new Set(activeEvents.filter((e) => e.taskId && !e.deletedAt).map((e) => e.taskId!)),
    [activeEvents],
  );
  const [synced, setSynced] = useState({ serverProjects, serverTasks });
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState("");
  // Drag commits land without a layout animation (the card is already where it was dropped); menu and check moves animate.
  const [instant, setInstant] = useState(false);
  const [completing, setCompleting] = useState<string | null>(null);
  const [projectSheet, setProjectSheet] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelNote, setPanelNote] = useState("");
  const [panelAnchor, setPanelAnchor] = useState<{ x: number; y: number } | null>(null);
  const { reviewCompletion, confirmation: completionDialog } = useProjectCompletion();
  const { confirm, confirmation: confirmDialog } = useConfirmation();
  const { askScope, scopeDialog } = useRecurrenceScopeDialog();
  // Saves run one at a time, each planned from the latest state (with the revisions the previous save returned).
  const latest = useRef({ projects: serverProjects, tasks: serverTasks });
  const server = useRef({ projects: serverProjects, tasks: serverTasks });
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => { latest.current = { projects, tasks }; }, [projects, tasks]);
  // Where each task was last shown, so a card moving between columns glides instead of closing and opening again.
  const placed = useRef(new Set<string>());
  useEffect(() => { placed.current = new Set(tasks.map((t) => `${projectKey(t.projectId)}:${t.id}`)); }, [tasks]);
  useEffect(() => { server.current = { projects: serverProjects, tasks: serverTasks }; }, [serverProjects, serverTasks]);

  // Fresh server data replaces local state, except while saves are in flight (their own refresh follows).
  if (!busy && (synced.serverProjects !== serverProjects || synced.serverTasks !== serverTasks)) {
    setSynced({ serverProjects, serverTasks }); setProjectsState(serverProjects); setTasksState(serverTasks);
  }
  function setTasks(next: Task[] | ((all: Task[]) => Task[])) {
    const value = typeof next === "function" ? next(latest.current.tasks) : next;
    latest.current = { ...latest.current, tasks: value }; setTasksState(value); workspace?.setTasks(value);
  }
  function setProjects(next: Project[] | ((all: Project[]) => Project[])) {
    const value = typeof next === "function" ? next(latest.current.projects) : next;
    latest.current = { ...latest.current, projects: value }; setProjectsState(value); workspace?.setProjects(value);
  }
  function enqueue<R>(job: () => Promise<R>): Promise<R> {
    const run = queue.current.then(job);
    queue.current = run.catch(() => undefined);
    return run;
  }

  const groups = useMemo(() => groupProjects(projects), [projects]);
  const byProject = useMemo(() => tasksByProject(tasks), [tasks]);
  const summaries = useMemo(() => {
    const map = new Map<string, Summary>([[NO_PROJECT, summarize(null, byProject.get(NO_PROJECT) ?? [])]]);
    for (const p of projects) map.set(p.id, summarize(p, p.archivedAt ? [] : byProject.get(p.id) ?? []));
    return map;
  }, [projects, byProject]);

  const param = params.get("project");
  const valid = param === NO_PROJECT || projects.some((p) => p.id === param);
  const selectedKey = param && valid ? param : groups.Active[0]?.id ?? groups.Planned[0]?.id ?? groups.Paused[0]?.id ?? NO_PROJECT;
  const selected = projects.find((p) => p.id === selectedKey) ?? null;
  const level = param && valid ? "board" : "list";
  const sheetTask = tasks.find((t) => t.id === params.get("task")) ?? null;

  function setQuery(update: (q: URLSearchParams) => void, push = false) {
    const q = new URLSearchParams(location.search);
    update(q);
    window.history[push ? "pushState" : "replaceState"](null, "", `${location.pathname}${q.size ? `?${q}` : ""}`);
  }
  function select(key: string) {
    setProjectSheet(false);
    // On a phone the board is a second level, so the system back gesture returns to the list.
    setQuery((q) => { q.set("project", key); q.delete("task"); }, narrow() && level === "list");
  }
  const backToList = () => setQuery((q) => { q.delete("project"); q.delete("task"); });
  function openTask(id: string, origin?: Element | null) {
    sheetOrigin = { rect: origin?.getBoundingClientRect() ?? null, focus: `[data-task-link="${id}"]` };
    setProjectSheet(false);
    setQuery((q) => { q.set("project", projectKey(tasks.find((t) => t.id === id)?.projectId ?? null)); q.set("task", id); });
  }
  function openProject(id = selectedKey, origin?: Element | null) {
    sheetOrigin = { rect: origin?.getBoundingClientRect() ?? null, focus: `[data-project-row="${id}"]` };
    setQuery((q) => q.delete("task"));
    setProjectSheet(true);
  }
  function closeSheet() { setProjectSheet(false); setQuery((q) => q.delete("task")); }

  function merge<T extends { id: string }>(set: (next: (all: T[]) => T[]) => void, records: T | T[]) {
    const list = Array.isArray(records) ? records : [records];
    const byId = new Map(list.map((r) => [r.id, r]));
    set((items) => [...items.map((i) => byId.get(i.id) ?? i), ...list.filter((r) => !items.some((i) => i.id === r.id))]);
  }

  /** One save: optimistic state is already applied; failure rolls back to the last server state with an inline error. */
  async function send<R>(path: string, method: "POST" | "PATCH", body: object, message: string, apply?: (result: R) => void): Promise<R | null> {
    setBusy((n) => n + 1); setError("");
    try {
      const response = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, mutationId: crypto.randomUUID() }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save. Nothing was changed.");
      apply?.(result);
      notifyMutation(response, () => router.refresh(), { message });
      return result as R;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not connect. Nothing was changed.");
      setProjects(server.current.projects); setTasks(server.current.tasks);
      return null;
    } finally { setBusy((n) => n - 1); router.refresh(); }
  }

  const moveTask = (id: string, to: TaskTarget, message: string, drag = false) => enqueue(async () => {
    const plan = planTaskMove(latest.current.tasks, id, to);
    if (!plan) return;
    setInstant(drag); setTasks(plan.next);
    await send<Task[]>("/api/tasks/reorder", "POST", { id, projectId: to.projectId, status: to.status, orderedIds: plan.orderedIds, expectedRevisions: plan.expectedRevisions },
      message, (saved) => merge(setTasks, saved));
  });
  async function completeTask(task: Task, reduce: boolean) {
    if (completing) return;
    // The check draws and the title strikes through before the card moves into Done.
    setCompleting(task.id);
    if (!reduce) await new Promise((done) => setTimeout(done, 220));
    setCompleting(null);
    await moveTask(task.id, { projectId: task.projectId, status: "Done", index: 0 }, "Task completed.");
  }
  const moveProject = (project: Project, to: { status: Project["status"]; index?: number }, message: string, drag = false) => enqueue(async () => {
    let completionPreview;
    if (to.status === "Done" && project.status !== "Done") {
      try { completionPreview = await reviewCompletion(project.id, project.name); }
      catch (failure) { setError(failure instanceof Error ? failure.message : "Could not load the completion preview."); return; }
      if (completionPreview === null) return;
    }
    const plan = planProjectMove(latest.current.projects, project.id, to);
    if (!plan) return;
    setInstant(drag); setProjects((all) => all.map((p) => plan.next.find((n) => n.id === p.id) ?? p));
    await send<Project[]>("/api/projects/reorder", "POST", { id: project.id, status: to.status, orderedIds: plan.orderedIds, expectedRevisions: plan.expectedRevisions, completionPreview },
      message, (saved) => merge(setProjects, saved));
  });
  const createTask = (key: string, status: Task["status"], title: string) => enqueue(async () => {
    const position = latest.current.tasks.filter((t) => (t.projectId ?? NO_PROJECT) === key && t.status === status).length;
    setInstant(false);
    return Boolean(await send<Task>("/api/tasks", "POST", { title, projectId: key === NO_PROJECT ? null : key, status, position }, "Task added.", (t) => merge(setTasks, t)));
  });
  async function createProject(name: string) {
    const created = await enqueue(() => send<Project>("/api/projects", "POST",
      { name, status: "Planned", position: latest.current.projects.filter((p) => p.status === "Planned" && !p.archivedAt).length }, "Project created.", (p) => merge(setProjects, p)));
    if (created) select(created.id);
    return Boolean(created);
  }
  const patchTask = (task: Task, fields: Partial<Task>, message: string) => enqueue(async () => {
    const current = latest.current.tasks.find((t) => t.id === task.id) ?? task;
    setInstant(false); setTasks((all) => all.map((t) => t.id === task.id ? { ...t, ...fields } : t));
    return Boolean(await send<Task>(`/api/tasks/${task.id}`, "PATCH", { expectedRevision: current.revision, ...fields }, message, (t) => merge(setTasks, t)));
  });
  const patchProject = (project: Project, fields: Partial<Pick<Project, "name" | "description" | "deadline" | "deadlineAt" | "deadlineTimezone">> | { archived: boolean }, message: string) => enqueue(async () => {
    const current = latest.current.projects.find((p) => p.id === project.id) ?? project;
    if (!("archived" in fields)) setProjects((all) => all.map((p) => p.id === project.id ? { ...p, ...fields } : p));
    return Boolean(await send<Project>(`/api/projects/${project.id}`, "PATCH", { expectedRevision: current.revision, ...fields }, message, (p) => merge(setProjects, p)));
  });
  const archiveTask = (task: Task) => enqueue(async () => {
    const current = latest.current.tasks.find((t) => t.id === task.id) ?? task;
    if (current.recurrenceRule) {
      const choice = await askScope({
        title: "Archive recurring task",
        description: "Skip only this occurrence or archive the whole series?",
        singleLabel: "This occurrence",
        seriesLabel: "Whole series",
      });
      if (!choice) return;
      if (choice === "single") {
        if (params.get("task") === task.id) closeSheet();
        setInstant(false);
        await send<Task>(
          `/api/tasks/${task.id}`,
          "PATCH",
          { expectedRevision: current.revision, scope: "single", skipOccurrence: true },
          "Occurrence skipped.",
          (saved) => {
            if (saved.archivedAt) setTasks((all) => all.filter((t) => t.id !== task.id));
            else merge(setTasks, saved);
          },
        );
        return;
      }
    }
    if (params.get("task") === task.id) closeSheet();
    setInstant(false);
    setTasks((all) => all.filter((t) => t.id !== task.id));
    await send<Task>(
      `/api/tasks/${task.id}`,
      "PATCH",
      { expectedRevision: current.revision, archived: true },
      current.recurrenceRule ? "Task series archived." : "Task archived.",
    );
  });
  const remove = (entityType: "task" | "project", id: string, name: string) => enqueue(() => removeNow(entityType, id, name));
  async function removeNow(entityType: "task" | "project", id: string, name: string) {
    let preview: DeletionPreview;
    try {
      const response = await fetch(`/api/${entityType}s/${id}/deletion`);
      preview = await response.json();
      if (!response.ok) throw new Error((preview as unknown as { error: string }).error);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not load the deletion preview."); return; }
    const others = preview.records.filter((r) => r.id !== id);
    if (!await confirm({
      title: entityType === "task" ? "Delete task?" : "Delete project?", action: "Delete",
      description: others.length ? `"${name}" and these linked records are deleted together. You can undo this.` : `"${name}" is deleted. You can undo this.`,
      details: others.length ? <ul className="preview-list">{others.map((r) => <li key={r.id}><span>{r.label}</span><span className="muted">{r.entityType}</span></li>)}</ul> : undefined,
    })) return;
    const done = await send("/api/" + entityType + "s/" + id + "/deletion", "POST", preview, entityType === "task" ? "Task deleted." : "Project deleted.");
    if (!done) return;
    closeSheet();
    if (entityType === "task") setTasks((all) => all.filter((t) => t.id !== id));
    else {
      const deletedTaskIds = new Set(preview.records.filter((r) => r.entityType === "task").map((r) => r.id));
      setTasks((all) => all.filter((t) => !deletedTaskIds.has(t.id)));
      setProjects((all) => all.filter((p) => p.id !== id));
      if (selectedKey === id) setQuery((q) => q.delete("project"));
    }
  }

  return {
    projects, tasks, groups, byProject, summaries, scheduledTaskIds, events: upcomingEvents(activeEvents, tasks, selectedKey, now, timezone),
    timezone, today: dateInTimezone(now, timezone), selectedKey, selected, level, sheetTask, projectSheet, pending: busy > 0, error, setError, instant, placed, completing,
    select, backToList, openTask, openProject, closeSheet, moveTask, completeTask, moveProject, createTask, createProject, patchTask, patchProject,
    scheduleTask: (taskId: string) => router.push(`/calendar?schedule=1&task=${taskId}`),
    archiveTask,
    deleteTask: (t: Task) => remove("task", t.id, t.title), deleteProject: (p: Project) => remove("project", p.id, p.name),
    panelOpen, panelNote, setPanelNote,
    /** Loose tasks need a project to join; on the No project board, explain instead of opening. */
    panelAnchor,
    togglePanel: (open?: boolean, anchor?: { x: number; y: number } | null) => {
      const next = open ?? !panelOpen;
      if (next && selectedKey === NO_PROJECT) { setPanelNote("Open a project to assign loose tasks to it."); return; }
      setPanelNote(""); setPanelOpen(next);
      if (next) setPanelAnchor(anchor ? { ...anchor } : null);
    },
    dialogs: <>{completionDialog}{confirmDialog}{scopeDialog}</>,
  };
}

type Props = { projects: Project[]; tasks: Task[]; events: Event[]; timezone: string; now: string };

/** Projects: the project list and the selected project's task board, one drag context across both panes. */
export function ProjectsView(props: Props) {
  const board = useBoardState(props);
  const reduce = useReducedMotion();
  const [active, setActive] = useState<DragData | null>(null);
  const [touchDrag, setTouchDrag] = useState(false);
  const [creating, setCreating] = useState(false);
  const closePanel = () => board.togglePanel(false);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const dragOriginRef = useRef<Element | null>(null);
  const dragWasTouchRef = useRef(false);
  const cleanupSuppressRef = useRef<(() => void) | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, MOUSE_SENSOR_OPTIONS),
    useSensor(TouchSensor, TOUCH_SENSOR_OPTIONS),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useEffect(() => {
    return () => {
      setTouchDragBodyLock(false);
      cleanupSuppressRef.current?.();
    };
  }, []);

  useEffect(() => {
    const onMove = (e: PointerEvent) => { lastPointerRef.current = { x: e.clientX, y: e.clientY }; };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (isShortcutBlocked(e)) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setCreating(true);
        return;
      }
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      // Like Schedule on Calendar: S opens the panel at the cursor, or moves it there if already open.
      if (key === "s") { e.preventDefault(); board.togglePanel(true, lastPointerRef.current); return; }
      if (key !== "e" && key !== "x") return;
      const card = document.activeElement?.closest<HTMLElement>("[data-task-card]");
      const taskId = card?.dataset.taskCard;
      if (!taskId) return;
      const task = board.tasks.find((t) => t.id === taskId);
      if (!task) return;
      e.preventDefault();
      if (key === "e") {
        board.openTask(task.id, card);
      } else if (task.status === "Done") {
        void board.moveTask(task.id, { projectId: task.projectId, status: "To do" }, "Task reopened.");
      } else {
        void board.completeTask(task, Boolean(reduce));
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [board, reduce]);

  // Only drop targets that fit what is being dragged; the pointer wins, keyboard drags use the nearest corner.
  const collision: CollisionDetection = (args) => {
    const type = (args.active.data.current as DragData | undefined)?.type;
    const allowed = type === "task" ? ["task", "column", "target"] : ["project", "group"];
    const droppableContainers = args.droppableContainers.filter((c) => allowed.includes((c.data.current as DragData | undefined)?.type ?? ""));
    const scoped = { ...args, droppableContainers };
    const hits = pointerWithin(scoped);
    if (hits.length) return [...hits].sort((a, b) => Number(["column", "group"].includes(String(a.data?.droppableContainer.data.current?.type)))
      - Number(["column", "group"].includes(String(b.data?.droppableContainer.data.current?.type))));
    return args.pointerCoordinates ? [] : closestCorners(scoped);
  };

  function onDragStart({ active: a, activatorEvent }: DragStartEvent) {
    const isTouch = isTouchActivatorEvent(activatorEvent);
    dragOriginRef.current = resolveDragOriginElement(activatorEvent);
    dragWasTouchRef.current = isTouch;
    setActive(a.data.current as DragData);
    setTouchDrag(isTouch);
    if (isTouch) {
      setTouchDragBodyLock(true);
      triggerDragHaptic();
    }
  }

  function finishDragSession() {
    const isTouch = dragWasTouchRef.current;
    const origin = dragOriginRef.current;
    dragWasTouchRef.current = false;
    dragOriginRef.current = null;
    setActive(null);
    setTouchDrag(false);
    setTouchDragBodyLock(false);
    cleanupSuppressRef.current?.();
    cleanupSuppressRef.current = suppressPostDragClick(
      origin,
      isTouch ? POST_DRAG_CLICK_SUPPRESS_TOUCH_MS : POST_DRAG_CLICK_SUPPRESS_MOUSE_MS,
    );
  }

  function onDragEnd({ active: a, over }: DragEndEvent) {
    finishDragSession();
    const from = a.data.current as DragData, to = over?.data.current as DragData | undefined;
    if (!to) return;
    if (from.type === "task") {
      const task = from.task;
      let target: TaskTarget | null = null;
      if (to.type === "task") {
        const column = (board.byProject.get(projectKey(to.task.projectId)) ?? []).filter((t) => t.status === to.task.status);
        target = { projectId: to.task.projectId, status: to.task.status, index: column.findIndex((t) => t.id === to.task.id) };
      } else if (to.type === "column") target = columnDropTarget(to.projectKey, to.status);
      else if (to.type === "target") {
        const projectId = to.key === NO_PROJECT ? null : to.key;
        if (projectId === task.projectId) return;
        target = { projectId, status: task.status };
        const name = board.projects.find((p) => p.id === projectId)?.name ?? "No project";
        return void board.moveTask(task.id, target, `Moved to ${name}.`, true);
      }
      if (!target) return;
      const column = (board.byProject.get(projectKey(target.projectId)) ?? []).filter((t) => t.status === target.status);
      if (target.projectId !== task.projectId) {
        const name = board.projects.find((p) => p.id === target.projectId)?.name ?? "No project";
        return void board.moveTask(task.id, target, `Moved to ${name}.`, true);
      }
      if (target.status === task.status && (target.index ?? column.length - 1) === column.findIndex((t) => t.id === task.id)) return;
      void board.moveTask(task.id, target, target.status === task.status ? "Order saved." : `Moved to ${target.status}.`, true);
    } else if (from.type === "project") {
      const project = from.project;
      let status: Project["status"], index: number | undefined;
      if (to.type === "project") { status = to.project.status; index = board.groups[status].findIndex((p) => p.id === to.project.id); }
      else if (to.type === "group") status = to.status;
      else return;
      if (status === project.status && (index ?? board.groups[status].length - 1) === board.groups[status].findIndex((p) => p.id === project.id)) return;
      void board.moveProject(project, { status, index }, status === project.status ? "Order saved." : `Moved to ${status}.`, true);
    }
  }

  return <BoardContext.Provider value={board}>
    <DndContext id="projects" sensors={sensors} collisionDetection={collision} onDragStart={onDragStart}
      onDragCancel={finishDragSession} onDragEnd={onDragEnd}
      accessibility={{ screenReaderInstructions: { draggable: "To pick up, press Space or Enter. Use the arrow keys to move, Enter to drop, Escape to cancel." } }}>
      <div className="projects-split" data-level={board.level} data-dragging={active?.type ?? undefined}>
        <ProjectList creating={creating} setCreating={setCreating} dragging={active?.type ?? null} />
        <TaskBoard dragging={active?.type ?? null} reduce={Boolean(reduce)} />
      </div>
      <AnimatePresence>
        {board.panelOpen && board.selectedKey !== NO_PROJECT && <UnassignedPanel key="loose-tasks" dragActive={active !== null} anchor={board.panelAnchor} onClose={closePanel} />}
      </AnimatePresence>
      <DragOverlay dropAnimation={reduce ? null : DROP_ANIMATION}>
        {active?.type === "task" ? (
          <DragMomentum>
            <div
              className={`task-card is-overlay${touchDrag ? " is-touch-picked" : ""}`}
              data-drag-ghost="true"
              data-touch-picked={touchDrag ? "true" : undefined}
            >
              <span className="task-card-title">{active.task.title}</span>
            </div>
          </DragMomentum>
        ) : active?.type === "project" ? (
          <DragMomentum>
            <div
              className={`project-row is-overlay${touchDrag ? " is-touch-picked" : ""}`}
              data-drag-ghost="true"
              data-touch-picked={touchDrag ? "true" : undefined}
            >
              <span className="project-row-name">{active.project.name}</span>
            </div>
          </DragMomentum>
        ) : null}
      </DragOverlay>
    </DndContext>
    <DetailSheet />
    {board.dialogs}
  </BoardContext.Provider>;
}
