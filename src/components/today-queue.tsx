"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { AnimatePresence, useReducedMotion } from "motion/react";
import { PresenceItem, usePresenceMotion } from "./presence";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Check, GripVertical, Repeat } from "lucide-react";
import type { Task } from "@/lib/db/schema";
import { formatMinutes, taskMinutes, type TaskTypeMinutes } from "@/lib/capacity";
import { formatRecurrenceSummary } from "@/lib/recurrence";
import { groupQueue, moveQueueBlock, type DayFocus, type QueueGroup } from "@/lib/grouping";
import { notifyMutation } from "./mutation-notice";
import { SwipeableTaskRow } from "./swipeable-task-row";
import { TaskComplete } from "./task-complete";
import { pushTaskTomorrow, toggleTaskDone } from "./today-due-list";
import { DragMomentum } from "./drag-momentum";
import {
  DRAG_TOUCH_HOLD_MS,
  DROP_ANIMATION,
  MOUSE_SENSOR_OPTIONS,
  POST_DRAG_CLICK_SUPPRESS_MOUSE_MS,
  POST_DRAG_CLICK_SUPPRESS_TOUCH_MS,
  SORT_TRANSITION,
  TOUCH_SENSOR_OPTIONS,
  isTouchActivatorEvent,
  resolveDragOriginElement,
  setTouchDragBodyLock,
  splitDragListeners,
  suppressPostDragClick,
  triggerDragHaptic,
  withFade,
} from "./drag-feel";

function SortableQueueRow({
  task,
  projectName,
  minutes,
  timezone,
  isDragActive,
  grouped = false,
  dimmed = false,
}: {
  task: Task;
  projectName?: string;
  minutes: number;
  timezone: string;
  isDragActive: boolean;
  grouped?: boolean;
  dimmed?: boolean;
}) {
  const router = useRouter();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    transition: SORT_TRANSITION,
  });
  const { touchListeners, mouseListeners, keyboardListeners } = splitDragListeners(listeners);
  const style = {
    transform: CSS.Translate.toString(transform),
    transition: withFade(transition),
  };
  const recurrenceLabel = formatRecurrenceSummary(task.recurrenceRule);
  const rowRef = useRef<HTMLLIElement>(null);
  usePresenceMotion(rowRef);

  return (
    <li
      ref={(el) => { rowRef.current = el; setNodeRef(el); }}
      style={style}
      className={`today-row-wrap${grouped ? " is-grouped" : ""}${isDragging || dimmed ? " is-dragging" : ""}`}
      data-task-row={task.id}
    >
      <SwipeableTaskRow
        taskId={task.id}
        isDragActive={isDragActive || isDragging}
        dragHoldMs={DRAG_TOUCH_HOLD_MS}
        canComplete={task.status !== "Done"}
        onComplete={() => toggleTaskDone(task, () => router.refresh())}
        onTomorrow={() => pushTaskTomorrow(task, timezone, () => router.refresh())}
      >
        <div className="today-row queue-row" {...touchListeners}>
          <button
            type="button"
            className="queue-drag-handle"
            aria-label={`Reorder ${task.title}`}
            ref={setActivatorNodeRef}
            {...attributes}
            {...mouseListeners}
            {...keyboardListeners}
          >
            <GripVertical size={14} aria-hidden="true" />
          </button>
          <TaskComplete task={task} />
          <div className="today-row-body">
            <Link
              className="task-title"
              data-task-link={task.id}
              href={`/?task=${task.id}`}
              title="Edit task (E)"
              scroll={false}
              draggable={false}
            >
              {task.title}
            </Link>
            {projectName && <span className="today-meta">{projectName}</span>}
            {recurrenceLabel && (
              <span className="recurrence-pill" title={`Repeats: ${recurrenceLabel}`}>
                <Repeat size={11} aria-hidden="true" />
                {recurrenceLabel}
              </span>
            )}
          </div>
          <span className="task-type-pill" data-task-type={task.taskType}>
            {task.taskType} · {formatMinutes(minutes)}
          </span>
        </div>
      </SwipeableTaskRow>
    </li>
  );
}

const GROUP_PREFIX = "group:";
const groupKey = (group: QueueGroup<Task>) => `${GROUP_PREFIX}${group.tasks[0]!.id}`;

/** Slim header over a run of same-project tasks; dragging it moves the whole block. */
function SortableGroupHeader({
  id,
  name,
  minutes,
  done,
  total,
}: {
  id: string;
  name: string;
  minutes: number;
  done: number;
  total: number;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id,
    transition: SORT_TRANSITION,
  });
  const { touchListeners, mouseListeners, keyboardListeners } = splitDragListeners(listeners);
  const rowRef = useRef<HTMLLIElement>(null);
  usePresenceMotion(rowRef);
  return (
    <li
      ref={(el) => { rowRef.current = el; setNodeRef(el); }}
      style={{ transform: CSS.Translate.toString(transform), transition: withFade(transition) }}
      className={`queue-group-header${isDragging ? " is-dragging" : ""}`}
      data-queue-group={id.slice(GROUP_PREFIX.length)}
    >
      <div className="queue-row queue-group-row" {...touchListeners}>
        <button
          type="button"
          className="queue-drag-handle"
          aria-label={`Move ${name} group`}
          ref={setActivatorNodeRef}
          {...attributes}
          {...mouseListeners}
          {...keyboardListeners}
        >
          <GripVertical size={14} aria-hidden="true" />
        </button>
        <span className="queue-group-name">{name}</span>
        <span className="today-meta">
          {formatMinutes(minutes)} · {done}/{total} done
        </span>
      </div>
    </li>
  );
}

/** Linear, time-agnostic task queue for Today with drag-to-reorder and completion. */
export function TodayQueue({
  today,
  tasks,
  projectNames,
  taskTypeMinutes,
  timezone,
  focus,
}: {
  today: string;
  tasks: Task[];
  projectNames: Record<string, string>;
  taskTypeMinutes: TaskTypeMinutes;
  timezone: string;
  focus?: DayFocus;
}) {
  const router = useRouter();
  const doneTasks = tasks.filter((t) => t.status === "Done");
  const [openTasks, setOpenTasks] = useState(() => tasks.filter((t) => t.status !== "Done"));
  const [syncedTasks, setSyncedTasks] = useState(tasks);
  const [error, setError] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [touchDrag, setTouchDrag] = useState(false);
  const dragOriginRef = useRef<Element | null>(null);
  const dragWasTouchRef = useRef(false);
  const cleanupSuppressRef = useRef<(() => void) | null>(null);
  const reduce = useReducedMotion();
  const activeTask = activeId ? openTasks.find((t) => t.id === activeId) : undefined;
  // Runs of 2+ same-project tasks get a header; a project's done count shows on its first run.
  const headerGroups = new Map<string, QueueGroup<Task>>();
  const doneShown = new Set<string>();
  const sortableIds: string[] = [];
  const rows: Array<
    | { kind: "header"; key: string; group: QueueGroup<Task>; done: number }
    | { kind: "task"; task: Task; group?: string }
  > = [];
  for (const group of groupQueue(openTasks)) {
    const projectName = group.projectId ? projectNames[group.projectId] : undefined;
    if (group.projectId && projectName && group.tasks.length > 1) {
      const key = groupKey(group);
      const done = doneShown.has(group.projectId) ? 0 : doneTasks.filter((t) => t.projectId === group.projectId).length;
      doneShown.add(group.projectId);
      headerGroups.set(key, group);
      sortableIds.push(key);
      rows.push({ kind: "header", key, group, done });
      for (const task of group.tasks) {
        sortableIds.push(task.id);
        rows.push({ kind: "task", task, group: key });
      }
    } else {
      for (const task of group.tasks) {
        sortableIds.push(task.id);
        rows.push({ kind: "task", task });
      }
    }
  }
  const activeGroup = activeId ? headerGroups.get(activeId) : undefined;
  const showSwitchHint = focus ? focus.projectsTouched > focus.focusCount + 1 : false;

  useEffect(() => {
    return () => {
      setTouchDragBodyLock(false);
      cleanupSuppressRef.current?.();
    };
  }, []);

  if (syncedTasks !== tasks) {
    setSyncedTasks(tasks);
    setOpenTasks(tasks.filter((t) => t.status !== "Done"));
  }

  const sensors = useSensors(
    useSensor(MouseSensor, MOUSE_SENSOR_OPTIONS),
    useSensor(TouchSensor, TOUCH_SENSOR_OPTIONS),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragStart(event: DragStartEvent) {
    const isTouch = isTouchActivatorEvent(event.activatorEvent);
    dragOriginRef.current = resolveDragOriginElement(event.activatorEvent);
    dragWasTouchRef.current = isTouch;
    setActiveId(String(event.active.id));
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
    setActiveId(null);
    setTouchDrag(false);
    setTouchDragBodyLock(false);
    cleanupSuppressRef.current?.();
    cleanupSuppressRef.current = suppressPostDragClick(
      origin,
      isTouch ? POST_DRAG_CLICK_SUPPRESS_TOUCH_MS : POST_DRAG_CLICK_SUPPRESS_MOUSE_MS,
    );
  }

  async function onDragEnd(event: DragEndEvent) {
    finishDragSession();
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const unit = (key: string) => headerGroups.get(key)?.tasks.map((t) => t.id) ?? [key];
    const overKey = String(over.id);
    const order = openTasks.map((t) => t.id);
    const nextOrder = moveQueueBlock(order, unit(String(active.id)), unit(overKey), headerGroups.has(overKey));
    if (nextOrder.every((id, i) => id === order[i])) return;
    const byId = new Map(openTasks.map((t) => [t.id, t]));

    const previous = openTasks;
    const reordered = nextOrder.map((id) => byId.get(id)!);
    setOpenTasks(reordered);
    setError("");

    try {
      const response = await fetch("/api/tasks/day-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          executionDate: today,
          orderedIds: reordered.map((t) => t.id),
          expectedRevisions: previous.map((t) => ({ id: t.id, revision: t.revision })),
          mutationId: crypto.randomUUID(),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not reorder queue.");
      notifyMutation(response, () => router.refresh(), { message: "Queue order updated." });
      router.refresh();
    } catch (err) {
      setOpenTasks(previous);
      setError(err instanceof Error ? err.message : "Could not reorder queue.");
    }
  }

  return (
    <section className="today-section" aria-labelledby="today-queue-heading">
      <div className="today-queue-header">
        <h2 id="today-queue-heading">Tasks</h2>
        {openTasks.length > 0 && (
          <span className="today-meta">
            {formatMinutes(
              openTasks.reduce((sum, t) => sum + taskMinutes(t, taskTypeMinutes), 0),
            )}{" "}
            left
          </span>
        )}
      </div>

      {focus && focus.focusProjects.length > 0 && (
        <p className="today-meta queue-focus" data-queue-focus>
          Focus: {focus.focusProjects.map((p) => p.name).join(" · ")}
          {showSwitchHint && (
            <span data-switch-hint>
              {" "}· {focus.projectsTouched} projects today; fewer switches finish more
            </span>
          )}
        </p>
      )}

      {error && (
        <p role="alert" className="error-message text-sm">
          {error}
        </p>
      )}

      {openTasks.length > 0 && (
        <DndContext
          id="today-queue"
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={onDragStart}
          onDragCancel={finishDragSession}
          onDragEnd={onDragEnd}
        >
          <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
            <ol className="today-list today-queue"><AnimatePresence initial={false}>
              {rows.map((row) =>
                row.kind === "header" ? (
                  <SortableGroupHeader
                    key={row.key}
                    id={row.key}
                    name={projectNames[row.group.projectId!]!}
                    minutes={row.group.tasks.reduce((sum, t) => sum + taskMinutes(t, taskTypeMinutes), 0)}
                    done={row.done}
                    total={row.done + row.group.tasks.length}
                  />
                ) : (
                  <SortableQueueRow
                    key={row.task.id}
                    task={row.task}
                    projectName={!row.group && row.task.projectId ? projectNames[row.task.projectId] : undefined}
                    minutes={taskMinutes(row.task, taskTypeMinutes)}
                    timezone={timezone}
                    isDragActive={activeId !== null}
                    grouped={Boolean(row.group)}
                    dimmed={Boolean(row.group) && row.group === activeId}
                  />
                ),
              )}
            </AnimatePresence></ol>
          </SortableContext>
          <DragOverlay dropAnimation={reduce ? null : DROP_ANIMATION}>
            {activeGroup ? (
              <DragMomentum>
                <div
                  className={`today-row queue-row is-overlay${touchDrag ? " is-touch-picked" : ""}`}
                  data-drag-ghost="true"
                  data-touch-picked={touchDrag ? "true" : undefined}
                >
                  <GripVertical size={14} aria-hidden="true" className="queue-overlay-grip" />
                  <div className="today-row-body">
                    <span className="queue-group-name">{projectNames[activeGroup.projectId!]}</span>
                  </div>
                  <span className="today-meta">{activeGroup.tasks.length} tasks</span>
                </div>
              </DragMomentum>
            ) : activeTask ? (
              <DragMomentum>
                <div
                  className={`today-row queue-row is-overlay${touchDrag ? " is-touch-picked" : ""}`}
                  data-drag-ghost="true"
                  data-touch-picked={touchDrag ? "true" : undefined}
                >
                  <GripVertical size={14} aria-hidden="true" className="queue-overlay-grip" />
                  <div className="today-row-body">
                    <span className="task-title">{activeTask.title}</span>
                  </div>
                  <span className="task-type-pill" data-task-type={activeTask.taskType}>
                    {activeTask.taskType} · {formatMinutes(taskMinutes(activeTask, taskTypeMinutes))}
                  </span>
                </div>
              </DragMomentum>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      <AnimatePresence initial={false}>{doneTasks.length > 0 && (
        <PresenceItem as="ul" key="done" className="today-list today-queue-done" aria-label="Completed today"><AnimatePresence initial={false}>
          {doneTasks.map((task) => (
            <PresenceItem key={task.id} className="today-row-wrap" data-task-row={task.id}>
              <div className="today-row is-done">
                <span className="complete-mark" role="img" aria-label="Completed">
                  <Check size={13} aria-hidden="true" />
                </span>
                <div className="today-row-body">
                  <Link
                    className="task-title"
                    data-task-link={task.id}
                    href={`/?task=${task.id}`}
                    title="Edit task (E)"
                    scroll={false}
                  >
                    {task.title}
                  </Link>
                  {task.projectId && projectNames[task.projectId] && (
                    <span className="today-meta">{projectNames[task.projectId]}</span>
                  )}
                </div>
                <span className="task-type-pill" data-task-type={task.taskType}>
                  {task.taskType}
                </span>
              </div>
            </PresenceItem>
          ))}
        </AnimatePresence></PresenceItem>
      )}</AnimatePresence>
    </section>
  );
}
