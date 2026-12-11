import { Temporal } from "temporal-polyfill";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * Header label for the calendar's visible period. `start` is inclusive and `end` exclusive
 * (FullCalendar's `currentStart`/`currentEnd`), both as ISO dates.
 * Week: "8–14 Dec 2026", "29 Nov – 5 Dec 2026", "29 Dec 2026 – 4 Jan 2027". Month: "December 2026".
 */
export function formatVisibleRange(start: string, end: string, view: "Week" | "Month"): string {
  const a = Temporal.PlainDate.from(start);
  if (view === "Month") return `${LONG_MONTHS[a.month - 1]} ${a.year}`;
  const b = Temporal.PlainDate.from(end).subtract({ days: 1 });
  if (Temporal.PlainDate.compare(a, b) >= 0) return `${a.day} ${MONTHS[a.month - 1]} ${a.year}`;
  if (a.year !== b.year) return `${a.day} ${MONTHS[a.month - 1]} ${a.year} – ${b.day} ${MONTHS[b.month - 1]} ${b.year}`;
  if (a.month !== b.month) return `${a.day} ${MONTHS[a.month - 1]} – ${b.day} ${MONTHS[b.month - 1]} ${b.year}`;
  return `${a.day}–${b.day} ${MONTHS[b.month - 1]} ${b.year}`;
}

/** Touch swipe classifier: a quick, clearly horizontal flick. Returns the period step or 0. */
export const TOUCH_SWIPE_MIN_PX = 60;
export const TOUCH_SWIPE_MAX_MS = 700;
export function touchSwipeStep(dx: number, dy: number, ms: number): -1 | 0 | 1 {
  if (ms > TOUCH_SWIPE_MAX_MS) return 0;
  if (Math.abs(dx) < TOUCH_SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  return dx > 0 ? -1 : 1;
}
