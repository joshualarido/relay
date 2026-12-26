"use client";

import { useMemo } from "react";
import { AnimatePresence } from "motion/react";
import { Check } from "lucide-react";
import type { DueHabit } from "@/services/habits";
import { tickKey, useHabitTicks } from "./habits/use-habit-ticks";
import { PresenceItem, RollingNumber } from "./presence";
import { burstFrom } from "./task-complete";

/** Habits due today. One tap anywhere on the row ticks or unticks; ticked habits stay in place. */
export function TodayHabits({ today, habits }: { today: string; habits: DueHabit[] }) {
  const saved = useMemo(() => new Set(habits.filter((h) => h.done).map((h) => tickKey(h.id, today))), [habits, today]);
  const { isDone, setDone, errors } = useHabitTicks(saved);
  return <AnimatePresence initial={false}>{habits.length > 0 && <PresenceItem as="section" key="habits" className="today-section today-habits" aria-labelledby="today-habits-heading">
    <div className="today-habits-head"><h2 id="today-habits-heading">Habits</h2>
      <span className="today-meta"><RollingNumber value={habits.filter((h) => isDone(h.id, today)).length} /> of {habits.length} done</span></div>
    <ul className="today-list"><AnimatePresence initial={false}>
      {habits.map((h) => {
        const checked = isDone(h.id, today), streak = h.streakBefore + (checked ? 1 : 0);
        return <PresenceItem key={h.id} className="today-row-wrap">
          <button type="button" role="checkbox" aria-checked={checked} className="habit-check" onClick={(e) => {
            if (!checked) burstFrom(e.currentTarget.querySelector(".habit-box"));
            setDone(h.id, today, !checked);
          }}>
            <span className="habit-box" aria-hidden="true"><Check size={13} /></span>
            <span className="habit-check-name">{h.name}</span>
            {streak >= 2 && <span className="today-meta habit-check-streak"><RollingNumber value={streak} /> in a row</span>}
          </button>
          {errors[h.id] && <p role="alert" className="error-message text-sm habit-check-error">{errors[h.id]}</p>}
        </PresenceItem>;
      })}
    </AnimatePresence></ul>
  </PresenceItem>}</AnimatePresence>;
}
