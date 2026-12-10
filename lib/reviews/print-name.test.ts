import { describe, expect, it } from "vitest";
import { printName } from "@/lib/reviews/print-name";

describe("printName", () => {
  it("drops a group prefix and a trailing location note", () => {
    expect(printName("RPVH - Allure Veterinary Partners")).toBe("Allure Veterinary Partners");
    expect(printName("Harmony Animal Hospital (Naples, FL)")).toBe("Harmony Animal Hospital");
    expect(printName("Animal Medical Hospital & Urgent Care (NC)")).toBe("Animal Medical Hospital & Urgent Care");
  });
  it("keeps names that have no labels, including dashes inside the name", () => {
    expect(printName("Oakland Veterinary Referral Services - OVRS")).toBe("Oakland Veterinary Referral Services - OVRS");
    expect(printName("BEEVET Animal Hospital")).toBe("BEEVET Animal Hospital");
  });
});
