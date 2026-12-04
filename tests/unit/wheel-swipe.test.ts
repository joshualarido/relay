import { describe, expect, it } from "vitest";
import {
  endWheel,
  initialWheelSwipe,
  stepWheel,
  WHEEL_COOLDOWN_MS,
  type WheelSwipeOptions,
  type WheelSwipeState,
} from "@/lib/wheel-swipe";

const opts: WheelSwipeOptions = { canRight: true, canLeft: true, maxOffset: 120, threshold: 68 };

function run(events: [number, number][], o = opts, start: WheelSwipeState = initialWheelSwipe, t0 = 1000) {
  let state = start;
  const consumed: boolean[] = [];
  events.forEach(([deltaX, deltaY], i) => {
    const r = stepWheel(state, { deltaX, deltaY, deltaMode: 0, now: t0 + i * 16 }, o);
    state = r.state;
    consumed.push(r.consume);
  });
  return { state, consumed, end: t0 + events.length * 16 };
}

describe("wheel swipe", () => {
  it("locks horizontal after ~10px and consumes every event after", () => {
    const { state, consumed } = run([[-4, 0], [-4, 0], [-6, 0], [-10, 0]]);
    expect(state.phase).toBe("horizontal");
    expect(consumed.slice(2)).toEqual([true, true]);
    expect(state.offset).toBe(24); // fingers right (negative deltaX) -> row moves right
  });

  it("does not lock on vertical movement and never consumes it", () => {
    const { state, consumed } = run([[1, 8], [1, 8], [0, 8]]);
    expect(state.phase).toBe("vertical");
    expect(consumed.every((c) => !c)).toBe(true);
  });

  it("does not lock on a diagonal that is not clearly horizontal", () => {
    const { state } = run([[-10, 9], [-10, 9]]);
    expect(state.phase).not.toBe("horizontal");
  });

  it("ignores mouse wheel (line/page delta modes)", () => {
    const r = stepWheel(initialWheelSwipe, { deltaX: -100, deltaY: 0, deltaMode: 1, now: 1 }, opts);
    expect(r.consume).toBe(false);
    expect(r.state).toBe(initialWheelSwipe);
  });

  it("clamps the offset to maxOffset", () => {
    const { state } = run([[-30, 0], [-100, 0], [-100, 0]]);
    expect(state.offset).toBe(120);
  });

  it("commits complete past the threshold when swiping right", () => {
    const { state, end } = run([[-40, 0], [-40, 0]]);
    expect(endWheel(state, end, opts).commit).toBe("right");
  });

  it("commits tomorrow past the threshold when swiping left", () => {
    const { state, end } = run([[40, 0], [40, 0]]);
    expect(endWheel(state, end, opts).commit).toBe("left");
  });

  it("snaps back on a short swipe", () => {
    const { state, end } = run([[-15, 0], [-10, 0]]);
    expect(state.phase).toBe("horizontal");
    const r = endWheel(state, end, opts);
    expect(r.commit).toBeNull();
    expect(r.state.offset).toBe(0);
  });

  it("swallows the inertia tail after a commit, then recovers", () => {
    const { state, end } = run([[-40, 0], [-40, 0]]);
    const ended = endWheel(state, end, opts).state;
    const tail = stepWheel(ended, { deltaX: -20, deltaY: 0, deltaMode: 0, now: end + 50 }, opts);
    expect(tail.consume).toBe(true);
    expect(tail.state.phase).toBe("cooldown");
    // vertical scrolling is not swallowed during the cooldown
    expect(stepWheel(ended, { deltaX: 0, deltaY: 30, deltaMode: 0, now: end + 60 }, opts).consume).toBe(false);
    const later = stepWheel(ended, { deltaX: -20, deltaY: 0, deltaMode: 0, now: end + WHEEL_COOLDOWN_MS + 1 }, opts);
    expect(later.state.phase).toBe("horizontal"); // a new gesture, no longer swallowed
  });

  it("does not move toward a side that has no action", () => {
    const noComplete = { ...opts, canRight: false };
    const { state } = run([[-20, 0], [-20, 0]], noComplete);
    expect(state.phase).toBe("vertical");
    expect(state.offset).toBe(0);
  });

  it("never consumes when the row has no actions", () => {
    const { consumed } = run([[-20, 0], [-20, 0]], { ...opts, canLeft: false, canRight: false });
    expect(consumed.every((c) => !c)).toBe(true);
  });

  it("starts a fresh gesture after a pause longer than the end timeout", () => {
    const first = run([[-40, 0], [-40, 0]]);
    const second = run([[0, 12], [0, 12]], opts, first.state, first.end + 500);
    expect(second.state.phase).toBe("vertical");
    expect(second.state.offset).toBe(0);
  });
});
