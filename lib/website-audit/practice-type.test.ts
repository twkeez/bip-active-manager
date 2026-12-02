import { describe, expect, it } from "vitest";
import { buildPrompts } from "./ai-visibility";
import { detectPracticeType } from "./practice-type";
import type { TechnicalCrawl } from "./types";

const crawlWith = (title: string | null, metaDescription: string | null = null) =>
  ({ pages: [{ finalUrl: "https://www.example-vet.com/", finalStatus: 200, softError: null, title, metaDescription }] }) as unknown as TechnicalCrawl;

describe("practice type", () => {
  it("reads a house-call practice from its name or its homepage title", () => {
    expect(detectPracticeType("Cozy Paws At Home Veterinary Care", undefined).type).toBe("mobile");
    expect(detectPracticeType("Maple Street Vet", crawlWith("Mobile Vet in Springfield | Maple Street Vet")).type).toBe("mobile");
    expect(detectPracticeType("Maple Street Vet", crawlWith("Maple Street Vet", "Dr. Lee brings the vet to you.")).type).toBe("mobile");
  });

  it("reads emergency and urgent care from the name", () => {
    expect(detectPracticeType("Riverbend Animal ER", undefined).type).toBe("emergency");
    expect(detectPracticeType("Riverbend Pet Emergency & Specialty", undefined).type).toBe("emergency");
    expect(detectPracticeType("Riverbend Veterinary Urgent Care", undefined).type).toBe("urgent_care");
    expect(detectPracticeType("Riverbend Veterinary Specialty and Emergency Center", undefined).type).toBe("emergency");
  });

  it("keeps a hospital that also offers urgent care as a general practice", () => {
    const found = detectPracticeType("Riverbend Animal Hospital & Urgent Care", undefined);
    expect(found.type).toBe("general");
    expect(found.because).toBe('its name says it is a hospital that also offers "Urgent Care"');
  });

  it("doesn't call a general hospital an emergency one for mentioning emergencies in its title", () => {
    expect(detectPracticeType("Maple Street Animal Hospital", crawlWith("Maple Street Animal Hospital | Wellness, Dental & Emergency Care")).type).toBe("general");
    expect(detectPracticeType("Maple Street Animal Hospital", crawlWith("24 Hour Emergency Vet in Springfield")).type).toBe("emergency");
  });

  it("calls a practice cats-only when its name names no other animal", () => {
    expect(detectPracticeType("The Whisker Cat Clinic", undefined).type).toBe("cat");
    expect(detectPracticeType("Maple Street Pet Hospital and Cat Clinic", undefined).type).toBe("general");
    expect(detectPracticeType("Maple Street Vet", crawlWith("A cats-only veterinary practice in Springfield")).type).toBe("cat");
  });

  it("says why, in words that can go in the report", () => {
    expect(detectPracticeType("Cozy Paws At Home Veterinary Care", undefined).because).toBe('its name says "At Home Veterinary"');
    expect(detectPracticeType("Maple Street Vet", undefined).because).toContain("homepage couldn't be read");
  });
});

describe("questions by practice type", () => {
  const practice = { domain: "example-vet.com", practiceName: "Cozy Paws At Home Veterinary Care", city: "Springfield", state: "IL" };

  it("asks a house-call practice's questions, not an animal hospital's", () => {
    const local = buildPrompts(practice, [], "mobile").filter((p) => p.kind === "local").map((p) => p.text);
    expect(local).toContain("mobile vet in Springfield IL");
    expect(local).toContain("house call veterinarian near Springfield IL");
    expect(local.some((t) => /animal hospital|emergency vet/.test(t))).toBe(false);
    expect(local).toHaveLength(7);
  });

  it("keeps the general questions for a general practice, and by default", () => {
    const general = buildPrompts(practice, [], "general").map((p) => p.text);
    expect(general).toContain("animal hospital near Springfield Illinois");
    expect(buildPrompts(practice, []).map((p) => p.text)).toEqual(general);
  });

  it("asks the same number of local questions for every kind, so runs cost the same", () => {
    for (const type of ["general", "mobile", "emergency", "urgent_care", "cat"] as const) {
      expect(buildPrompts(practice, [], type).filter((p) => p.kind === "local")).toHaveLength(7);
    }
  });
});
