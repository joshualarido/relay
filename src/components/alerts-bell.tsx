"use client";

import { useId, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { Dialog, Popover } from "radix-ui";
import { AnimatePresence } from "motion/react";
import { PresenceItem, Reveal } from "./presence";
import { Bell, X } from "lucide-react";
import type { AlertProject, AlertTask, Alerts } from "@/lib/alerts";
import { projectHref } from "@/lib/links";
import { Button } from "./ui/button";
import { MoveActions } from "./catch-up";

const narrowQuery = "(max-width: 760px)";
const subscribe = (onChange: () => void) => {
  const query = matchMedia(narrowQuery);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const useNarrow = () => useSyncExternalStore(subscribe, () => matchMedia(narrowQuery).matches, () => false);

/** Header bell: a popover on desktop and a centred dialog on phones, listing work that needs a day. */
export function AlertsBell({ alerts, today, tomorrow }: { alerts: Alerts; today: string; tomorrow: string }) {
  const [open, setOpen] = useState(false);
  const narrow = useNarrow(), titleId = useId();
  const trigger = <Button variant="ghost" className="alerts-trigger" aria-label={alerts.count ? `Alerts, ${alerts.count}` : "Alerts"} title="Alerts">
    <Bell size={18} aria-hidden="true" />
    {alerts.count > 0 && <span className="alerts-badge" aria-hidden="true">{alerts.count > 99 ? "99+" : alerts.count}</span>}
  </Button>;
  const body = <AlertsPanel alerts={alerts} today={today} tomorrow={tomorrow} onNavigate={() => setOpen(false)} />;

  if (narrow) return <Dialog.Root open={open} onOpenChange={setOpen}>
    <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="dialog-overlay" />
      <Dialog.Content className="alerts-layer alerts-sheet" aria-describedby={undefined}>
        <Dialog.Title className="alerts-title">Alerts</Dialog.Title>
        <Dialog.Close asChild><Button variant="ghost" className="sheet-close" aria-label="Close alerts"><X size={18} aria-hidden="true" /></Button></Dialog.Close>
        {body}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;

  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger asChild>{trigger}</Popover.Trigger>
    <Popover.Portal>
      <Popover.Content className="alerts-layer alerts-popover" align="end" sideOffset={8} collisionPadding={16} aria-labelledby={titleId}>
        <h2 id={titleId} className="alerts-title">Alerts</h2>
        {body}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}

function AlertsPanel({ alerts, today, tomorrow, onNavigate }: { alerts: Alerts; today: string; tomorrow: string; onNavigate: () => void }) {
  const row = (task: AlertTask) => <TaskRow key={task.id} task={task} today={today} tomorrow={tomorrow} onNavigate={onNavigate} />;
  const group = (project: AlertProject) => <ProjectGroup key={project.id} project={project} onNavigate={onNavigate}>{project.tasks.map(row)}</ProjectGroup>;
  const { unscheduled, overdue, deadlineRisk, stalled } = alerts;
  const clear = !unscheduled.total && !overdue.length && !deadlineRisk.length && !stalled.length;
  return <div className="alerts-body">
    <Reveal show={clear}><p className="alerts-clear">All clear</p></Reveal>
    <Reveal show={overdue.length > 0}><Section title="Overdue" count={overdue.length}><ul className="alerts-list"><AnimatePresence initial={false}>{overdue.map(row)}</AnimatePresence></ul></Section></Reveal>
    <Reveal show={deadlineRisk.length > 0}><Section title="Deadline risk" count={deadlineRisk.length}><ul className="alerts-list"><AnimatePresence initial={false}>{deadlineRisk.map(group)}</AnimatePresence></ul></Section></Reveal>
    <Reveal show={unscheduled.total > 0}><Section title="Unscheduled" count={unscheduled.total}><ul className="alerts-list"><AnimatePresence initial={false}>{unscheduled.tasks.map(row)}</AnimatePresence></ul></Section></Reveal>
    <Reveal show={stalled.length > 0}><Section title="Stalled projects" count={stalled.length}><ul className="alerts-list"><AnimatePresence initial={false}>{stalled.map(group)}</AnimatePresence></ul></Section></Reveal>
  </div>;
}

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const id = useId();
  return <section className="alerts-section" aria-labelledby={id}>
    <h3 id={id}>{title} <span className="alerts-count">{count}</span></h3>
    {children}
  </section>;
}

function TaskRow({ task, today, tomorrow, onNavigate }: { task: AlertTask; today: string; tomorrow: string; onNavigate: () => void }) {
  const meta = [task.projectName, task.meta].filter(Boolean).join(" · ");
  return <PresenceItem className="alerts-row" data-alert-task={task.id}>
    <div className="alerts-row-body"><span className="alerts-row-title">{task.title}</span>{meta && <span className="today-meta">{meta}</span>}</div>
    <MoveActions task={task} today={today} tomorrow={tomorrow} pickLabel="Pick day">
      <Button variant="ghost" asChild><Link href={`/?task=${task.id}`} scroll={false} onClick={onNavigate}>Open</Link></Button>
    </MoveActions>
  </PresenceItem>;
}

function ProjectGroup({ project, onNavigate, children }: { project: AlertProject; onNavigate: () => void; children: ReactNode }) {
  return <PresenceItem className="alerts-project" data-alert-project={project.id}>
    <div className="alerts-project-head">
      <div className="alerts-row-body"><span className="alerts-row-title">{project.name}</span><span className="today-meta">{project.meta}</span></div>
      <Button variant="ghost" asChild><Link href={projectHref(project.id)} onClick={onNavigate}>Open<span className="sr-only"> {project.name}</span></Link></Button>
    </div>
    {project.tasks.length > 0 && <ul className="alerts-list alerts-nested"><AnimatePresence initial={false}>{children}</AnimatePresence></ul>}
  </PresenceItem>;
}
