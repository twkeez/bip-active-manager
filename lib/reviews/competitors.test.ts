import { describe, expect, it } from "vitest";
import { rankNearby } from "@/lib/reviews/competitors";

const l = (name: string, rating: number | null, reviewCount: number | null, isYou = false) => ({ name, domain: null, category: "Veterinarian", rating, reviewCount, miles: 1, position: 1, isYou });

describe("rankNearby", () => {
  it("places the practice among nearby vets on reviews and rating", () => {
    const r = rankNearby({ name: "You", rating: 4.8, reviewCount: 300 }, [l("A", 4.9, 500), l("B", 4.5, 120), l("C", 4.7, null)]);
    expect(r.of).toBe(4);
    expect(r.reviewsPlace).toBe(2);
    expect(r.ratingPlace).toBe(2);
    expect(r.rows.map((x) => x.name)).toEqual(["A", "You", "B", "C"]);
    expect(r.avgReviews).toBe(310);
  });
  it("ignores the practice's own listing in the results", () => {
    const r = rankNearby({ name: "You", rating: 5, reviewCount: 10 }, [l("You on Maps", 5, 10, true), l("A", 4, 20)]);
    expect(r.of).toBe(2);
    expect(r.reviewsPlace).toBe(2);
    expect(r.ratingPlace).toBe(1);
  });
});
