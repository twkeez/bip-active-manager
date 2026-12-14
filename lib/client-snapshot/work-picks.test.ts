import { describe, expect, it } from "vitest";
import { pickedWork, type SnapshotWorkChoice } from "./load";
import { validPicks } from "./work-picks";

const choice = (recordingId: number, picked: boolean, date: string): SnapshotWorkChoice => ({
  recordingId,
  picked,
  date,
  author: "Alex",
  thread: "Marketing Updates",
  excerpt: `Post ${recordingId}`,
  url: null,
});

describe("pickedWork", () => {
  it("keeps only ticked posts, in the client's shape", () => {
    const work = pickedWork([choice(3, true, "2026-11-24T15:00:00Z"), choice(2, false, "2026-11-21T15:00:00Z"), choice(1, true, "2026-11-10T15:00:00Z")]);
    expect(work.map((item) => item.excerpt)).toEqual(["Post 3", "Post 1"]);
    expect(work[0]).not.toHaveProperty("recordingId");
    expect(work[0]).not.toHaveProperty("picked");
  });

  it("shows nothing when nothing is ticked", () => {
    expect(pickedWork([choice(1, false, "2026-11-10T15:00:00Z")])).toEqual([]);
  });
});

describe("validPicks", () => {
  it("accepts the period's own posts, once each, sorted", () => {
    expect(validPicks([30, 10, 30, "20"], [10, 20, 30])).toEqual([10, 20, 30]);
  });

  it("accepts an empty list (nothing shows)", () => {
    expect(validPicks([], [10, 20])).toEqual([]);
  });

  it("refuses a post from another period", () => {
    expect(() => validPicks([10, 99], [10, 20])).toThrow(/isn't one of this period's posts/);
  });

  it("refuses something that isn't a list", () => {
    expect(() => validPicks("10", [10])).toThrow(/must be a list/);
  });
});
