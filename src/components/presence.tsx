"use client";

import { useContext, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef, type ElementType, type ReactNode, type RefObject } from "react";
import { AnimatePresence, motion, PresenceContext, usePresence } from "motion/react";

const ENTER = { duration: 180, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
const EXIT = { duration: 150, easing: "ease-in", fill: "forwards" as const };

type PresenceOptions = {
  /** Return true to appear or disappear at once, e.g. when a drag already put the element in place. */
  skip?: () => boolean;
  /** Collapse to this height instead of zero, for content that swaps with a one-line summary. */
  floor?: number;
  /** Spacing the next sibling loses when this element, as the first of its kind, is removed. */
  trailing?: number;
};

/**
 * Open and collapse an element as it joins and leaves its parent. Use inside `AnimatePresence`, whose `initial={false}`
 * keeps the first render still. It runs on height, spacing and opacity only, so it never fights a drag transform.
 */
export function usePresenceMotion(ref: RefObject<HTMLElement | null>, { skip, floor, trailing = 0 }: PresenceOptions = {}) {
  const context = useContext(PresenceContext);
  const [isPresent, safeToRemove] = usePresence();
  const settled = useRef(context === null || context.initial === false);
  useLayoutEffect(() => {
    const el = ref.current;
    const still = settled.current;
    settled.current = false;
    if (el) el.inert = !isPresent;
    if (isPresent && still) return;
    if (!el || skip?.() || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // AnimatePresence notes the exit in its own layout effect, after this one; removal reported before that is lost.
      let live = true;
      if (!isPresent) queueMicrotask(() => { if (live) safeToRemove?.(); });
      return () => { live = false; };
    }
    const style = getComputedStyle(el), parent = el.parentElement && getComputedStyle(el.parentElement);
    const gap = parent?.display.includes("flex") && parent.flexDirection.startsWith("row") ? 0 : parseFloat(parent?.rowGap ?? "") || 0;
    const lead = parseFloat(style.marginTop) === 0 && el.nextElementSibling ? trailing : 0;
    const open: Keyframe = { height: `${el.offsetHeight}px`, opacity: style.opacity, overflow: "clip" };
    const closed: Keyframe = { height: `${floor ?? 0}px`, opacity: 0, overflow: "clip" };
    if (floor === undefined) {
      Object.assign(open, {
        minHeight: "0px", marginTop: style.marginTop, marginBottom: style.marginBottom, paddingTop: style.paddingTop, paddingBottom: style.paddingBottom,
        borderTopWidth: style.borderTopWidth, borderBottomWidth: style.borderBottomWidth,
      });
      Object.assign(closed, {
        minHeight: "0px", marginTop: `${-gap}px`, marginBottom: `${-lead}px`, paddingTop: "0px", paddingBottom: "0px", borderTopWidth: "0px", borderBottomWidth: "0px",
      });
    }
    const animation = isPresent ? el.animate([closed, open], ENTER) : el.animate([open, closed], EXIT);
    if (!isPresent) animation.onfinish = () => safeToRemove?.();
    return () => animation.cancel();
    // Only a change of presence starts an animation; the options are read as they are at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPresent]);
}

/** An element (a list row by default) that opens when added and collapses when removed. Needs an `AnimatePresence` parent and a key. */
export function PresenceItem<T extends ElementType = "li">({ as, skip, floor, trailing, ...props }: { as?: T } & PresenceOptions & Omit<ComponentPropsWithoutRef<T>, "as">) {
  const ref = useRef<HTMLElement>(null);
  usePresenceMotion(ref, { skip, floor, trailing });
  const Tag: ElementType = as ?? "li";
  return <Tag ref={ref} {...props} />;
}

/** Content that opens and closes in place, such as a collapsible section. Children stay on screen until it has closed. */
export function Reveal({ show, children }: { show: boolean; children: ReactNode }) {
  return <AnimatePresence initial={false}>
    {show && <PresenceItem as="div" key="reveal" className="reveal">{children}</PresenceItem>}
  </AnimatePresence>;
}

/** A number that rolls up when it grows and down when it shrinks. */
export function RollingNumber({ value, className }: { value: number; className?: string }) {
  const [last, setLast] = useState({ value, step: 1 });
  if (last.value !== value) setLast({ value, step: value > last.value ? 1 : -1 });
  const travel = { rise: (step: number) => ({ y: `${step * 60}%`, opacity: 0 }), rest: { y: 0, opacity: 1 }, leave: (step: number) => ({ y: `${step * -60}%`, opacity: 0 }) };
  return <span className={`rolling-number ${className ?? ""}`}><AnimatePresence mode="popLayout" initial={false} custom={last.step}>
    <motion.span key={value} custom={last.step} variants={travel} initial="rise" animate="rest" exit="leave" transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>{value}</motion.span>
  </AnimatePresence></span>;
}

/** The latest non-null value, so a closing dialog keeps its content while it animates out. */
export function useLinger<T>(value: T | null): T | null {
  const [kept, setKept] = useState(value);
  if (value !== null && value !== kept) setKept(value);
  return value ?? kept;
}
