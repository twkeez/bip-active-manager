import { describe, expect, it } from "vitest";
import type { RosterEntry } from "@/lib/basecamp/sheet-roster";
import {
  describeHours,
  describeServices,
  parseTrackingSheet,
  planServiceSync,
  sameService,
  translateBlog,
  translateHours,
  translateLevel,
  type ClientForSheet,
  type TrackingAccount,
} from "./tracking-sheet";

const HEADER = ["Account ", "Marketing Strategist", "Total Package Hours", "Hours for Strategist", "Blog", "SMM", "SEO", "PPC", "ORM"];

function grid(...rows: string[][]): string[][] {
  return [["REMINDER: Don't move columns", "Primary", "", "", "Services Currently Being Utilized"], HEADER, ...rows];
}

function entry(practiceName: string, clientId: number | null): RosterEntry {
  return {
    practiceName,
    packageValue: "Core",
    strategist: null,
    state: clientId == null ? "unmatched" : "ready",
    clientId,
    clientName: clientId == null ? null : practiceName,
    projectId: null,
    matchedBy: clientId == null ? null : "name",
    candidates: [],
    sharesProjectWith: [],
  };
}

function client(id: number, overrides: Partial<ClientForSheet> = {}): ClientForSheet {
  return {
    id,
    account_name: `Client ${id}`,
    onboarding_status: null,
    seo: "N",
    ppc: "N",
    smm: "N",
    orm: "N",
    blog: "N",
    total_package_hours: null,
    hours_for_strategist: null,
    ...overrides,
  };
}

function accounts(...rows: string[][]): TrackingAccount[] {
  return parseTrackingSheet(grid(...rows));
}

describe("parseTrackingSheet", () => {
  it("finds the header row under the reminder and reads columns by name", () => {
    const rows = accounts(["Adobe Animal Hospital", "Melissa/Stephanie", "6.0", "4.5", "1", "P", "PP", "F", "F"]);
    expect(rows).toEqual([
      {
        row: 3,
        account: "Adobe Animal Hospital",
        normalizedName: "adobe animal hospital",
        strategist: "Melissa/Stephanie",
        totalPackageHours: "6.0",
        hoursForStrategist: "4.5",
        blog: "1",
        smm: "P",
        seo: "PP",
        ppc: "F",
        orm: "F",
      },
    ]);
  });

  it("still reads right when columns move", () => {
    const moved = [["SEO", "Account", "Blog", "SMM", "PPC", "ORM", "Hours for Strategist", "Total Package Hours", "Marketing Strategist"], ["F", "Vetama", "0", "0", "P", "N", "2.0", "3.0", "Alex"]];
    const [row] = parseTrackingSheet(moved);
    expect(row).toMatchObject({ account: "Vetama", seo: "F", ppc: "P", totalPackageHours: "3.0", hoursForStrategist: "2.0" });
  });

  it("refuses a sheet missing a column rather than copying the wrong thing", () => {
    expect(() => parseTrackingSheet([["Account", "Blog", "SMM", "SEO", "PPC"]])).toThrow(/missing/);
    expect(() => parseTrackingSheet([["Name", "Blog"]])).toThrow(/Account/);
  });

  it("skips blank rows and trims names", () => {
    const rows = accounts(["", "", "", "", "", "", "", "", ""], ["Flowers Mill Veterinary Hospital ", "Alex", "6.0", "4.5", "1", "0", "PP", "F", "F"]);
    expect(rows.map((r) => r.account)).toEqual(["Flowers Mill Veterinary Hospital"]);
  });
});

describe("codes", () => {
  it("translates service levels", () => {
    expect(translateLevel("F")).toEqual({ ok: true, value: "Foundation" });
    expect(translateLevel("p")).toEqual({ ok: true, value: "Premium" });
    expect(translateLevel("PP")).toEqual({ ok: true, value: "Premium Plus" });
    expect(translateLevel("N")).toEqual({ ok: true, value: "N" });
    expect(translateLevel("0")).toEqual({ ok: true, value: "N" });
    expect(translateLevel("")).toEqual({ ok: true, value: "N" });
    expect(translateLevel("F/P").ok).toBe(false);
  });

  it("translates blog post counts", () => {
    expect(translateBlog("0")).toEqual({ ok: true, value: "N" });
    expect(translateBlog("2")).toEqual({ ok: true, value: "2" });
    expect(translateBlog("lots").ok).toBe(false);
  });

  it("translates hours", () => {
    expect(translateHours("6.0")).toEqual({ ok: true, value: 6 });
    expect(translateHours("")).toEqual({ ok: true, value: null });
    expect(translateHours("six").ok).toBe(false);
  });

  it("treats every way of saying off as the same", () => {
    expect(sameService("N", null)).toBe(true);
    expect(sameService("", "N")).toBe(true);
    expect(sameService("premium", "Premium")).toBe(true);
    expect(sameService("Premium", "Premium Plus")).toBe(false);
    expect(sameService("Premium", "N")).toBe(false);
  });

  it("describes services and hours in plain words", () => {
    const values = { seo: "Premium Plus", ppc: "Foundation", smm: "N", orm: null, blog: "1", total_package_hours: 6, hours_for_strategist: 4.5 };
    expect(describeServices(values)).toBe("SEO Premium Plus, PPC Foundation, Blog 1 a month");
    expect(describeHours(values)).toBe("6 package / 4.5 strategist");
    expect(describeServices({ ...values, seo: "N", ppc: "N", blog: "N" })).toBe("No services");
  });
});

describe("planServiceSync", () => {
  const row = (name: string, cells: Partial<Record<"hours" | "strategistHours" | "blog" | "smm" | "seo" | "ppc" | "orm", string>> = {}) => [
    name,
    "Alex",
    cells.hours ?? "5.0",
    cells.strategistHours ?? "3.5",
    cells.blog ?? "1",
    cells.smm ?? "0",
    cells.seo ?? "PP",
    cells.ppc ?? "F",
    cells.orm ?? "N",
  ];

  it("copies the sheet's values onto the matched client, and only what changed", () => {
    const plan = planServiceSync(
      accounts(row("Caring Paws Animal Hospital")),
      [entry("Caring Paws Animal Hospital", 1)],
      [client(1, { seo: "Premium Plus", ppc: "N", blog: "1", total_package_hours: 5, hours_for_strategist: 3.5 })],
    );
    expect(plan.changes).toHaveLength(1);
    expect(plan.changes[0].update).toEqual({ ppc: "Foundation" });
    expect(plan.changes[0].servicesChanged).toBe(true);
    expect(plan.matchedClients).toBe(1);
  });

  it("makes no change when the client already matches", () => {
    const plan = planServiceSync(
      accounts(row("Vetama", { blog: "0", seo: "N", ppc: "P", hours: "2.0", strategistHours: "2.0" })),
      [entry("Vetama", 1)],
      [client(1, { ppc: "premium", blog: null, total_package_hours: 2, hours_for_strategist: 2 })],
    );
    expect(plan.changes).toEqual([]);
  });

  it("leaves a field it can't read and lists it", () => {
    const plan = planServiceSync(
      accounts(row("Coal Creek Animal Hospital", { ppc: "F/P" })),
      [entry("Coal Creek Animal Hospital", 1)],
      [client(1, { ppc: "Premium" })],
    );
    expect(plan.changes[0].update).not.toHaveProperty("ppc");
    expect(plan.changes[0].after.ppc).toBe("Premium");
    expect(plan.issues.unreadable).toEqual([
      { account: "Coal Creek Animal Hospital", row: 3, field: "ppc", reason: '"F/P" isn\'t F, P, PP or N' },
    ]);
  });

  it("lists a sheet account that reaches no client, and touches nothing for it", () => {
    const plan = planServiceSync(
      accounts(row("Animal Emergency and Referral Center of Minnesota"), row("Long Meadow Veterinary Clinic/Animal ER of Northwest Houston")),
      [entry("Animal Emergency & Referral Center of Minnesota", 1), entry("Unmatched Practice", null)],
      [client(1, { seo: "Premium" })],
    );
    expect(plan.issues.unmatchedAccounts.map((a) => a.account)).toEqual([
      "Animal Emergency and Referral Center of Minnesota",
      "Long Meadow Veterinary Clinic/Animal ER of Northwest Houston",
    ]);
    // Client 1 is on the roster but has no tracking row: left alone, listed.
    expect(plan.changes).toEqual([]);
    expect(plan.issues.rosterWithoutRow).toEqual([
      { clientId: 1, clientName: "Client 1", practiceName: "Animal Emergency & Referral Center of Minnesota" },
    ]);
  });

  it("turns off services and clears hours for a client on neither sheet", () => {
    const plan = planServiceSync(accounts(), [], [client(7, { seo: "Premium", blog: "2", total_package_hours: 4 })]);
    expect(plan.changes).toHaveLength(1);
    expect(plan.changes[0]).toMatchObject({
      source: "not_on_sheet",
      update: { seo: "N", blog: "N", total_package_hours: null },
      servicesChanged: true,
    });
  });

  it("turns off a client listed on the Master Sheet with no Package, and says so", () => {
    const plan = planServiceSync(
      accounts(),
      [],
      [client(7, { seo: "Premium", total_package_hours: 4 }), client(10, { ppc: "Premium" })],
      [7],
    );
    // Sorted by name, so "Client 10" comes first.
    expect(plan.changes.map((c) => [c.clientId, c.source])).toEqual([
      [10, "not_on_sheet"],
      [7, "no_package"],
    ]);
    expect(plan.changes[1]).toMatchObject({ update: { seo: "N", total_package_hours: null } });
  });

  it("leaves a client being onboarded alone until it reaches the sheet", () => {
    const plan = planServiceSync(accounts(), [], [client(8, { seo: "Premium", onboarding_status: "active" })]);
    expect(plan.changes).toEqual([]);
    expect(plan.issues.onboardingNotOnSheet).toEqual([{ clientId: 8, clientName: "Client 8" }]);
  });

  it("does nothing for a client already off and not on the sheet", () => {
    const plan = planServiceSync(accounts(), [], [client(9, { seo: null, blog: "" })]);
    expect(plan.changes).toEqual([]);
  });

  it("applies two sheet rows for one client when they agree, and holds when they disagree", () => {
    const agree = planServiceSync(
      accounts(row("Practice A"), row("Practice B")),
      [entry("Practice A", 1), entry("Practice B", 1)],
      [client(1)],
    );
    expect(agree.changes).toHaveLength(1);

    const disagree = planServiceSync(
      accounts(row("Practice A"), row("Practice B", { seo: "F" })),
      [entry("Practice A", 1), entry("Practice B", 1)],
      [client(1)],
    );
    expect(disagree.changes).toEqual([]);
    expect(disagree.issues.conflicting).toEqual([{ clientId: 1, clientName: "Client 1", accounts: ["Practice A", "Practice B"] }]);
  });

  it("doesn't count a change in hours alone as a service change", () => {
    const plan = planServiceSync(
      accounts(row("Ohana Animal Hospital", { hours: "6.0" })),
      [entry("Ohana Animal Hospital", 1)],
      [client(1, { seo: "Premium Plus", ppc: "Foundation", blog: "1", total_package_hours: 5, hours_for_strategist: 3.5 })],
    );
    expect(plan.changes[0].update).toEqual({ total_package_hours: 6 });
    expect(plan.changes[0].servicesChanged).toBe(false);
  });
});
