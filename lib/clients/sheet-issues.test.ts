import { describe, expect, it } from "vitest";
import { masterIssueList, planIssueChanges, trackingIssueList, type FoundIssue } from "@/lib/clients/sheet-issues";

const combined = "Long Meadow Veterinary Clinic/Animal ER of Northwest Houston";

describe("trackingIssueList", () => {
  it("turns each tracking sheet problem into one issue with a key that ignores the row number", () => {
    const list = trackingIssueList({
      unmatchedAccounts: [{ account: combined, row: 40, reason: "No practice on the Master Sheet with a Package has this name" }],
      unreadable: [{ account: "Coal Creek", row: 20, field: "ppc", reason: 'Can\'t read "F/P"' }],
      conflicting: [{ clientId: 7, clientName: "Client 7", accounts: ["A", "B"] }],
      rosterWithoutRow: [{ clientId: 9, clientName: "Client 9", practiceName: "Client 9" }],
      onboardingNotOnSheet: [{ clientId: 11, clientName: "New one" }],
    });
    expect(list.map((i) => i.key)).toEqual([
      "tracking:unmatched:long meadow veterinary clinicanimal er of northwest houston",
      "tracking:unreadable:coal creek:ppc",
      "tracking:conflict:7",
      "tracking:no-row:9",
    ]);
    expect(list[0].text).toBe(
      `Row 40, "${combined}", doesn't match any practice with a Package on the Master Sheet, so its services and hours aren't used.`,
    );
    expect(list.every((i) => i.sheet === "tracking")).toBe(true);

    const moved = trackingIssueList({
      unmatchedAccounts: [{ account: combined, row: 41, reason: "No practice on the Master Sheet with a Package has this name" }],
      unreadable: [],
      conflicting: [],
      rosterWithoutRow: [],
      onboardingNotOnSheet: [],
    });
    expect(moved[0].key).toBe(list[0].key);
  });
});

describe("masterIssueList", () => {
  it("lists names no one goes by, shared names and unmatched practices, and leaves NEED out", () => {
    const list = masterIssueList({
      unknownNames: [{ name: "Daniell", practices: ["Practice A"] }],
      sharedNames: [{ name: "Tom", people: ["Tom K", "Tom B"], practices: ["Practice B"] }],
      noStrategist: ["Remedy"],
      unmatchedPractices: ["Animal Emergency and Referral Center of Minnesota"],
    });
    expect(list.map((i) => i.key)).toEqual([
      "master:unknown-name:daniell",
      "master:shared-name:tom",
      "master:unmatched:animal emergency and referral center of minnesota",
    ]);
    expect(list.every((i) => i.sheet === "master")).toBe(true);
  });
});

describe("planIssueChanges", () => {
  const issue = (key: string, sheet: "tracking" | "master" = "tracking", text = key): FoundIssue => ({ key, sheet, text });

  it("opens new issues, keeps open ones, and closes the ones the sheet no longer shows", () => {
    const changes = planIssueChanges(
      [
        { id: 1, issue_key: "a", sheet: "tracking", text: "a", status: "open" },
        { id: 2, issue_key: "b", sheet: "tracking", text: "b", status: "open" },
        { id: 3, issue_key: "m", sheet: "master", text: "m", status: "open" },
      ],
      { tracking: [issue("a"), issue("c")], master: [issue("m", "master", "m reworded")] },
    );
    expect(changes.open.map((i) => i.key)).toEqual(["c"]);
    expect(changes.seen).toEqual([
      { id: 1, text: null },
      { id: 3, text: "m reworded" },
    ]);
    expect(changes.gone).toEqual([2]);
  });

  it("doesn't reopen an issue someone marked not a problem", () => {
    const changes = planIssueChanges([{ id: 1, issue_key: "a", sheet: "tracking", text: "a", status: "dismissed" }], {
      tracking: [issue("a")],
      master: [],
    });
    expect(changes.open).toEqual([]);
  });

  it("leaves a sheet's open issues alone when that sheet couldn't be worked out", () => {
    const changes = planIssueChanges(
      [
        { id: 1, issue_key: "a", sheet: "tracking", text: "a", status: "open" },
        { id: 2, issue_key: "m", sheet: "master", text: "m", status: "open" },
      ],
      { tracking: null, master: [] },
    );
    expect(changes.gone).toEqual([2]);
  });

  it("never closes a Client Services Tracking sheet issue on a read, since that sheet isn't read", () => {
    const changes = planIssueChanges(
      [{ id: 5, issue_key: "build:marketing:rivertown animal hospital", sheet: "build", text: "r", status: "open" }],
      { tracking: [], master: [] },
    );
    expect(changes.gone).toEqual([]);
  });

  it("opens each issue once even when it's found twice", () => {
    const changes = planIssueChanges([], { tracking: [issue("a"), issue("a")], master: null });
    expect(changes.open).toHaveLength(1);
  });
});
