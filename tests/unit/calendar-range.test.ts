import { describe, expect, it } from "vitest";
import { formatVisibleRange, touchSwipeStep } from "@/lib/calendar-range";

describe("formatVisibleRange", () => {
  it("formats a week inside one month", () => {
    expect(formatVisibleRange("2026-12-08", "2026-12-15", "Week")).toBe("8–14 Dec 2026");
  });
  it("formats a week across months", () => {
    expect(formatVisibleRange("2026-11-29", "2026-12-06", "Week")).toBe("29 Nov – 5 Dec 2026");
  });
  it("formats a week across years", () => {
    expect(formatVisibleRange("2026-12-29", "2027-01-05", "Week")).toBe("29 Dec 2026 – 4 Jan 2027");
  });
  it("formats a month", () => {
    expect(formatVisibleRange("2026-12-01", "2027-01-01", "Month")).toBe("December 2026");
  });
});

describe("touchSwipeStep", () => {
  it("flick right goes to the previous period, left to the next", () => {
    expect(touchSwipeStep(120, 10, 200)).toBe(-1);
    expect(touchSwipeStep(-120, 10, 200)).toBe(1);
  });
  it("ignores short, vertical or slow gestures", () => {
    expect(touchSwipeStep(30, 0, 100)).toBe(0);
    expect(touchSwipeStep(100, 90, 100)).toBe(0);
    expect(touchSwipeStep(200, 0, 1500)).toBe(0);
  });
});
