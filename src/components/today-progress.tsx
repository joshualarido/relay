"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { Event, Project, Task } from "@/lib/db/schema";
import type { DayWorkingWindow, WeeklyWorkingHours } from "@/lib/capacity";
import { computeMomentum, contributionLevel, contributionRows, type DailyBar, type MomentumWindow } from "@/lib/momentum";
import { projectHref } from "@/lib/links";
import { MomentumFlame } from "./momentum-flame";

const WINDOWS: { days: MomentumWindow; label: string }[] = [
  { days: 7, label: "7d" },
  { days: 30, label: "30d" },
  { days: 90, label: "90d" },
  { days: 365, label: "1y" },
];

const tipDate = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const tipText = (bar: DailyBar) =>
  `${bar.count === 0 ? "No" : bar.count} task${bar.count === 1 ? "" : "s"} completed on ${tipDate.format(new Date(`${bar.date}T12:00:00Z`))}`;

/** GitHub-style grid: one square per day, filling the full width with no blanks, brighter for more completions. */
function ContributionGrid({ bars, windowDays, summary }: { bars: DailyBar[]; windowDays: number; summary: string }) {
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const max = Math.max(0, ...bars.map((b) => b.count));
  const rows = contributionRows(bars.length);
  const show = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    // Keep the tooltip (~200px wide, centred on the cell) inside the viewport.
    setTip({ text: el.dataset.tip ?? "", x: Math.max(104, Math.min(r.left + r.width / 2, window.innerWidth - 104)), y: r.top });
  };
  return (
    <div className="contribution" data-window={windowDays}>
      <div className="contribution-grid" role="img" aria-label={summary}
        onPointerOver={(e) => { const el = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]"); if (el) show(el); }}
        onPointerLeave={() => setTip(null)}
        style={{ gridTemplateRows: `repeat(${rows}, var(--row))`, gridTemplateColumns: `repeat(${Math.ceil(bars.length / rows)}, minmax(0, 1fr))` }}>
        {bars.map((bar) => <span key={bar.date} className="contribution-cell" data-level={contributionLevel(bar.count, max)} data-date={bar.date} data-tip={tipText(bar)} />)}
      </div>
      <div className="contribution-legend" aria-hidden="true">
        <span>Less</span>{[0, 1, 2, 3, 4].map((l) => <span key={l} className="contribution-cell" data-level={l} />)}<span>More</span>
      </div>
      {tip && <div className="contribution-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>}
    </div>
  );
}

export function TodayProgress({
  tasks,
  projects,
  timezone,
  now,
  workingHours,
  workingHoursOverrides,
  events,
}: {
  tasks: Task[];
  projects: Project[];
  timezone: string;
  now: string;
  workingHours: WeeklyWorkingHours;
  workingHoursOverrides: Record<string, DayWorkingWindow>;
  events: Event[];
}) {
  const [windowDays, setWindowDays] = useState<MomentumWindow>(7);

  const report = useMemo(
    () => computeMomentum(tasks, projects, timezone, windowDays, now, { workingHours, workingHoursOverrides, events }),
    [tasks, projects, timezone, windowDays, now, workingHours, workingHoursOverrides, events],
  );
  const broken = report.breakDays > 0;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const runLine = broken
    ? ["Broken", plural(report.breakDays, "idle day"), ...(report.missedTasks > 0 ? [plural(report.missedTasks, "missed task")] : [])].join(" · ")
    : report.streakDays > 0
      ? `Streak ${plural(report.streakDays, "day")}`
      : report.missedTasks > 0 ? plural(report.missedTasks, "missed task") : null;

  const maxCount = Math.max(1, ...report.dailyBars.map((b) => b.count));
  const deltaText =
    report.deltaCompleted > 0
      ? `+${report.deltaCompleted} vs prior ${windowDays}d`
      : report.deltaCompleted < 0
        ? `${report.deltaCompleted} vs prior ${windowDays}d`
        : null;

  return (
    <section className="today-section progress-section" aria-labelledby="progress-heading">
      <div className="progress-header">
        <h2 id="progress-heading">Progress</h2>
        <div className="view-switch" role="group" aria-label="Progress timeframe">
          {WINDOWS.map(({ days, label }) => (
            <button
              key={days}
              type="button"
              aria-pressed={windowDays === days}
              onClick={() => setWindowDays(days)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="momentum-hero">
        <p className="momentum-caption">Momentum · today</p>
        <div className="momentum-score-row">
          <span className="momentum-number-wrap"><MomentumFlame score={report.score} /><span className="momentum-number">{report.score}</span></span>
          <span className="momentum-denom">/ 100</span>
          <span className="momentum-status" data-status={report.status.toLowerCase().replace(" ", "-")}>
            {report.status}
          </span>
        </div>

        <div className="momentum-track" role="progressbar" aria-valuenow={report.score} aria-valuemin={0} aria-valuemax={100} aria-label="Momentum score">
          <span style={{ width: `${report.score}%` }} />
        </div>

        {runLine && <p className="momentum-run" data-broken={broken || report.streakDays === 0}>{runLine}</p>}

        <p className="momentum-breakdown">
          <span>{report.completedCount} completed{deltaText ? ` (${deltaText})` : ""}</span>
          <span aria-hidden="true">·</span>
          <span>{report.activeDays} of {report.windowDays} active days</span>
          {report.followThroughPct !== null && (
            <>
              <span aria-hidden="true">·</span>
              <span>{report.followThroughPct}% follow-through</span>
            </>
          )}
        </p>
      </div>

      {windowDays === 7 ? (
      <div
        className="momentum-chart"
        data-window={windowDays}
        role="img"
        aria-label={`Daily completions over the last ${windowDays} days: ${report.completedCount} total across ${report.activeDays} active days.`}
      >
        {report.dailyBars.map((bar) => {
          const pct = bar.count > 0 ? Math.max(12, Math.round((bar.count / maxCount) * 100)) : 0;
          return (
            <div key={bar.date} className="momentum-bar-col" title={`${bar.label} (${bar.date}): ${bar.count} completed`}>
              <div className="momentum-bar-track">
                {pct > 0 && <span className="momentum-bar-fill" style={{ height: `${pct}%` }} />}
              </div>
              {windowDays === 7 && <span className="momentum-bar-label">{bar.label}</span>}
            </div>
          );
        })}
      </div>
      ) : (
        <ContributionGrid bars={report.dailyBars} windowDays={windowDays}
          summary={`Daily completions over the last ${windowDays === 365 ? "year" : `${windowDays} days`}: ${report.completedCount} total across ${report.activeDays} active days.`} />
      )}

      {report.activeProjects.length > 0 && (
        <div className="momentum-projects">
          <h3>Active projects</h3>
          <ul className="momentum-project-list">
            {report.activeProjects.map((p) => {
              const pct = p.total > 0 ? Math.round((p.done / p.total) * 100) : 0;
              return (
                <li key={p.id}>
                  <Link href={projectHref(p.id)} className="momentum-project-row">
                    <span className="momentum-project-name">{p.name}</span>
                    <span className="progress-track momentum-project-bar" aria-hidden="true">
                      <span style={{ width: `${pct}%` }} />
                    </span>
                    <span className="momentum-project-meta">
                      {p.done}/{p.total}
                      {p.completedInWindow > 0 ? ` · +${p.completedInWindow}` : ""}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
