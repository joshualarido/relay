"use client";

import { useState, type PointerEvent } from "react";

/** Hover/tap tooltip for contribution cells: spread `tipHandlers` on the grid and give cells a `data-tip`. */
export function useContributionTip() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const hideTip = () => setTip(null);
  const tipHandlers = {
    onPointerOver: (e: PointerEvent) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
      if (!el) return;
      const r = el.getBoundingClientRect();
      // Keep the tooltip (~200px wide, centred on the cell) inside the viewport.
      setTip({ text: el.dataset.tip ?? "", x: Math.max(104, Math.min(r.left + r.width / 2, window.innerWidth - 104)), y: r.top });
    },
    onPointerLeave: hideTip,
  };
  const tipElement = tip && <div className="contribution-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>;
  return { tipHandlers, tipElement, hideTip };
}
