"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { triggerDragHaptic } from "../drag-feel";

export const tickKey = (habitId: string, date: string) => `${habitId}:${date}`;

/**
 * Optimistic habit ticks. A tick shows at once, saves in the background and rolls back on failure.
 * Quick repeat taps on one day are sent in order, so the last tap is what is kept.
 * `errors` holds the last failed save per habit id, to show beside its row.
 * `saved` holds the server's done keys and must be a stable reference between server renders.
 */
export function useHabitTicks(saved: ReadonlySet<string>) {
  const router = useRouter();
  const [wanted, setWanted] = useState<Record<string, boolean>>({});
  const [synced, setSynced] = useState(saved);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const queue = useRef(new Map<string, Promise<void>>());
  const latest = useRef(new Map<string, number>());

  if (synced !== saved) {
    setSynced(saved);
    setWanted((all) => Object.fromEntries(Object.entries(all).filter(([key, done]) => saved.has(key) !== done)));
  }

  const isDone = (habitId: string, date: string) => wanted[tickKey(habitId, date)] ?? saved.has(tickKey(habitId, date));

  function setDone(habitId: string, date: string, done: boolean) {
    const key = tickKey(habitId, date), turn = (latest.current.get(key) ?? 0) + 1;
    latest.current.set(key, turn);
    if (done) triggerDragHaptic();
    setErrors((all) => ({ ...all, [habitId]: "" }));
    setWanted((all) => ({ ...all, [key]: done }));
    queue.current.set(key, (queue.current.get(key) ?? Promise.resolve()).then(async () => {
      try {
        const response = await fetch(`/api/habits/${habitId}/log`, {
          method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date, done }),
        });
        if (!response.ok) throw new Error((await response.json()).error);
      } catch (failure) {
        if (latest.current.get(key) === turn) setWanted((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== key)));
        const message = failure instanceof Error && failure.message ? failure.message : "Could not save. Try again.";
        setErrors((all) => ({ ...all, [habitId]: message }));
      }
      router.refresh();
    }));
  }

  return { isDone, setDone, errors };
}
