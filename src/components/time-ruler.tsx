"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { X } from "lucide-react";
import { firstFreeSlot, snapMinutes, type MinuteRange } from "@/lib/calendar-schedule";

const FIRST = 6 * 60;
const LAST = 23 * 60;
const PX_PER_MIN = 0.8; // 48px per hour
const STEP = 15;

const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const clamp = (m: number) => Math.max(FIRST, Math.min(LAST, m));

/**
 * A popover hour ruler (06:00–23:00, 15-minute snap). Press and drag to paint a range, or tap start then end.
 * Busy events are dim blocks; the first free slot of `defaultMinutes` is a ghost that Enter accepts.
 */
export function TimeRuler({
  title, point, busy, window: work, defaultMinutes = 60, onCommit, onAllDay, onClose,
}: {
  title: string;
  point: { x: number; y: number } | null;
  busy: MinuteRange[];
  window: MinuteRange;
  defaultMinutes?: number;
  onCommit: (start: number, end: number) => void;
  onAllDay: () => void;
  onClose: () => void;
}) {
  const reduce = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState<MinuteRange | null>(null);
  const [anchor, setAnchor] = useState<number | null>(null); // first tap, waiting for the second
  const painting = useRef<{ from: number; moved: boolean } | null>(null);
  const ghostStart = useMemo(
    () => firstFreeSlot(busy, { start: Math.max(FIRST, work.start), end: Math.min(LAST, work.end) }, defaultMinutes)
      ?? firstFreeSlot(busy, { start: FIRST, end: LAST }, defaultMinutes),
    [busy, work.start, work.end, defaultMinutes],
  );
  const ghost = ghostStart === null ? null : { start: ghostStart, end: ghostStart + defaultMinutes };
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  // Open on the working window and take focus; clicking away leaves the event as it is.
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = Math.max(0, ((ghost?.start ?? work.start) - FIRST - 60) * PX_PER_MIN);
    rootRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    function onDown(e: PointerEvent) { if (!rootRef.current?.contains(e.target as Node)) closeRef.current(); }
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, []);

  const minuteAt = (clientY: number) => {
    const top = trackRef.current!.getBoundingClientRect().top;
    return clamp(snapMinutes((clientY - top) / PX_PER_MIN + FIRST, STEP));
  };
  const span = (a: number, b: number): MinuteRange => {
    const start = Math.min(a, b), end = Math.max(a, b);
    return end - start < STEP ? { start, end: Math.min(LAST, start + STEP) } : { start, end };
  };

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const m = minuteAt(e.clientY);
    painting.current = { from: m, moved: false };
    if (anchor === null) setRange({ start: m, end: Math.min(LAST, m + STEP) });
  }
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const p = painting.current;
    if (!p) return;
    const m = minuteAt(e.clientY);
    if (m !== p.from) p.moved = true;
    if (p.moved) setRange(span(p.from, m));
  }
  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const p = painting.current;
    painting.current = null;
    if (!p) return;
    if (p.moved) { const r = span(p.from, minuteAt(e.clientY)); setAnchor(null); onCommit(r.start, r.end); return; }
    // A tap: the first sets the start, the second sets the end.
    if (anchor === null) { setAnchor(p.from); setRange({ start: p.from, end: Math.min(LAST, p.from + STEP) }); return; }
    const r = span(anchor, p.from === anchor ? anchor + STEP : p.from);
    setAnchor(null);
    onCommit(r.start, r.end);
  }

  function chip(minutes: number) {
    const start = anchor ?? range?.start ?? ghost?.start ?? work.start;
    onCommit(start, Math.min(LAST, start + minutes));
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
    else if (e.key === "Enter" && (e.target as HTMLElement).tagName !== "BUTTON") {
      e.preventDefault(); e.stopPropagation();
      const r = range ?? ghost;
      if (r) onCommit(r.start, r.end);
    }
  }

  const pos = useMemo(() => {
    if (typeof window === "undefined" || !point) return undefined;
    const w = 240, h = 420, pad = 12;
    return { left: Math.max(pad, Math.min(point.x + 8, window.innerWidth - w - pad)), top: Math.max(pad, Math.min(point.y - 40, window.innerHeight - h - pad)) };
  }, [point]);

  const hours = [];
  for (let m = FIRST; m <= LAST; m += 60) hours.push(m);
  const shown = range ?? ghost;

  return <motion.div ref={rootRef} className="time-ruler" role="dialog" aria-label={`Set time for ${title}`} tabIndex={-1}
    initial={reduce ? false : { opacity: 0, scale: 0.96, y: -4 }} animate={{ opacity: 1, scale: 1, y: 0 }}
    exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }} transition={{ duration: reduce ? 0 : 0.15, ease: "easeOut" }}
    style={pos} onKeyDown={onKeyDown}>
    <div className="time-ruler-head">
      <strong>{anchor !== null ? `From ${fmt(anchor)}, tap the end` : range ? `${fmt(range.start)}–${fmt(range.end)}` : "Drag to set time"}</strong>
      <button type="button" className="icon-button" aria-label="Keep all day" onClick={onClose}><X size={15} aria-hidden="true" /></button>
    </div>
    <div className="time-ruler-chips">
      <button type="button" className="chip" onClick={() => chip(30)}>30m</button>
      <button type="button" className="chip" onClick={() => chip(60)}>1h</button>
      <button type="button" className="chip" onClick={() => chip(120)}>2h</button>
      <button type="button" className="chip" onClick={onAllDay}>All day</button>
    </div>
    <div ref={scrollRef} className="time-ruler-scroll">
      <div ref={trackRef} className="time-ruler-track" data-time-ruler-track="true" style={{ height: (LAST - FIRST) * PX_PER_MIN }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        onPointerCancel={() => { painting.current = null; }}>
        {hours.map((m) => <div key={m} className="time-ruler-hour" style={{ top: (m - FIRST) * PX_PER_MIN }}><span>{fmt(m)}</span></div>)}
        <div className="time-ruler-work" style={{ top: (Math.max(FIRST, work.start) - FIRST) * PX_PER_MIN, height: Math.max(0, Math.min(LAST, work.end) - Math.max(FIRST, work.start)) * PX_PER_MIN }} />
        {busy.filter((b) => b.end > FIRST && b.start < LAST).map((b, i) =>
          <div key={i} className="time-ruler-busy" data-busy="true" style={{ top: (clamp(b.start) - FIRST) * PX_PER_MIN, height: (clamp(b.end) - clamp(b.start)) * PX_PER_MIN }}>
            <span className="sr-only">Busy {fmt(b.start)} to {fmt(b.end)}</span>
          </div>)}
        {shown && <div className={range ? "time-ruler-range" : "time-ruler-ghost"} data-ghost={range ? undefined : "true"}
          style={{ top: (shown.start - FIRST) * PX_PER_MIN, height: (shown.end - shown.start) * PX_PER_MIN }}>
          <span>{fmt(shown.start)}–{fmt(shown.end)}</span>
        </div>}
      </div>
    </div>
    <p className="sr-only" aria-live="polite">{shown ? `${range ? "Selected" : "Suggested"} ${fmt(shown.start)} to ${fmt(shown.end)}. Press Enter to save.` : ""}</p>
  </motion.div>;
}
