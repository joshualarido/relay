"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useConfirmation } from "./confirm-dialog";
import { Button } from "./ui/button";

export function DataTransfer() {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const { confirm, confirmation } = useConfirmation();

  async function exportData() {
    setPending(true); setError("");
    try {
      const response = await fetch("/api/transfer", { cache: "no-store" });
      if (!response.ok) throw new Error((await response.json()).error || "Could not export.");
      const blob = new Blob([await response.text()], { type: "application/json" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `relay-export-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not export.");
    } finally { setPending(false); }
  }

  async function importData(file: File) {
    setError("");
    let body: string;
    try { body = await file.text(); JSON.parse(body); } catch { setError("That file is not valid JSON."); return; }
    const confirmed = await confirm({
      title: "Replace your workspace?",
      description: "Importing replaces all projects, tasks, events, habits and preferences in this workspace with the file's contents. History is cleared. Export first if you want a backup.",
      action: "Replace and import",
    });
    if (!confirmed) return;
    setPending(true);
    try {
      const response = await fetch("/api/transfer", { method: "POST", headers: { "Content-Type": "application/json" }, body });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not import.");
      toast.success(`Imported ${result.projects} projects, ${result.tasks} tasks, ${result.events} events and ${result.habits} habits.`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not import.");
    } finally { setPending(false); }
  }

  return <div className="stack">
    <p className="muted">Download everything as a JSON file, or load a file exported from another Relay.</p>
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={pending} onClick={exportData}>Export JSON</Button>
      <Button variant="outline" disabled={pending} onClick={() => fileInput.current?.click()}>Import JSON</Button>
      <input ref={fileInput} type="file" accept="application/json,.json" hidden aria-label="Relay export file"
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void importData(file); }} />
    </div>
    {error && <p role="alert" className="error-message">{error}</p>}
    {confirmation}
  </div>;
}
