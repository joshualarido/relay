"use client";

import { useEffect, useLayoutEffect, useState, ViewTransition, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { direction, clearDirectionHint, peekDirectionHint, type Direction } from "@/lib/screens";

/**
 * Screen changes: the old screen slides out as the new one slides in, both along the direction of travel.
 * Keyed by pathname, so a query change (opening a task) stays still. The browser animates snapshots (see
 * `::view-transition-*(.screen)` in globals.css), so no transform is left behind to trap fixed-position panels.
 * Browsers without view transitions switch at once.
 */
export function ScreenTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  // Direction of the last change, tracked with the "adjust state during render" pattern.
  const [route, setRoute] = useState<{ current: string; dir: Direction | null }>({ current: pathname, dir: null });
  if (route.current !== pathname) setRoute({ current: pathname, dir: direction(route.current, pathname, peekDirectionHint()) });
  // The leaving screen can no longer be given props, so both halves read the direction from the root element.
  useLayoutEffect(() => { document.documentElement.dataset.screenDirection = route.dir ?? "none"; }, [route]);
  // Hint is cleared once the new screen has committed (not during render, so StrictMode double render is safe).
  useEffect(() => { clearDirectionHint(); }, [pathname]);
  return <ViewTransition key={pathname} enter="screen" exit="screen" default="none">
    <div className="screen-transition">{children}</div>
  </ViewTransition>;
}
