"use client";

import { useEffect } from "react";

/** Phones slide the on-screen keyboard over the page. Publish the part it covers so dialogs can centre in what is left. */
export function KeyboardInset() {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const root = document.documentElement;
    const update = () => {
      // Pinch zoom also shrinks the visual viewport; a real keyboard is taller than any browser bar.
      const covered = view.scale > 1.01 ? 0 : window.innerHeight - view.height;
      const open = covered > 120;
      root.style.setProperty("--view-top", open ? `${view.offsetTop}px` : "0px");
      root.style.setProperty("--keyboard", open ? `${Math.max(0, covered - view.offsetTop)}px` : "0px");
    };
    view.addEventListener("resize", update);
    view.addEventListener("scroll", update);
    return () => { view.removeEventListener("resize", update); view.removeEventListener("scroll", update); };
  }, []);
  return null;
}
