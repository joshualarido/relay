"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import { habitDayLevel, habitDays, habitStreaks, trackerStart, type HabitDay, type HabitWithDays } from "@/lib/habits";
import { useContributionTip } from "../contribution-tip";

const utc = (date: string) => new Date(`${date}T12:00:00Z`);
const dayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });
const longMonthFormat = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

function tipText({ date, due, done }: HabitDay, single: boolean, today: string) {
  const when = dayFormat.format(utc(date));
  if (due === 0) return `Nothing due on ${when}`;
  if (!single) return `${done} of ${due} done on ${when}`;
  return `${done ? "Done" : date === today ? "Not done yet" : "Missed"} on ${when}`;
}

/** Month names over the column where each month starts, skipping any without room before the next one or the edge. */
function monthLabels(days: HabitDay[]) {
  const columns = Math.ceil(days.length / 7);
  const labels: { column: number; text: string }[] = [];
  for (let i = 0; i < days.length; i += 7) {
    const text = monthFormat.format(utc(days[i].date));
    if (labels.at(-1)?.text !== text) labels.push({ column: i / 7 + 1, text });
  }
  return labels.filter((label, i) => (labels[i + 1]?.column ?? columns + 1) - label.column >= 3);
}

/** The past year as a contribution grid (weeks as columns) with current and best streak. */
export function HabitTracker({ habits, options, selectedId, onSelect, today, weekStart }: {
  /** Habits counted in the grid: all of them, archived ones included, or just the selected one. */
  habits: HabitWithDays[];
  options: { id: string; name: string }[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  today: string;
  weekStart: number;
}) {
  const { tipHandlers, tipElement, hideTip } = useContributionTip();
  const scroller = useRef<HTMLDivElement>(null);
  const days = useMemo(() => habitDays(habits, trackerStart(today, weekStart), today), [habits, today, weekStart]);
  const streaks = useMemo(() => habitStreaks(habits, today), [habits, today]);
  const single = selectedId !== null;
  // Narrow screens scroll the grid sideways; start at the most recent weeks.
  useLayoutEffect(() => { if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth; }, []);

  const months = new Map<string, { due: number; done: number }>();
  let due = 0, done = 0;
  for (const d of days) {
    if (d.due === 0) continue;
    due += d.due; done += d.done;
    const month = months.get(d.date.slice(0, 7)) ?? { due: 0, done: 0 };
    months.set(d.date.slice(0, 7), { due: month.due + d.due, done: month.done + d.done });
  }

  return <section className="habit-tracker" aria-label="Tracker">
    <div className="habit-tracker-head">
      <select aria-label="Show in tracker" value={selectedId ?? ""} onChange={(e) => onSelect(e.target.value || null)}>
        <option value="">All habits</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
      <dl className="habit-streaks">
        <div><dt>Current streak</dt><dd>{streaks.current}</dd></div>
        <div><dt>Best streak</dt><dd>{streaks.best}</dd></div>
      </dl>
    </div>
    <div className="habit-grid-scroll" ref={scroller} onScroll={hideTip}>
      <div className="habit-grid" role="img" aria-label={`Past year: ${done} of ${due} due done.`} {...tipHandlers}>
        {monthLabels(days).map((m) => <span key={m.column} className="habit-grid-month" style={{ gridColumn: `${m.column} / span 3` }}>{m.text}</span>)}
        {days.map((d, i) => <span key={d.date} className="contribution-cell" data-level={habitDayLevel(d) ?? "none"} data-date={d.date}
          data-today={d.date === today || undefined} data-tip={tipText(d, single, today)}
          style={{ gridColumn: Math.floor(i / 7) + 1, gridRow: (i % 7) + 2 }} />)}
      </div>
    </div>
    <ul className="sr-only" aria-label="Past year by month">
      {[...months].map(([month, m]) => <li key={month}>{longMonthFormat.format(utc(`${month}-01`))}: {m.done} of {m.due} done</li>)}
    </ul>
    <div className="contribution-legend habit-legend" aria-hidden="true">
      <span className="contribution-cell" data-level="none" /><span className="habit-legend-gap">Nothing due</span>
      <span>Missed</span>{(single ? [0, 4] : [0, 1, 2, 3, 4]).map((l) => <span key={l} className="contribution-cell" data-level={l} />)}<span>{single ? "Done" : "All done"}</span>
    </div>
    {tipElement}
  </section>;
}
