import { describe, expect, it } from "vitest";
import type { RosterEntry } from "@/lib/basecamp/sheet-roster";
import {
  describeIssues,
  planStrategistAssignments,
  sheetNameFor,
  strategistParts,
  type ClientAssignment,
  type SheetPerson,
} from "./sheet-strategists";

function entry(practiceName: string, strategist: string | null, clientId: number | null): RosterEntry {
  return {
    practiceName,
    packageValue: "Core",
    strategist,
    state: clientId == null ? "unmatched" : "ready",
    clientId,
    clientName: clientId == null ? null : practiceName,
    projectId: null,
    matchedBy: clientId == null ? null : "name",
    candidates: [],
    sharesProjectWith: [],
  };
}

function client(id: number, overrides: Partial<ClientAssignment> = {}): ClientAssignment {
  return {
    id,
    account_name: `Client ${id}`,
    marketing_strategist: null,
    strategist_user_id: null,
    strategist_user_ids: [],
    ...overrides,
  };
}

const daniel: SheetPerson = { id: "u-daniel", email: "daniel@example.com", full_name: "Daniel Reyes", sheet_name: null };
const tom: SheetPerson = { id: "u-tom", email: "tom@example.com", full_name: "Tom Kiesel", sheet_name: null };
const melissa: SheetPerson = { id: "u-melissa", email: "melissa@example.com", full_name: "Melissa Park", sheet_name: null };
const stephanie: SheetPerson = { id: "u-steph", email: "steph@example.com", full_name: "Steph Lane", sheet_name: "Stephanie" };

describe("sheetNameFor", () => {
  it("prefers the saved sheet name, then the first word of the name, then the email", () => {
    expect(sheetNameFor(stephanie)).toBe("stephanie");
    expect(sheetNameFor(daniel)).toBe("daniel");
    expect(sheetNameFor({ sheet_name: null, full_name: "", email: "alex.moore@example.com" })).toBe("alex");
    expect(sheetNameFor({ sheet_name: "  ", full_name: null, email: null })).toBeNull();
    expect(sheetNameFor(null)).toBeNull();
  });
});

describe("strategistParts", () => {
  it("splits shared strategists the way the Home page reads them", () => {
    expect(strategistParts("Daniel/Tom")).toEqual(["Daniel", "Tom"]);
    expect(strategistParts("Melissa & Stephanie")).toEqual(["Melissa", "Stephanie"]);
    expect(strategistParts("  ")).toEqual([]);
  });
});

describe("planStrategistAssignments", () => {
  const people = [daniel, tom, melissa, stephanie];

  it("gives both people on a shared row access and copies the sheet text", () => {
    const plan = planStrategistAssignments([entry("RPVH Main", "Daniel/Tom", 1)], [client(1)], people);
    expect(plan.changes).toHaveLength(1);
    expect(plan.changes[0].after).toEqual({
      marketing_strategist: "Daniel/Tom",
      strategist_user_id: "u-daniel",
      strategist_user_ids: ["u-daniel", "u-tom"],
    });
    expect(plan.clientsPerPerson.get("u-tom")).toBe(1);
    expect(plan.matchedClients).toBe(1);
  });

  it("matches a saved sheet name that differs from the profile name", () => {
    const plan = planStrategistAssignments([entry("Oak Vet", "Stephanie", 2)], [client(2)], people);
    expect(plan.changes[0].after.strategist_user_ids).toEqual(["u-steph"]);
    expect(plan.issues.unknownNames).toEqual([]);
  });

  it("lists NEED and blanks as having no strategist and gives nobody access", () => {
    const plan = planStrategistAssignments(
      [entry("Remedy", "NEED", 3), entry("Blank Vet", null, 4)],
      [client(3, { strategist_user_ids: ["u-daniel"], strategist_user_id: "u-daniel" }), client(4)],
      people,
    );
    expect(plan.issues.noStrategist).toEqual(["Blank Vet", "Remedy"]);
    const remedy = plan.changes.find((c) => c.clientId === 3);
    expect(remedy?.after).toEqual({ marketing_strategist: "NEED", strategist_user_id: null, strategist_user_ids: [] });
  });

  it("lists a name nobody goes by and gives nobody access for it", () => {
    const plan = planStrategistAssignments([entry("Pine Vet", "Alex", 5)], [client(5)], people);
    expect(plan.issues.unknownNames).toEqual([{ name: "Alex", practices: ["Pine Vet"] }]);
    expect(plan.changes[0].after.strategist_user_ids).toEqual([]);
    expect(describeIssues(plan.issues)[0]).toContain('No one goes by "Alex"');
  });

  it("never guesses between two people who go by the same name", () => {
    const otherTom: SheetPerson = { id: "u-tom2", email: "tom@other.example", full_name: "Tom Other", sheet_name: null };
    const plan = planStrategistAssignments([entry("RPVH Main", "Daniel/Tom", 1)], [client(1)], [...people, otherTom]);
    expect(plan.changes[0].after.strategist_user_ids).toEqual(["u-daniel"]);
    expect(plan.issues.sharedNames).toEqual([
      { name: "Tom", people: ["Tom Kiesel", "Tom Other"], practices: ["RPVH Main"] },
    ]);
    expect(describeIssues(plan.issues)[0]).toContain("so neither gets");
  });

  it("clears access on a client the sheet doesn't list but keeps its strategist text", () => {
    const plan = planStrategistAssignments(
      [],
      [client(6, { marketing_strategist: "Melissa", strategist_user_id: "u-melissa", strategist_user_ids: ["u-melissa"] })],
      people,
    );
    expect(plan.changes[0].after).toEqual({ marketing_strategist: "Melissa", strategist_user_id: null, strategist_user_ids: [] });
    expect(plan.matchedClients).toBe(0);
  });

  it("keeps the existing single strategist when the sheet still names them", () => {
    const plan = planStrategistAssignments(
      [entry("RPVH Main", "Daniel/Tom", 1)],
      [client(1, { marketing_strategist: "Daniel/Tom", strategist_user_id: "u-tom", strategist_user_ids: ["u-tom", "u-daniel"] })],
      people,
    );
    expect(plan.changes).toEqual([]);
  });

  it("lists sheet practices that match no client", () => {
    const plan = planStrategistAssignments([entry("Ghost Vet", "Melissa", null)], [], people);
    expect(plan.issues.unmatchedPractices).toEqual(["Ghost Vet"]);
    expect(plan.changes).toEqual([]);
  });
});
