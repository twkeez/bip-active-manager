import { describe, expect, it } from "vitest";
import {
  alertEmail,
  badReviewKey,
  badReviewsToAlert,
  decidePull,
  ratingDrop,
  ratingDropKey,
  replyPrompt,
  type PulledReview,
} from "@/lib/reviews/alerts";

const latest = (count: number, rating: number | null = 4.8) => ({ at: "2026-12-10T09:10:00Z", rating, count });
const now = new Date("2026-12-10T10:00:00Z");
const review = (id: string, rating: number, daysAgo = 1): PulledReview => ({
  reviewId: id,
  rating,
  reviewText: "text",
  profileName: "A. Person",
  reviewedAt: new Date(now.getTime() - daysAgo * 86_400_000).toISOString(),
});

describe("decidePull", () => {
  it("sets a baseline the first time", () => {
    expect(decidePull(null, latest(100))).toEqual({ pull: true, baseline: true, depth: 20 });
  });
  it("pulls only when the count went up, deep enough for the gain", () => {
    expect(decidePull({ lastCount: 100, lastRating: 4.8 }, latest(100))).toEqual({ pull: false });
    expect(decidePull({ lastCount: 100, lastRating: 4.8 }, latest(99))).toEqual({ pull: false });
    expect(decidePull({ lastCount: 100, lastRating: 4.8 }, latest(102))).toEqual({ pull: true, baseline: false, depth: 10 });
    expect(decidePull({ lastCount: 100, lastRating: 4.8 }, latest(130))).toEqual({ pull: true, baseline: false, depth: 35 });
    expect(decidePull({ lastCount: 0, lastRating: null }, latest(500))).toMatchObject({ depth: 60 });
  });
});

describe("badReviewsToAlert", () => {
  const pulled = [review("a", 1), review("b", 2), review("c", 3), review("d", 5), review("e", 1, 30), review("f", 1)];
  it("keeps new, recent one- and two-star reviews", () => {
    expect(badReviewsToAlert(pulled, new Set(["f"]), false, now).map((r) => r.reviewId)).toEqual(["a", "b"]);
  });
  it("alerts nothing on a baseline pull", () => {
    expect(badReviewsToAlert(pulled, new Set(), true, now)).toEqual([]);
  });
});

describe("ratingDrop", () => {
  it("fires on a drop of a tenth or more", () => {
    expect(ratingDrop({ lastCount: 1, lastRating: 4.8 }, latest(1, 4.7))).toEqual({ before: 4.8, after: 4.7 });
    expect(ratingDrop({ lastCount: 1, lastRating: 4.8 }, latest(1, 4.8))).toBeNull();
    expect(ratingDrop({ lastCount: 1, lastRating: 4.7 }, latest(1, 4.8))).toBeNull();
    expect(ratingDrop(null, latest(1, 4.1))).toBeNull();
  });
});

describe("keys and email", () => {
  it("makes stable keys", () => {
    expect(badReviewKey(7, "abc")).toBe("review:7:abc");
    expect(ratingDropKey(7, 4.8, 4.7, "2026-12-10T09:10:00Z")).toBe("drop:7:4.8-4.7:2026-12-10");
  });
  it("writes the bad-review email with the suggested reply", () => {
    const { subject, body } = alertEmail({
      kind: "bad_review",
      practice: "Maple Grove",
      strategist: "Dana",
      pulseUrl: "https://x/review-pulse/7",
      googleReviewsUrl: null,
      rating: 1,
      reviewText: "Long wait.",
      reviewer: "Sam",
      reviewedAt: "2026-12-09T15:00:00Z",
      suggestedReply: "Thank you.",
    });
    expect(subject).toBe("1-star Google review for Maple Grove");
    expect(body).toContain("Long wait.");
    expect(body).toContain("Thank you.");
    expect(body).toContain("Strategist: Dana");
  });
  it("writes the rating-drop email", () => {
    const { subject } = alertEmail({ kind: "rating_drop", practice: "P", strategist: null, pulseUrl: "u", googleReviewsUrl: null, ratingBefore: 4.8, ratingAfter: 4.7 });
    expect(subject).toBe("Google rating dropped to 4.7 for P");
  });
  it("tells Claude not to confirm the reviewer is a client", () => {
    expect(replyPrompt("P", 1, "bad")).toContain("Don't confirm they are a client");
  });
});
