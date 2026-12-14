import { describe, expect, it } from "vitest";
import { monthPeriod, quarterPeriod } from "./dates";
import {
  isReportDue,
  nextQuarterEndName,
  parseCadence,
  periodForMonth,
  periodTiming,
  periodTitle,
  previousTitle,
  shortCalendarDate,
} from "./report-period";

describe("parseCadence", () => {
  it("is quarterly only when set to quarter", () => {
    expect(parseCadence("quarter")).toBe("quarter");
    expect(parseCadence("month")).toBe("month");
    expect(parseCadence(null)).toBe("month");
    expect(parseCadence(undefined)).toBe("month");
    expect(parseCadence("Quarter")).toBe("month");
  });
});

describe("periodForMonth", () => {
  it("is the calendar month for a monthly client", () => {
    expect(periodForMonth("2026-11", "month")).toEqual(monthPeriod(2026, 11));
    expect(periodForMonth("2026-11", "month")).toMatchObject({ start: "2026-11-01", end: "2026-11-30" });
    expect(periodForMonth("2028-02", "month")).toMatchObject({ start: "2028-02-01", end: "2028-02-29" });
  });

  it("is the quarter the month falls in for a quarterly client", () => {
    for (const month of ["2026-10", "2026-11", "2026-12"] as const) {
      expect(periodForMonth(month, "quarter")).toEqual(quarterPeriod(2026, 4));
    }
    expect(periodForMonth("2026-01", "quarter")).toMatchObject({ start: "2026-01-01", end: "2026-03-31" });
    expect(periodForMonth("2026-09", "quarter")).toMatchObject({ start: "2026-07-01", end: "2026-09-30" });
  });
});

describe("isReportDue", () => {
  it("is due every month for a monthly client", () => {
    for (let m = 1; m <= 12; m++) expect(isReportDue(`2026-${String(m).padStart(2, "0")}`, "month")).toBe(true);
  });

  it("is due only in March, June, September and December for a quarterly client", () => {
    const due = [];
    for (let m = 1; m <= 12; m++) if (isReportDue(`2026-${String(m).padStart(2, "0")}`, "quarter")) due.push(m);
    expect(due).toEqual([3, 6, 9, 12]);
  });

  it("names the month the next quarterly report is due", () => {
    expect(nextQuarterEndName("2026-10")).toBe("December");
    expect(nextQuarterEndName("2026-12")).toBe("December");
    expect(nextQuarterEndName("2027-01")).toBe("March");
    expect(nextQuarterEndName("2027-08")).toBe("September");
  });
});

describe("titles", () => {
  it("names a month and the one before it", () => {
    expect(periodTitle(monthPeriod(2026, 11))).toBe("November 2026");
    expect(previousTitle(monthPeriod(2026, 11))).toBe("October 2026");
    expect(previousTitle(monthPeriod(2027, 1))).toBe("December 2026");
  });

  it("names a quarter with its months, and the quarter before it", () => {
    expect(periodTitle(quarterPeriod(2026, 4))).toBe("Q4 2026 (October to December)");
    expect(previousTitle(quarterPeriod(2026, 4))).toBe("Q3 2026");
    expect(previousTitle(quarterPeriod(2027, 1))).toBe("Q4 2026");
  });

  it("writes dates the way the team reads them", () => {
    expect(shortCalendarDate("2026-12-05")).toBe("Dec 5, 2026");
    expect(shortCalendarDate("2027-01-31")).toBe("Jan 31, 2027");
  });
});

describe("periodTiming", () => {
  const november = monthPeriod(2026, 11);

  it("is open through the period's last day", () => {
    expect(periodTiming(november, "2026-11-15")).toEqual({ state: "open", settles: "2026-12-05" });
    expect(periodTiming(november, "2026-11-30").state).toBe("open");
  });

  it("is settling after it ends and before the 5th", () => {
    expect(periodTiming(november, "2026-12-01").state).toBe("settling");
    expect(periodTiming(november, "2026-12-04").state).toBe("settling");
  });

  it("is settled from the 5th", () => {
    expect(periodTiming(november, "2026-12-05").state).toBe("settled");
    expect(periodTiming(november, "2026-12-14").state).toBe("settled");
  });

  it("settles a quarter on the 5th after the quarter ends", () => {
    expect(periodTiming(quarterPeriod(2026, 4), "2026-12-14")).toEqual({ state: "open", settles: "2027-01-05" });
    expect(periodTiming(quarterPeriod(2026, 3), "2026-10-04").state).toBe("settling");
    expect(periodTiming(quarterPeriod(2026, 3), "2026-10-05").state).toBe("settled");
  });
});
