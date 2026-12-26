"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useDraggable } from "@dnd-kit/core";
import { GripVertical, Plus, Search, X } from "lucide-react";
import type { Task } from "@/lib/db/schema";
import { looseTasks } from "@/lib/project-board";
import { PresenceItem, Reveal } from "../presence";
import { useBoard } from "./projects-view";

function clampPanel(x: number, y: number, width: number, height: number) {
  const pad = 16;
  return {
    x: Math.max(pad, Math.min(x, window.innerWidth - width - pad)),
    y: Math.max(pad, Math.min(y, window.innerHeight - height - pad)),
  };
}

function LooseRow({ task, selected, projectName, onSelect }: { task: Task; selected: boolean; projectName: string; onSelect: () => void }) {
  const board = useBoard();
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: `panel-task:${task.id}`, data: { type: "task", task, from: "panel" } });
  return <PresenceItem className="unassigned-row">
    {/* The row is a drag handle (mouse, long-press, keyboard via the board's sensor). */}
    <div ref={setNodeRef} {...listeners} {...attributes} role="button" tabIndex={-1} aria-roledescription="draggable task"
      className="schedule-item" data-unassigned-item={task.id} data-selected={selected ? "true" : undefined} data-dragging={isDragging || undefined}
      onMouseEnter={onSelect}>
      <GripVertical size={13} aria-hidden="true" className="schedule-item-grip" />
      <span className="schedule-item-body"><span className="schedule-item-title">{task.title}</span></span>
    </div>
    <button type="button" className="icon-button unassigned-add" aria-label={`Add ${task.title} to ${projectName}`} title={`Add to ${projectName}`}
      onClick={() => void board.moveTask(task.id, { projectId: board.selectedKey, status: "To do" }, `Moved to ${projectName}.`)}>
      <Plus size={15} aria-hidden="true" />
    </button>
  </PresenceItem>;
}

/** Floating list of tasks with no project; drag one onto the open board (or a project row) to assign it. */
export function UnassignedPanel({ onClose, dragActive, anchor }: { onClose: () => void; dragActive: boolean; anchor: { x: number; y: number } | null }) {
  const board = useBoard();
  const reduce = useReducedMotion();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const panelRef = useRef<HTMLElement>(null);
  // Opens beside the cursor (S) or bottom-right (the header button); pressing S again moves it to the cursor.
  const place = (a: { x: number; y: number } | null) =>
    a ? clampPanel(a.x + 12, a.y + 12, 320, 400) : clampPanel(window.innerWidth - 352, window.innerHeight - 420, 320, 400);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(() => (typeof window === "undefined" ? null : place(anchor)));
  const [prevAnchor, setPrevAnchor] = useState(anchor);
  if (anchor !== prevAnchor) {
    setPrevAnchor(anchor);
    if (anchor && typeof window !== "undefined") setPos(place(anchor));
  }
  const items = useMemo(() => looseTasks(board.tasks, query), [board.tasks, query]);
  const safe = Math.min(index, items.length - 1);
  const projectName = board.selected?.name ?? "this project";
  const dragRef = useRef(dragActive);
  const closeRef = useRef(onClose);
  useEffect(() => { dragRef.current = dragActive; closeRef.current = onClose; }, [dragActive, onClose]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => panelRef.current?.focus());
    // Clicking away closes the panel, except while a drag from it is in flight.
    function onPointerDown(e: PointerEvent) {
      if (dragRef.current || panelRef.current?.contains(e.target as Node)) return;
      if ((e.target as Element | null)?.closest?.("[data-unassigned-toggle]")) return;
      closeRef.current();
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("pointerdown", onPointerDown); };
  }, []);

  function onHeaderPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button") || matchMedia("(max-width: 760px)").matches) return;
    e.preventDefault();
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return;
    const dx = e.clientX - rect.left, dy = e.clientY - rect.top;
    const onMove = (ev: PointerEvent) => setPos(clampPanel(ev.clientX - dx, ev.clientY - dy, rect.width, rect.height));
    const onUp = () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); window.removeEventListener("pointercancel", onUp); };
    window.addEventListener("pointermove", onMove); window.addEventListener("pointerup", onUp); window.addEventListener("pointercancel", onUp);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLElement>) {
    if (dragActive) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); return; }
    if (!items.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setIndex((i) => (Math.min(i, items.length - 1) + 1) % items.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setIndex((i) => (Math.min(i, items.length - 1) - 1 + items.length) % items.length); }
    else if (e.key === "Enter" && safe >= 0 && (e.target as HTMLElement).tagName !== "BUTTON") {
      e.preventDefault();
      void board.moveTask(items[safe].id, { projectId: board.selectedKey, status: "To do" }, `Moved to ${projectName}.`);
    }
  }

  return <motion.aside ref={panelRef} tabIndex={-1} className="schedule-panel unassigned-panel" role="region" aria-label="Loose tasks"
    data-unassigned-panel="true" onKeyDown={onKeyDown}
    initial={reduce ? false : { opacity: 0, scale: 0.96, y: -4 }} animate={{ opacity: 1, scale: 1, y: 0 }}
    exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
    transition={{ duration: reduce ? 0 : 0.15, ease: "easeOut" }}
    style={pos ? { left: `${pos.x}px`, top: `${pos.y}px` } : undefined}>
    <div className="schedule-panel-header" onPointerDown={onHeaderPointerDown}>
      <span className="schedule-panel-grip" aria-hidden="true"><GripVertical size={15} /></span>
      <h2>Loose tasks <span className="unassigned-count">{items.length}</span></h2>
      <button type="button" className="icon-button" aria-label="Close loose tasks" onClick={onClose}><X size={16} aria-hidden="true" /></button>
    </div>
    <p className="muted text-sm unassigned-hint">Drag onto a column or a project, or press Enter to add to {projectName}.</p>
    <div className="schedule-search">
      <Search size={14} className="schedule-search-icon" aria-hidden="true" />
      <input type="search" aria-label="Filter loose tasks" value={query} placeholder="Filter loose tasks" autoComplete="off"
        onChange={(e) => { setQuery(e.target.value); setIndex(0); }} />
    </div>
    <div className="schedule-lists">
      <div>
        <Reveal show={items.length === 0}><p className="muted text-sm schedule-empty">No loose tasks.</p></Reveal>
        <ul className="schedule-list"><AnimatePresence initial={false}>{items.map((task, i) =>
          <LooseRow key={task.id} task={task} selected={i === safe} projectName={projectName} onSelect={() => setIndex(i)} />)}</AnimatePresence></ul>
      </div>
    </div>
  </motion.aside>;
}
