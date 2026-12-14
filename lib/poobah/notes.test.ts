import { describe, expect, it } from "vitest";
import { notebookHref, notesByClient } from "./notes";
import type { PoobahSummary } from "./types";

const base: PoobahSummary = {
  id: 1,
  name: "A",
  client_id: 10,
  client_name: "A",
  bip_status: "active",
  bip_status_label: "Active",
  status: "All good",
  status_set_at: "2026-12-01T15:00:00Z",
  open_items: 2,
  last_log_date: "2026-12-10",
  updated_at: "2026-12-10T15:00:00Z",
};

describe("notesByClient", () => {
  it("keys notebooks by client and leaves out unlinked ones", () => {
    const notes = notesByClient([base, { ...base, id: 2, client_id: null }], new Date("2026-12-14T15:00:00Z"));
    expect(Object.keys(notes)).toEqual(["10"]);
    expect(notes[10].watchId).toBe(1);
    expect(notes[10].freshness).toEqual({ state: "out_of_date", reason: "There's a newer log entry than the status." });
  });

  it("links a client with a notebook to it, and one without to the start page", () => {
    const notes = notesByClient([base]);
    expect(notebookHref(10, notes[10])).toBe("/client-watch/1");
    expect(notebookHref(11, notes[11])).toBe("/client-watch/client/11");
  });
});
