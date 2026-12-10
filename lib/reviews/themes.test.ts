import { describe, expect, it } from "vitest";
import { parseThemes, themesPrompt, type ThemeReview } from "@/lib/reviews/themes";

const reviews: ThemeReview[] = [
  { rating: 5, text: "Dr. Kim was so gentle with our anxious cat and explained everything.", at: "2026-11-01T00:00:00Z" },
  { rating: 2, text: "Waited over an hour past our appointment time.", at: "2026-10-01T00:00:00Z" },
];

describe("parseThemes", () => {
  it("keeps quotes found in a review and drops invented ones", () => {
    const t = parseThemes(
      'Here you go: {"summary": "Mostly warm.", "praised": [{"label": "Gentle care", "detail": "d", "mentions": 1, "quote": "so gentle with our anxious cat"}, {"label": "Fast", "detail": "d", "mentions": 3, "quote": "in and out in ten minutes"}], "concerns": [{"label": "Waits", "detail": "d", "mentions": 1, "quote": "Waited over an hour"}], "actions": ["Text clients when running late"]}',
      reviews,
    );
    expect(t.praised.map((p) => p.quote)).toEqual(["so gentle with our anxious cat", null]);
    expect(t.concerns[0].quote).toBe("Waited over an hour");
    expect(t.actions).toEqual(["Text clients when running late"]);
  });
  it("rejects a reply with no JSON or no summary", () => {
    expect(() => parseThemes("sorry", reviews)).toThrow();
    expect(() => parseThemes('{"summary": ""}', reviews)).toThrow();
  });
  it("caps the lists and ignores malformed themes", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ label: `T${i}`, detail: "", mentions: i, quote: null }));
    const t = parseThemes(JSON.stringify({ summary: "s", praised: [...many, { nope: 1 }], concerns: many, actions: ["a", "b", "c", "d"] }), reviews);
    expect(t.praised).toHaveLength(5);
    expect(t.concerns).toHaveLength(4);
    expect(t.actions).toHaveLength(3);
  });
});

describe("themesPrompt", () => {
  it("numbers the reviews and keeps names out of quotes", () => {
    const p = themesPrompt("Maple Vet", reviews);
    expect(p).toContain("[1] 5★ 2026-11-01");
    expect(p).toContain("No reviewer names");
  });
});
