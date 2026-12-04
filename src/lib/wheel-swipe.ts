/**
 * Pure state machine for the two-finger trackpad swipe on task rows. A trackpad reports pixel
 * `wheel` events (deltaMode 0); a mouse wheel reports lines/pages and is ignored. The component
 * feeds events to `stepWheel` and calls `endWheel` once the stream goes quiet.
 */
export const WHEEL_LOCK_PX = 10;
export const WHEEL_END_MS = 140;
export const WHEEL_COOLDOWN_MS = 300;

export type WheelSwipeState = {
  phase: "idle" | "undecided" | "horizontal" | "vertical" | "cooldown";
  accX: number;
  accY: number;
  /** Row offset in px; positive = right (complete), negative = left (tomorrow). */
  offset: number;
  lastAt: number;
  cooldownUntil: number;
};

export type WheelSwipeOptions = {
  canRight: boolean;
  canLeft: boolean;
  maxOffset: number;
  threshold: number;
};

export const initialWheelSwipe: WheelSwipeState = {
  phase: "idle",
  accX: 0,
  accY: 0,
  offset: 0,
  lastAt: 0,
  cooldownUntil: 0,
};

function clampOffset(value: number, o: WheelSwipeOptions) {
  let v = Math.max(-o.maxOffset, Math.min(o.maxOffset, value));
  if (v > 0 && !o.canRight) v = 0;
  if (v < 0 && !o.canLeft) v = 0;
  return v;
}

/** `consume: true` means the caller should `preventDefault()` the wheel event. */
export function stepWheel(
  state: WheelSwipeState,
  ev: { deltaX: number; deltaY: number; deltaMode: number; now: number },
  opts: WheelSwipeOptions,
): { state: WheelSwipeState; consume: boolean } {
  if (ev.deltaMode !== 0) return { state, consume: false };
  const horizontalish = ev.deltaX !== 0 && Math.abs(ev.deltaX) >= Math.abs(ev.deltaY);
  let s = state;

  if (s.phase === "cooldown") {
    // Swallow the horizontal inertia tail so it cannot navigate history or restart a swipe.
    if (ev.now < s.cooldownUntil) return { state: s, consume: horizontalish };
    s = initialWheelSwipe;
  } else if (s.phase !== "idle" && ev.now - s.lastAt > WHEEL_END_MS) {
    s = initialWheelSwipe;
  }

  if (s.phase === "idle") s = { ...initialWheelSwipe, phase: "undecided" };
  s = { ...s, lastAt: ev.now };

  if (s.phase === "vertical") return { state: s, consume: false };

  if (s.phase === "horizontal") {
    return { state: { ...s, offset: clampOffset(s.offset - ev.deltaX, opts) }, consume: true };
  }

  // undecided
  const accX = s.accX + ev.deltaX;
  const accY = s.accY + ev.deltaY;
  s = { ...s, accX, accY };
  if (!opts.canLeft && !opts.canRight) return { state: { ...s, phase: "vertical" }, consume: false };
  if (Math.abs(accY) > WHEEL_LOCK_PX && Math.abs(accY) >= Math.abs(accX)) {
    return { state: { ...s, phase: "vertical" }, consume: false };
  }
  if (Math.abs(accX) > WHEEL_LOCK_PX && Math.abs(accX) > Math.abs(accY) * 1.2) {
    const offset = clampOffset(-accX, opts);
    // Swiping toward a side with no action behaves like a vertical gesture.
    if (offset === 0) return { state: { ...s, phase: "vertical" }, consume: false };
    return { state: { ...s, phase: "horizontal", offset }, consume: true };
  }
  // Still undecided: block history navigation early when the motion leans horizontal.
  return { state: s, consume: horizontalish };
}

/** Called when no wheel event arrived for `WHEEL_END_MS`. */
export function endWheel(
  state: WheelSwipeState,
  now: number,
  opts: WheelSwipeOptions,
): { state: WheelSwipeState; commit: "right" | "left" | null } {
  if (state.phase !== "horizontal") {
    return { state: state.phase === "cooldown" ? state : initialWheelSwipe, commit: null };
  }
  const commit =
    state.offset >= opts.threshold && opts.canRight
      ? "right"
      : state.offset <= -opts.threshold && opts.canLeft
        ? "left"
        : null;
  return {
    state: { ...initialWheelSwipe, phase: "cooldown", cooldownUntil: now + WHEEL_COOLDOWN_MS },
    commit,
  };
}
