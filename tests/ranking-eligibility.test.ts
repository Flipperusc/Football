import { describe, expect, it } from "vitest";
import {
  AVERAGE_RANKING_MIN_APPEARANCES,
  averageRankingScopeByRuleKey,
  filterAverageRankingCandidates,
  getAverageRankingScope,
  meetsAverageRankingAttendance
} from "@/lib/stats/ranking-eligibility";

const rows = [
  { name: "两次", totalAppearances: 2, internalAppearances: 2, externalAppearances: 0 },
  { name: "三次", totalAppearances: 3, internalAppearances: 2, externalAppearances: 1 },
  { name: "四次", totalAppearances: 4, internalAppearances: 4, externalAppearances: 0 },
  { name: "外部三次", totalAppearances: 3, internalAppearances: 0, externalAppearances: 3 }
];

describe("average ranking attendance eligibility", () => {
  it("uses a minimum of three appearances", () => {
    expect(AVERAGE_RANKING_MIN_APPEARANCES).toBe(3);
  });

  it("maps average leaderboard rule keys to their attendance scope", () => {
    expect(getAverageRankingScope("all-goals-rate")).toBe("all");
    expect(getAverageRankingScope("internal-points-rate")).toBe("internal");
    expect(getAverageRankingScope("internal-goals-rate")).toBe("internal");
    expect(getAverageRankingScope("internal-points")).toBeUndefined();
  });

  it("filters by total appearances for all-data average leaderboards", () => {
    expect(filterAverageRankingCandidates(rows, "all").map((row) => row.name)).toEqual(["三次", "四次", "外部三次"]);
  });

  it("filters by internal appearances for internal average leaderboards", () => {
    expect(filterAverageRankingCandidates(rows, "internal").map((row) => row.name)).toEqual(["四次"]);
  });

  it("filters by external appearances for external average leaderboards", () => {
    expect(filterAverageRankingCandidates(rows, "external").map((row) => row.name)).toEqual(["外部三次"]);
  });

  it("exposes a reusable predicate for leaderboard rendering", () => {
    expect(meetsAverageRankingAttendance(rows[0], "all")).toBe(false);
    expect(meetsAverageRankingAttendance(rows[1], "all")).toBe(true);
    expect(Object.keys(averageRankingScopeByRuleKey)).toContain("all-goals-rate");
  });
});
