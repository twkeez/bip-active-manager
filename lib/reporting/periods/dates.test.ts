import { describe, expect, it } from "vitest";
import { monthPeriod, periodsDue, previousPeriod, quarterPeriod, settleDate, todayEastern } from "./dates";

describe("report periods", () => {
  it("covers whole months, leap years included", () => {
    expect(monthPeriod(2026, 11)).toEqual({ kind: "month", start: "2026-11-01", end: "2026-11-30", label: "2026-11" });
    expect(monthPeriod(2028, 2).end).toBe("2028-02-29");
    expect(monthPeriod(2027, 2).end).toBe("2027-02-28");
    expect(monthPeriod(2026, 0)).toMatchObject({ start: "2025-12-01", end: "2025-12-31" });
  });

  it("covers whole quarters", () => {
    expect(quarterPeriod(2026, 4)).toEqual({ kind: "quarter", start: "2026-10-01", end: "2026-12-31", label: "2026-Q4" });
    expect(quarterPeriod(2026, 1)).toMatchObject({ start: "2026-01-01", end: "2026-03-31" });
    expect(quarterPeriod(2027, 0)).toMatchObject({ label: "2026-Q4" });
  });

  it("compares a month with the month before, across the year", () => {
    expect(previousPeriod(monthPeriod(2027, 1))).toMatchObject({ start: "2026-12-01", end: "2026-12-31" });
    expect(previousPeriod(monthPeriod(2026, 3))).toMatchObject({ start: "2026-02-01", end: "2026-02-28" });
  });

  it("compares a quarter with the quarter before, across the year", () => {
    expect(previousPeriod(quarterPeriod(2027, 1))).toMatchObject({ label: "2026-Q4" });
    expect(previousPeriod(quarterPeriod(2026, 3))).toMatchObject({ start: "2026-04-01", end: "2026-06-30" });
  });

  it("pulls on the 5th of the month after the period ends", () => {
    expect(settleDate(monthPeriod(2026, 11))).toBe("2026-12-05");
    expect(settleDate(monthPeriod(2026, 12))).toBe("2027-01-05");
    expect(settleDate(quarterPeriod(2026, 4))).toBe("2027-01-05");
  });

  it("lists the settled months and quarters to keep", () => {
    expect(periodsDue("2026-12-14").map((p) => p.label)).toEqual(["2026-11", "2026-10", "2026-09", "2026-Q3", "2026-Q2"]);
    // Before the 5th, last month is not settled yet.
    expect(periodsDue("2027-01-04").map((p) => p.label)).toEqual(["2026-11", "2026-10", "2026-09", "2026-Q3", "2026-Q2"]);
    expect(periodsDue("2027-01-05").map((p) => p.label)).toEqual(["2026-12", "2026-11", "2026-10", "2026-Q4", "2026-Q3"]);
  });

  it("reads today in Eastern time", () => {
    // 3 AM UTC on Jan 5 is still Jan 4 in New York.
    expect(todayEastern(new Date("2027-01-05T03:00:00Z"))).toBe("2027-01-04");
    expect(todayEastern(new Date("2027-01-05T12:00:00Z"))).toBe("2027-01-05");
  });
});
