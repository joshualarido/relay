"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { X } from "lucide-react";
import type { Habit } from "@/lib/db/schema";
import { currentStretch } from "@/lib/habits";
import type { RecurrenceRule } from "@/lib/recurrence";
import { notifyMutation } from "../mutation-notice";
import { RecurrencePicker } from "../recurrence-picker";
import { Button } from "../ui/button";

/** The details dialog for a new or existing habit. Keep it mounted with `open` false so it can animate out; change its key for each opening. */
export function HabitForm({ open, habit, today, onClose }: { open: boolean; habit?: Habit; today: string; onClose: () => void }) {
  const router = useRouter();
  const current = habit && currentStretch(habit.schedule);
  const [name, setName] = useState(habit?.name ?? "");
  const [startDate, setStartDate] = useState(current?.startDate ?? today);
  const [rule, setRule] = useState<RecurrenceRule>(current?.rule ?? { frequency: "daily", interval: 1, endDate: null });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const nameInput = useRef<HTMLInputElement>(null);
  // A retry of the same input reuses its mutation id, so it can never save twice.
  const attempt = useRef({ payload: "", id: "" });

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input = { name, startDate, recurrenceRule: rule, ...(habit ? { expectedRevision: habit.revision } : {}) };
    const payload = JSON.stringify(input);
    if (attempt.current.payload !== payload) attempt.current = { payload, id: crypto.randomUUID() };
    setPending(true); setError(""); setFields({});
    try {
      const response = await fetch(habit ? `/api/habits/${habit.id}` : "/api/habits", {
        method: habit ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, mutationId: attempt.current.id }),
      });
      const result = await response.json();
      if (!response.ok) { setFields(result.fields ?? {}); throw new Error(result.error); }
      notifyMutation(response, () => router.refresh(), { message: habit ? "Habit updated." : "Habit created." });
      router.refresh();
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not connect. Your input is preserved.");
      setPending(false);
    }
  }

  const problem = (key: string) => fields[key] && <p className="error-message" id={`habit-${key}-error`}>{fields[key].join(" ")}</p>;
  const invalid = (key: string) => ({ "aria-invalid": Boolean(fields[key]), "aria-describedby": fields[key] ? `habit-${key}-error` : undefined });
  const keepOpen = (e: Event) => { if (pending) e.preventDefault(); };

  return <Dialog.Root open={open} onOpenChange={(next) => { if (!next && !pending) onClose(); }}>
    <Dialog.Portal><Dialog.Overlay className="dialog-overlay" />
      <Dialog.Content className="detail-sheet" aria-describedby={undefined} onInteractOutside={keepOpen} onEscapeKeyDown={keepOpen}
        onOpenAutoFocus={(e) => { e.preventDefault(); (habit ? e.currentTarget as HTMLElement : nameInput.current)?.focus(); }}
        onCloseAutoFocus={(e) => {
          // No Dialog.Trigger, so say where focus goes: the habit's row, or the New habit button.
          e.preventDefault();
          document.querySelector<HTMLElement>(habit ? `[data-habit="${habit.id}"] .habit-name` : "#new-habit")?.focus();
        }}>
        <Dialog.Close className="icon-button sheet-close" aria-label="Close details" disabled={pending}><X size={18} aria-hidden="true" /></Dialog.Close>
        <Dialog.Title asChild><h2 className="sheet-title">{habit ? "Edit habit" : "New habit"}</h2></Dialog.Title>
        <form className="habit-form" onSubmit={submit}><fieldset disabled={pending}>
          <div className="sheet-field"><label className="sheet-label" htmlFor="habit-name">Name</label>
            <input id="habit-name" ref={nameInput} value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} {...invalid("name")} />{problem("name")}</div>
          <div className="sheet-field" role="group" aria-labelledby="habit-repeat"><span id="habit-repeat" className="sheet-label">Repeat</span>
            <RecurrencePicker value={rule} onChange={(next) => { if (next) setRule(next); }} required segmented /></div>
          <div className="habit-dates"><div className="sheet-field"><label className="sheet-label" htmlFor="habit-start">Starts</label>
            <input id="habit-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required {...invalid("startDate")} />{problem("startDate")}</div>
            <div className="sheet-field"><label className="sheet-label" htmlFor="habit-end">Ends (optional)</label>
            <input id="habit-end" type="date" value={rule.endDate ?? ""} min={startDate} onChange={(e) => setRule({ ...rule, endDate: e.target.value || null })} {...invalid("recurrenceRule")} />{problem("recurrenceRule")}</div></div>
          {error && <p role="alert" className="error-message">{error}</p>}
          <div className="sheet-actions habit-form-actions">
            <Dialog.Close asChild><Button variant="outline" type="button">Cancel</Button></Dialog.Close>
            <Button type="submit">{pending ? "Saving..." : habit ? "Save habit" : "Create habit"}</Button>
          </div>
        </fieldset></form>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
