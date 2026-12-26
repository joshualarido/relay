"use client";

import { useMemo, useState } from "react";
import { AnimatePresence } from "motion/react";
import { useRouter } from "next/navigation";
import { Archive, Check, Pencil, Plus, Trash2 } from "lucide-react";
import type { DeletionPreview } from "@/lib/lifecycle";
import { addDays, currentStretch, habitChain, habitStreaks, isHabitDue, weekdayOf, type HabitWithDays } from "@/lib/habits";
import { formatRecurrenceSummary } from "@/lib/recurrence";
import { useConfirmation } from "../confirm-dialog";
import { notifyMutation } from "../mutation-notice";
import { PresenceItem, RollingNumber } from "../presence";
import { MoreMenu } from "../projects/item-menu";
import { TodaySwap } from "../today-swap";
import { Button } from "../ui/button";
import { HabitForm } from "./habit-form";
import { HabitTracker } from "./habit-tracker";
import { tickKey, useHabitTicks } from "./use-habit-ticks";

const WEEKDAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
/** Days shown and tickable per habit. Narrow lists show the last 7 (see .habit-list in globals.css). */
const DAYS = 14;
const longDay = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const shortDay = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const utc = (date: string) => new Date(`${date}T12:00:00Z`);

const idleThisWeek = (habit: HabitWithDays, today: string) => !Array.from({ length: 7 }, (_, i) => addDays(today, -i)).some((d) => isHabitDue(habit.schedule, d));

function scheduleLabel(habit: HabitWithDays, today: string) {
  const { rule, startDate } = currentStretch(habit.schedule);
  const summary = formatRecurrenceSummary(rule).replace("Weekly · ", "");
  if (startDate > today) return `${summary} · starts ${shortDay.format(utc(startDate))}`;
  if (rule.endDate) return `${summary} · ${rule.endDate < today ? "ended" : "until"} ${shortDay.format(utc(rule.endDate))}`;
  // Nothing to tick this week, so say when it comes round.
  if (idleThisWeek(habit, today)) {
    for (let i = 1; i <= 366; i++) if (isHabitDue(habit.schedule, addDays(today, i))) return `${summary}, next ${shortDay.format(utc(addDays(today, i)))}`;
  }
  return summary;
}

async function request(url: string, init?: { method: string; body: unknown }) {
  const response = await fetch(url, init && { method: init.method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(init.body) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return { response, result };
}

export function HabitsView({ habits, today, weekStart }: { habits: HabitWithDays[]; today: string; weekStart: number }) {
  const router = useRouter();
  const [picked, setPicked] = useState<string | null>(null);
  const [form, setForm] = useState<{ habit?: HabitWithDays; open: boolean; opening: number }>({ open: false, opening: 0 });
  const openForm = (habit?: HabitWithDays) => setForm((f) => ({ habit, open: true, opening: f.opening + 1 }));
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});
  const { confirm, confirmation } = useConfirmation();
  const saved = useMemo(() => new Set(habits.flatMap((h) => h.doneDates.map((d) => tickKey(h.id, d)))), [habits]);
  const { isDone, setDone, errors: tickErrors } = useHabitTicks(saved);
  const lastDays = Array.from({ length: DAYS }, (_, i) => addDays(today, i - DAYS + 1));

  // Only these days can be ticked here, so overlay those on the saved history.
  const shown = habits.map((h) => ({ ...h, doneDates: [...h.doneDates.filter((d) => d < lastDays[0]), ...lastDays.filter((d) => isDone(h.id, d))] }));
  const active = shown.filter((h) => !h.archivedAt);
  const selected = active.find((h) => h.id === picked) ?? null;

  async function change(h: HabitWithDays, work: () => Promise<{ response: Response }>, message: string) {
    setActionErrors((all) => ({ ...all, [h.id]: "" }));
    try {
      const { response } = await work();
      notifyMutation(response, () => router.refresh(), { message });
      router.refresh();
    } catch (failure) {
      const text = failure instanceof Error ? failure.message : "Could not connect. Try again.";
      setActionErrors((all) => ({ ...all, [h.id]: text }));
    }
  }

  const archive = (h: HabitWithDays) => change(h, () => request(`/api/habits/${h.id}`, {
    method: "PATCH", body: { archived: true, expectedRevision: h.revision, mutationId: crypto.randomUUID() },
  }), "Habit archived.");

  async function remove(h: HabitWithDays) {
    if (!await confirm({ title: "Delete habit?", action: "Delete", description: `"${h.name}" and its history will be deleted. You can undo this from the toast.` })) return;
    await change(h, async () => {
      const preview = (await request(`/api/habits/${h.id}/deletion`)).result as DeletionPreview;
      return request(`/api/habits/${h.id}/deletion`, { method: "POST", body: { ...preview, mutationId: crypto.randomUUID() } });
    }, "Habit deleted.");
  }

  const dueToday = active.filter((h) => isHabitDue(h.schedule, today));
  const doneToday = dueToday.filter((h) => isDone(h.id, today)).length;
  const streakOf = (h: HabitWithDays) => habitStreaks([h], today).current;
  const newHabit = <Button id="new-habit" onClick={() => openForm()}><Plus size={17} aria-hidden="true" />New habit</Button>;
  return <div className="page">
    <header className="page-heading"><div><h1>Habits</h1>
      {active.length > 0 && <p>{dueToday.length ? <><RollingNumber value={doneToday} /> of {dueToday.length} done today</> : "Nothing due today"}</p>}</div>{active.length > 0 && newHabit}</header>
    <TodaySwap state={active.length ? "habits" : "empty"}>{active.length === 0 ? <div className="today-empty"><p>{habits.length ? "No active habits" : "Add your first habit"}</p>{newHabit}</div> : <>
      <h2 className="sr-only">Your habits</h2>
      <div className="habit-board">
      <div className="habit-row habit-board-head" aria-hidden="true">
        <div className="habit-week">{lastDays.map((date) => <span key={date} className="habit-day" data-today={date === today || undefined}>
          {WEEKDAY_LETTERS[weekdayOf(date)]}<b>{Number(date.slice(8))}</b></span>)}</div>
        <span className="habit-streak-head">Streak</span>
      </div>
      <ul className="habit-list"><AnimatePresence initial={false}>
        {active.map((h) => {
          const error = actionErrors[h.id] || tickErrors[h.id], isSelected = selected?.id === h.id;
          return <PresenceItem key={h.id} className="habit-row" data-habit={h.id}>
            <div className="habit-row-main">
              <button type="button" className="habit-name" aria-haspopup="dialog" onClick={() => openForm(h)}>{h.name}</button>
              <span className="today-meta">{scheduleLabel(h, today)}</span>
            </div>
            <div className="habit-week" data-idle={idleThisWeek(h, today) || undefined} role="group" aria-label={`${h.name}, recent days`}>
              {habitChain(h, lastDays[0], today, today).map(({ date, due, done, left, right }) => {
                const label = `${longDay.format(utc(date))}${date === today ? ", today" : ""}`;
                const day = { className: "habit-day", "data-today": date === today || undefined, "data-left": left ?? undefined, "data-right": right ?? undefined };
                if (!due) return <span key={date} {...day} title={`${label}: not scheduled`} aria-hidden="true"><span className="habit-day-off" /></span>;
                return <button key={date} type="button" role="checkbox" aria-checked={done} aria-label={label} title={label} {...day}
                  onClick={() => setDone(h.id, date, !done)}><span className="habit-day-mark" aria-hidden="true"><Check size={15} strokeWidth={2.5} /></span></button>;
              })}
            </div>
            <button type="button" className="habit-row-streak" aria-pressed={isSelected} aria-label={`${h.name}: ${streakOf(h)} in a row`} title="Show this habit's year" data-none={streakOf(h) === 0 || undefined}
              onClick={() => setPicked(isSelected ? null : h.id)}><strong><RollingNumber value={streakOf(h)} /></strong><span> in a row</span></button>
            <div className="habit-row-menu"><MoreMenu label={`Actions for ${h.name}`} entries={[
              { label: "Edit", icon: <Pencil size={15} aria-hidden="true" />, onSelect: () => openForm(h) },
              { label: "Archive", icon: <Archive size={15} aria-hidden="true" />, onSelect: () => void archive(h) },
              "separator",
              { label: "Delete", icon: <Trash2 size={15} aria-hidden="true" />, danger: true, onSelect: () => void remove(h) },
            ]} /></div>
            {error && <p role="alert" className="error-message text-sm habit-row-error">{error}</p>}
          </PresenceItem>;
        })}
      </AnimatePresence></ul>
      </div>
      <HabitTracker habits={selected ? [selected] : shown} options={active} selectedId={selected?.id ?? null}
        onSelect={setPicked} today={today} weekStart={weekStart} />
    </>}</TodaySwap>
    <HabitForm key={form.opening} open={form.open} habit={form.habit} today={today} onClose={() => setForm((f) => ({ ...f, open: false }))} />
    {confirmation}
  </div>;
}
