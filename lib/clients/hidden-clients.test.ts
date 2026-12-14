import { describe, expect, it } from "vitest";
import type { RosterEntry } from "@/lib/basecamp/sheet-roster";
import { clientIdsOnSheet, isMissingHiddenColumn, planHiddenPanel, type HideableClient } from "./hidden-clients";

const entry = (over: Partial<RosterEntry>): RosterEntry => ({
  practiceName: "P",
  packageValue: "SEO",
  strategist: null,
  state: "ready",
  clientId: null,
  clientName: null,
  projectId: null,
  matchedBy: "name",
  candidates: [],
  sharesProjectWith: [],
  ...over,
});

const client = (id: number, name: string, over: Partial<HideableClient> = {}): HideableClient => ({
  id,
  account_name: name,
  onboarding_status: null,
  hidden_at: null,
  hidden_by: null,
  ...over,
});

describe("clientIdsOnSheet", () => {
  it("counts matched rows, no-Package rows and every client an ambiguous name could mean", () => {
    const ids = clientIdsOnSheet({
      entries: [
        entry({ clientId: 1 }),
        entry({ state: "no_project", clientId: 2 }),
        entry({ state: "ambiguous", candidates: [{ clientId: 3, clientName: "A", projectId: null }, { clientId: 4, clientName: "A", projectId: null }] }),
        entry({ state: "unmatched", candidates: [{ clientId: 9, clientName: "Look-alike", projectId: null }] }),
      ],
      noPackageClientIds: [5],
    });
    expect([...ids].sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("planHiddenPanel", () => {
  it("offers only shown clients missing from the sheet, and lists hidden ones apart", () => {
    const plan = planHiddenPanel(
      [
        client(1, "On Sheet"),
        client(7, "Zeta Missing"),
        client(8, "Aspire", { onboarding_status: "active" }),
        client(9, "Affectionately Cats", { hidden_at: "2026-12-14T15:00:00Z", hidden_by: "tom@example.com" }),
      ],
      { entries: [entry({ clientId: 1 })], noPackageClientIds: [] },
    );
    expect(plan.notOnSheet).toEqual([
      { id: 8, name: "Aspire", onboarding: true },
      { id: 7, name: "Zeta Missing", onboarding: false },
    ]);
    expect(plan.hidden).toEqual([
      { id: 9, name: "Affectionately Cats", hiddenAt: "2026-12-14T15:00:00Z", hiddenBy: "tom@example.com" },
    ]);
  });
});

describe("isMissingHiddenColumn", () => {
  it("spots the database step not run yet", () => {
    expect(isMissingHiddenColumn("column clients.hidden_at does not exist")).toBe(true);
    expect(isMissingHiddenColumn("permission denied")).toBe(false);
  });
});
