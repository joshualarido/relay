"use client";

import { useMemo } from "react";
import { Check } from "lucide-react";
import type { DueHabit } from "@/services/habits";
import { tickKey, useHabitTicks } from "./habits/use-habit-ticks";
import { burstFrom } from "./task-complete";

/** Habits due today. One tap anywhere on the row ticks or unticks; ticked habits stay in place. */
export function TodayHabits({ today, habits }: { today: string; habits: DueHabit[] }) {
  const saved = useMemo(() => new Set(habits.filter((h) => h.done).map((h) => tickKey(h.id, today))), [habits, today]);
  const { isDone, setDone, error } = useHabitTicks(saved);
  const done = habits.filter((h) => isDone(h.id, today)).length;
  return <section className="today-section" aria-labelledby="today-habits-heading">
    <div className="today-queue-header">
      <h2 id="today-habits-heading">Habits</h2>
      <span className="today-meta">{done} of {habits.length} done</span>
    </div>
    {error && <p role="alert" className="error-message text-sm">{error}</p>}
    <ul className="today-list">
      {habits.map((h) => {
        const checked = isDone(h.id, today);
        return <li key={h.id} className="today-row-wrap">
          <button type="button" role="checkbox" aria-checked={checked} className="habit-check" onClick={(e) => {
            if (!checked) burstFrom(e.currentTarget.querySelector(".habit-box"));
            setDone(h.id, today, !checked);
          }}>
            <span className="habit-box" aria-hidden="true"><Check size={13} /></span>
            <span className="habit-check-name">{h.name}</span>
          </button>
        </li>;
      })}
    </ul>
  </section>;
}
