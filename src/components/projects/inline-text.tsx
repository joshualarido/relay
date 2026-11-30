"use client";

import { useRef, useState, type ReactNode } from "react";

/**
 * Click-to-edit text. Enter (or blur) saves, Escape cancels. Multiline uses Ctrl/Cmd+Enter to save.
 * The value is saved literally; only an empty required value is refused.
 */
export function InlineText({ value, label, onSave, multiline = false, required = false, placeholder, className, display }: {
  value: string; label: string; onSave: (next: string) => Promise<boolean> | void; multiline?: boolean; required?: boolean;
  placeholder?: string; className?: string; display?: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const finished = useRef(false);
  function start() { finished.current = false; setDraft(value); setEditing(true); }
  async function commit() {
    if (finished.current) return;
    finished.current = true;
    setEditing(false);
    if (draft === value || (required && !draft.trim())) return;
    await onSave(draft);
  }
  if (!editing) return <button type="button" className={`inline-text ${className ?? ""}${value ? "" : " is-empty"}`} title={`Edit ${label}`} onClick={start}>
    {display ?? (value || placeholder)}
  </button>;
  if (multiline) {
    return (
      <textarea
        aria-label={label}
        value={draft}
        autoFocus
        className={`inline-input ${className ?? ""}`}
        rows={3}
        maxLength={20000}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finished.current = true; setEditing(false); }
          else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void commit(); }
        }}
      />
    );
  }
  return (
    <form className="inline-text-form" onSubmit={(e) => { e.preventDefault(); void commit(); }}>
      <input
        type="text"
        aria-label={label}
        value={draft}
        autoFocus
        className={`inline-input ${className ?? ""}`}
        maxLength={500}
        enterKeyHint="done"
        inputMode="text"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finished.current = true; setEditing(false); }
        }}
      />
    </form>
  );
}
