import { describe, expect, it } from "vitest";
import { closeRange, windowLimits, windowProblem } from "@/lib/input-window";

const ctx = { gazettedAt: "2027-01-04", today: "2027-01-05", firstReadingAt: null as string | null };

describe("Public input window rules", () => {
  it("accepts a sensible window", () => {
    expect(windowProblem("2027-01-05", "2027-01-26", ctx)).toBeNull();
  });
  it("refuses windows that make no sense", () => {
    expect(windowProblem("2027-01-03", "2027-01-26", { ...ctx, today: null })).toMatch(/before the bill is gazetted/);
    expect(windowProblem("2027-01-04", "2027-01-26", ctx)).toMatch(/in the past/);
    expect(windowProblem("2027-01-06", "2027-01-08", ctx)).toMatch(/at least 7 days/);
    expect(windowProblem("2027-01-06", "2027-05-01", ctx)).toMatch(/at most 90 days/);
    expect(windowProblem("2027-01-06", "2027-01-20", { ...ctx, firstReadingAt: "2027-01-18" })).toMatch(/close by the first reading/);
  });
  it("lets an urgent bill have a shorter window", () => {
    expect(windowProblem("2027-01-06", "2027-01-09", { ...ctx, urgent: true })).toBeNull();
    expect(windowProblem("2027-01-06", "2027-01-08", { ...ctx, urgent: true })).toMatch(/urgent bill/);
  });
  it("fixes the start once the window has opened, and keeps the end in the future", () => {
    const open = { ...ctx, currentOpens: "2026-12-20", gazettedAt: "2026-12-18" };
    expect(windowProblem("2027-01-06", "2027-01-20", open)).toMatch(/cannot change/);
    expect(windowProblem("2026-12-20", "2027-01-04", open)).toMatch(/today or in the past/);
    expect(windowProblem("2026-12-20", "2027-01-20", open)).toBeNull();
  });
  it("tells the calendar which closing days are allowed", () => {
    const l = windowLimits({ ...ctx, firstReadingAt: "2027-01-30" });
    expect(l.openFrom).toBe("2027-01-05");
    expect(l.openTo).toBe("2027-01-23");
    expect(closeRange("2027-01-05", l)).toEqual({ from: "2027-01-12", to: "2027-01-30" });
  });
});
