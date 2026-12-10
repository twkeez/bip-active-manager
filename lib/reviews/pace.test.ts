import { describe, expect, it } from "vitest";
import { computeReviewPace, ratingMath, reviewLinkForPlace, type CountReading } from "@/lib/reviews/pace";

const day = (iso: string, count: number, rating = 4.8): CountReading => ({ at: `${iso}T09:10:00Z`, rating, count });

/** One reading a night from `from` for `days` days, count rising by `perDay`. */
function nightly(from: string, days: number, start: number, perDay: number): CountReading[] {
  const t0 = Date.parse(`${from}T09:10:00Z`);
  return Array.from({ length: days }, (_, i) => ({
    at: new Date(t0 + i * 86_400_000).toISOString(),
    rating: 4.8,
    count: start + Math.floor(i * perDay),
  }));
}

describe("computeReviewPace", () => {
  const now = new Date("2026-12-10T12:00:00Z");

  it("returns empty figures with no readings", () => {
    const pace = computeReviewPace([], now);
    expect(pace.current).toBeNull();
    expect(pace.months).toEqual([]);
  });

  it("counts net new reviews per month and for the last 90 days", () => {
    const readings = nightly("2026-08-01", 132, 100, 0.5); // through Dec 10
    const pace = computeReviewPace(readings, now);
    const nov = pace.months.find((m) => m.month === "2026-11")!;
    expect(nov.newReviews).toBe(15);
    expect(pace.months.at(-1)).toMatchObject({ month: "2026-12", partial: true });
    expect(pace.last90?.newReviews).toBe(45);
    expect(pace.current?.count).toBe(165);
    expect(pace.ageHours).toBeCloseTo(2.83, 1);
  });

  it("leaves months before the history started blank", () => {
    const pace = computeReviewPace(nightly("2026-10-15", 57, 50, 1), now);
    expect(pace.months.find((m) => m.month === "2026-09")?.newReviews).toBeNull();
    expect(pace.months.find((m) => m.month === "2026-10")?.newReviews).toBeNull();
    expect(pace.months.find((m) => m.month === "2026-11")?.newReviews).toBe(30);
    expect(pace.last90).toBeNull();
  });

  it("does not treat a run of failed nights as a quiet month", () => {
    const readings = [day("2026-09-30", 100), day("2026-10-02", 101), day("2026-11-05", 110), day("2026-12-01", 115)];
    const pace = computeReviewPace(readings, now);
    expect(pace.months.find((m) => m.month === "2026-10")?.newReviews).toBeNull();
    expect(pace.months.find((m) => m.month === "2026-11")?.newReviews).toBeNull();
  });

  it("finds the latest rise in the count", () => {
    const readings = [day("2026-12-01", 10), day("2026-12-02", 11), day("2026-12-03", 11), day("2026-12-04", 10)];
    const pace = computeReviewPace(readings, now);
    expect(pace.lastIncreaseAt).toBe("2026-12-02T09:10:00Z");
    expect(pace.quietDays).toBe(8);
  });

  it("keeps a removed review as a net drop", () => {
    const readings = [day("2026-10-31", 20), day("2026-11-30", 19)];
    expect(computeReviewPace(readings, now).months.find((m) => m.month === "2026-11")?.newReviews).toBe(-1);
  });
});

describe("reviewLinkForPlace", () => {
  it("builds Google's write-a-review link", () => {
    expect(reviewLinkForPlace(" ChIJabc ")).toBe("https://search.google.com/local/writereview?placeid=ChIJabc");
  });
});

describe("ratingMath", () => {
  it("counts five-star reviews to the next tenth", () => {
    // 4.7 over 100: reaching 4.75 needs (4.75*100-470)/(5-4.75) = 20.
    expect(ratingMath(4.7, 100)).toMatchObject({ nextTarget: 4.8, fiveStarsNeeded: 20 });
  });
  it("shows the effect of one-star reviews", () => {
    // 4.9 over 250 is shown as 4.8 below 4.85: (1225+n)/(250+n) < 4.85 from n = 4.
    expect(ratingMath(4.9, 250)).toMatchObject({ afterOneStar: 4.88, oneStarsToDrop: 4 });
  });
  it("has no next target at 5.0", () => {
    expect(ratingMath(5, 40)).toMatchObject({ nextTarget: null, fiveStarsNeeded: null });
  });
});
