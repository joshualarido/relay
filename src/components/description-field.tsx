"use client";

import { AnimatePresence, motion } from "motion/react";
import { ChevronRight } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import Markdown, { type Components } from "react-markdown";
import { continueList, descriptionSummary, wrapBold, type TextEdit } from "@/lib/markdown-editing";
import { PresenceItem } from "./presence";

// No remark-gfm: `- [ ]` stays plain text. No rehype-raw: raw HTML is skipped.
const allowedElements = ["p", "strong", "em", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "a", "code", "br"];
const components: Components = {
  a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
};

/**
 * A Markdown description: collapsed to one muted line, expands to formatted text, and edits
 * in a textarea (Ctrl/Cmd+B bolds, Enter continues lists). Blur or Ctrl/Cmd+Enter saves,
 * Escape cancels. The value is saved literally.
 */
export function DescriptionField({ value, label, onSave, placeholder = "Add a description", className }: {
  value: string; label: string; onSave: (next: string) => Promise<boolean> | void; placeholder?: string; className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const finished = useRef(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const pendingSelection = useRef<TextEdit | null>(null);

  useLayoutEffect(() => {
    const sel = pendingSelection.current;
    if (sel && textarea.current) {
      textarea.current.setSelectionRange(sel.start, sel.end);
      pendingSelection.current = null;
    }
  });

  function start() { finished.current = false; setDraft(value); setEditing(true); setExpanded(true); }
  async function commit() {
    if (finished.current) return;
    finished.current = true;
    setEditing(false);
    if (draft === value) return;
    await onSave(draft);
  }
  function apply(edit: TextEdit) { pendingSelection.current = edit; setDraft(edit.text); }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finished.current = true; setEditing(false); }
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void commit(); }
    else if (e.key.toLowerCase() === "b" && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      apply(wrapBold(el.value, el.selectionStart, el.selectionEnd));
    } else if (e.key === "Enter" && !e.shiftKey && !e.altKey && el.selectionStart === el.selectionEnd) {
      const edit = continueList(el.value, el.selectionStart);
      if (edit) { e.preventDefault(); apply(edit); }
    }
  }

  const rootClass = `description-field ${className ?? ""}`;
  if (editing) {
    return <div className={rootClass}>
      <textarea
        ref={textarea}
        aria-label={label}
        value={draft}
        autoFocus
        className="inline-input description-input"
        rows={Math.min(12, Math.max(3, draft.split("\n").length + 1))}
        maxLength={20000}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={onKeyDown}
      />
    </div>;
  }
  if (!value) {
    return <div className={rootClass}>
      <button type="button" className="inline-text is-empty" title={`Edit ${label}`} onClick={start}>{placeholder}</button>
    </div>;
  }
  return <div className={`${rootClass}${expanded ? " is-expanded" : ""}`}>
    <button type="button" className="description-toggle" aria-expanded={expanded}
      aria-label={expanded ? `Collapse ${label}` : `Expand ${label}`} onClick={() => setExpanded(!expanded)}>
      <ChevronRight size={14} aria-hidden="true" />
    </button>
    <AnimatePresence mode="wait" initial={false}>{expanded
      ? <PresenceItem as="div" key="body" floor={24} className="description-body">
        <div className="description-markdown" title={`Edit ${label}`}
          onClick={(e) => { if (!(e.target as HTMLElement).closest("a")) start(); }}>
          <Markdown allowedElements={allowedElements} unwrapDisallowed skipHtml components={components}>{value}</Markdown>
        </div>
        <button type="button" className="text-quiet description-edit" onClick={start}>Edit</button>
      </PresenceItem>
      : <motion.button key="summary" type="button" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.06 }} className="inline-text description-summary" title={`Expand ${label}`} onClick={() => setExpanded(true)}>
        {descriptionSummary(value) || value.trim()}
      </motion.button>}</AnimatePresence>
  </div>;
}
