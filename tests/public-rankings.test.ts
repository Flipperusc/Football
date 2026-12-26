import { describe, expect, it } from "vitest";
import { rankingRuleGroups } from "@/lib/ranking-rules";
import { buildPublicRanking, getPlayerRankLabels, resolvePublicRanking } from "@/lib/stats/public-rankings";
import type { PlayerSeasonStats } from "@/lib/stats/types";

function row(id: string, overrides: Partial<PlayerSeasonStats> = {}): PlayerSeasonStats {
  return {
    playerId: id, name: id, position: "前锋",
    internalOwnGoals: 0, internalGoals: 3, internalAssists: 2, internalSeasonPoints: 5,
    internalAppearances: 3, bestDefenderAwards: 1,
    externalGoals: 1, externalAssists: 1, externalAppearances: 1,
    totalGoals: 4, totalAssists: 3, totalAppearances: 4, goalsPerAppearance: 1,
    assistsPerAppearance: 0.75, pointsPerInternalAppearance: 1.67, ...overrides
  };
}

describe("public ranking and profile positions", () => {
  it("uses the rules catalog for every public deep link and metric", () => {
    const keeper = row("林", { position: "门将" });
    const values = rankingRuleGroups.flatMap(group => group.rules.map(rule => {
      expect(resolvePublicRanking(rule.key)).toEqual({ group, rule });
      const ranking = buildPublicRanking([keeper], rule.key);
      expect(ranking.rows).toEqual([keeper]);
      return ranking.formatter(ranking.valueGetter(keeper)) + ranking.metricLabel;
    }));
    expect(values).toEqual([
      "4球", "3助", "4场", "1.00球/场", "5分", "5分", "3球", "2助", "3场", "1次", "1.67分/场",
      "1.00球/场", "1球", "1助", "1场"
    ]);
    for (const key of [null, "", "__proto__", "all-assists-rate", "unknown"]) {
      expect(resolvePublicRanking(key).rule.key).toBe("all-goals");
    }
  });

  it("distinguishes no eligible players from eligible players with no goals", () => {
    const scoreless = row("甲", { goalsPerAppearance: 0, totalGoals: 0, internalGoals: 0 });
    const newcomer = row("乙", { internalAppearances: 2 });
    expect(buildPublicRanking([newcomer], "internal-goals-rate").emptyText).toContain("出勤门槛");
    expect(buildPublicRanking([scoreless, newcomer], "internal-goals-rate")).toMatchObject({
      rows: [], emptyText: "本赛季暂无该项数据"
    });
    expect(buildPublicRanking([scoreless, newcomer], "all-goals-rate").rows).toEqual([newcomer]);
  });

  it("uses the full table even beyond the preview, breaking ties by attendance", () => {
    const stats = Array.from({ length: 11 }, (_, i) => row(String(i), { totalGoals: 20 - i }));
    const tied = row("甲", { totalGoals: 10, totalAppearances: 2, totalAssists: 0, goalsPerAppearance: 5 });
    stats.unshift(tied);
    expect(getPlayerRankLabels(stats, tied.playerId)).toEqual(["第 12 名", "未上榜", "第 12 名", "不足 3 场"]);
    expect(stats[0]).toBe(tied);
  });

  it("keeps a registered goalkeeper in the keeper ranking even without points", () => {
    const keeper = row("林", { position: " 门将 ", internalSeasonPoints: 0 });
    expect(buildPublicRanking([row("陈"), keeper], "internal-goalkeepers").rows).toEqual([keeper]);
    expect(buildPublicRanking([keeper], "internal-points").rows).toEqual([]);
  });
});
