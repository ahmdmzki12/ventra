import { describe, expect, it } from "vitest";
import type { Mission } from "../api/types";
import { filterMissionHistory, HISTORY_PAGE_SIZE, pageMissionHistory } from "./history";

const missions = Array.from({ length: 5 }, (_, i): Mission => ({
  id: `mission-${i + 1}`,
  type: "smart_purchase",
  status: i === 4 ? "failed" : "completed",
  input: { title: `Product ${i + 1}` },
  failure_reason: null,
  question: null,
  created_at: new Date(2026, 11, 20 - i).toISOString(),
  started_at: null,
}));

describe("mission history", () => {
  it("shows four missions per page and keeps the remaining mission on the next page", () => {
    expect(HISTORY_PAGE_SIZE).toBe(4);
    expect(pageMissionHistory(missions, 1).missions.map((m) => m.id)).toEqual(["mission-1", "mission-2", "mission-3", "mission-4"]);
    expect(pageMissionHistory(missions, 2).missions.map((m) => m.id)).toEqual(["mission-5"]);
  });

  it("searches mission titles and filters by status together", () => {
    const result = filterMissionHistory(missions, "product 5", "failed");
    expect(result.map((m) => m.id)).toEqual(["mission-5"]);
    expect(filterMissionHistory(missions, "not found")).toEqual([]);
  });
});
