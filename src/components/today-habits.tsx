"use client";

import { useMemo } from "react";
import { Check } from "lucide-react";
import type { DueHabit } from "@/services/habits";
import { tickKey, useHabitTicks } from "./habits/use-habit-ticks";
import { burstFrom } from "./task-complete";

/** Habits due today. One tap anywhere on the row ticks or unticks; ticked habits stay in place. */
export function TodayHabits({ today, habits }: { today: string; habits: DueHabit[] }) {
  const saved = useMemo(() => new Set(habits.filter((h) => h.done).map((h) => tickKey(h.id, today))), [habits, today]);
  const { isDone, setDone, errors } = useHabitTicks(saved);
  return <section className="today-section today-habits" aria-labelledby="today-habits-heading">
    <h2 id="today-habits-heading">Habits</h2>
    <ul className="today-list">
      {habits.map((h) => {
        const checked = isDone(h.id, today), streak = h.streakBefore + (checked ? 1 : 0);
        return <li key={h.id} className="today-row-wrap">
          <button type="button" role="checkbox" aria-checked={checked} className="habit-check" onClick={(e) => {
            if (!checked) burstFrom(e.currentTarget.querySelector(".habit-box"));
            setDone(h.id, today, !checked);
          }}>
            <span className="habit-box" aria-hidden="true"><Check size={13} /></span>
            <span className="habit-check-name">{h.name}</span>
            {streak >= 2 && <span className="today-meta habit-check-streak">{streak} in a row</span>}
          </button>
          {errors[h.id] && <p role="alert" className="error-message text-sm habit-check-error">{errors[h.id]}</p>}
        </li>;
      })}
    </ul>
  </section>;
}
