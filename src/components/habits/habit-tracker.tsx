"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { habitDayLevel, habitDays, habitStreaks, trackerStart, type HabitDay, type HabitWithDays } from "@/lib/habits";
import { useContributionTip } from "../contribution-tip";
import { RollingNumber } from "../presence";

const WEEKS = 53;
// Match .habit-grid in globals.css: the weekday label column, the gap and the smallest readable cell.
const LABEL_WIDTH = 34, GAP = 3, CELL_MIN = 13;
const LABELLED_WEEKDAYS: Record<number, string> = { 1: "Mon", 3: "Wed", 5: "Fri" };

const utc = (date: string) => new Date(`${date}T12:00:00Z`);
const dayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });
const longMonthFormat = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

function tipText({ date, due, done }: HabitDay, single: boolean, today: string) {
  const when = dayFormat.format(utc(date)).replace(",", "");
  if (due === 0) return `Nothing due, ${when}`;
  if (!single) return `${done} of ${due} habit${due === 1 ? "" : "s"}, ${when}`;
  return `${done ? "Kept" : date === today ? "Not kept yet" : "Missed"}, ${when}`;
}

/** Month names over the week where each month starts, skipping any without room before the next one or the edge. */
function monthLabels(days: HabitDay[]) {
  const weeks = Math.ceil(days.length / 7);
  const labels: { week: number; text: string }[] = [];
  for (let i = 0; i < days.length; i += 7) {
    const text = monthFormat.format(utc(days[i].date));
    if (labels.at(-1)?.text !== text) labels.push({ week: i / 7, text });
  }
  return labels.filter((label, i) => (labels[i + 1]?.week ?? weeks) - label.week >= 3);
}

/** How many recent weeks fit the element at a readable cell size. The server renders all of them, clipped to the newest. */
function useWeeksThatFit() {
  const ref = useRef<HTMLDivElement>(null);
  const [weeks, setWeeks] = useState(WEEKS);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWeeks(Math.max(1, Math.min(WEEKS, Math.floor((el.clientWidth - LABEL_WIDTH) / (CELL_MIN + GAP)))));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, weeks };
}

/** Current and best streak over a contribution grid: weeks as columns, weekdays as rows. */
export function HabitTracker({ habits, options, selectedId, onSelect, today, weekStart }: {
  /** Habits counted in the grid: all of them, archived ones included, or just the selected one. */
  habits: HabitWithDays[];
  options: { id: string; name: string }[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  today: string;
  weekStart: number;
}) {
  const { tipHandlers, tipElement } = useContributionTip();
  const { ref, weeks } = useWeeksThatFit();
  const days = useMemo(() => habitDays(habits, trackerStart(today, weekStart), today), [habits, today, weekStart]);
  const streaks = useMemo(() => habitStreaks(habits, today), [habits, today]);
  const single = selectedId !== null;
  const visible = days.slice((WEEKS - weeks) * 7);

  const months = new Map<string, { due: number; done: number }>();
  let due = 0, done = 0;
  for (const d of days) {
    if (d.due === 0) continue;
    due += d.due; done += d.done;
    const month = months.get(d.date.slice(0, 7)) ?? { due: 0, done: 0 };
    months.set(d.date.slice(0, 7), { due: month.due + d.due, done: month.done + d.done });
  }

  return <section className="habit-tracker" aria-label="Past year">
    <div className="habit-tracker-head">
      <select aria-label="Show the past year for" value={selectedId ?? ""} onChange={(e) => onSelect(e.target.value || null)}>
        <option value="">All habits</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
      <p className="habit-streak"><span><strong><RollingNumber value={streaks.current} /></strong> {single ? "in a row" : `day${streaks.current === 1 ? "" : "s"} with everything done`}</span><span>Best <strong>{streaks.best}</strong></span></p>
    </div>
    <div className="habit-grid-fit" ref={ref}>
      <div className="habit-grid" role="img" aria-label={`Past year: ${done} of ${due} kept.`} {...tipHandlers}
        style={{ gridTemplateColumns: `${LABEL_WIDTH - GAP}px repeat(${weeks}, minmax(${CELL_MIN}px, 1fr))` }}>
        {monthLabels(visible).map((m) => <span key={m.week} className="habit-grid-label" style={{ gridColumn: `${m.week + 2} / span 3`, gridRow: 1 }}>{m.text}</span>)}
        {Array.from({ length: 7 }, (_, row) => LABELLED_WEEKDAYS[(weekStart + row) % 7] &&
          <span key={row} className="habit-grid-label is-weekday" style={{ gridColumn: 1, gridRow: row + 2 }}>{LABELLED_WEEKDAYS[(weekStart + row) % 7]}</span>)}
        {visible.map((d, i) => <span key={d.date} className="contribution-cell" data-level={habitDayLevel(d) ?? "none"} data-date={d.date}
          data-today={d.date === today || undefined} data-tip={tipText(d, single, today)}
          style={{ gridColumn: Math.floor(i / 7) + 2, gridRow: (i % 7) + 2 }} />)}
      </div>
    </div>
    <ul className="sr-only" aria-label="Past year by month">
      {[...months].map(([month, m]) => <li key={month}>{longMonthFormat.format(utc(`${month}-01`))}: {m.done} of {m.due} kept</li>)}
    </ul>
    {!single && <div className="contribution-legend habit-legend" aria-hidden="true">
      <span>Less</span>{[0, 1, 2, 3, 4].map((l) => <span key={l} className="contribution-cell" data-level={l} />)}<span>More</span>
    </div>}
    {tipElement}
  </section>;
}
