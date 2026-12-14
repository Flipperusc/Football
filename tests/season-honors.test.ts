import { describe, expect, it } from "vitest";
import { calculateSeasonPlayerStats } from "@/lib/stats/calculate";
import { buildSeasonHonors } from "@/lib/stats/season-honors";
import type { PlayerSeasonStats } from "@/lib/stats/types";

function player(id: string, totals: Partial<PlayerSeasonStats> = {}) {
  const [empty] = calculateSeasonPlayerStats({
    players: [{ id, name: "队员" + id }], matchDays: [], assignments: [], goalEvents: [], playerPoints: []
  });
  return { ...empty, jerseyNumber: Number(id), avatarUrl: null, ...totals };
}

describe("ended season honors", () => {
  it("keeps all tied players by ID in public ranking order, including namesakes", () => {
    const first = player("1", { name: "同名", internalGoals: 8, totalAppearances: 4 });
    const second = player("2", { name: "同名", internalGoals: 8, totalAppearances: 5, externalGoals: 7 });
    const third = player("3", { internalGoals: 2, totalAppearances: 20, externalGoals: 20, externalAssists: 20 });
    const [goals, assists] = buildSeasonHonors([first, second, third]);
    expect(goals.value).toBe(8);
    expect(goals.winners.map((row) => row.jerseyNumber)).toEqual([2, 1]);
    expect(assists.winners).toEqual([]);
    first.internalGoals++;
    expect(buildSeasonHonors([first, second, third])[0].winners.map((row) => row.playerId)).toEqual(["1"]);
  });

  it("uses internal attendance only to order keepers and honors every positive category independently", () => {
    const a = player("1", { position: " 门将 ", internalSeasonPoints: 12, internalAppearances: 5,
      totalAppearances: 5, internalGoals: 2, internalAssists: 2, bestDefenderAwards: 3 });
    const b = player("2", { position: "门将", internalSeasonPoints: 12, internalAppearances: 4, totalAppearances: 7 });
    const c = player("3", { position: "前锋", internalSeasonPoints: 12, totalAppearances: 8 });
    const awards = buildSeasonHonors([b, a, c]);
    expect(awards.map(({ title, value }) => [title, value])).toEqual([
      ["金靴", 2], ["助攻王", 2], ["出勤王", 5], ["积分王", 12], ["最佳门将", 12], ["最佳后卫", 3]
    ]);
    expect(awards.map(({ winners }) => winners.map((row) => row.playerId))).toEqual([
      ["1"], ["1"], ["1"], ["3", "2", "1"], ["1", "2"], ["1"]
    ]);
    a.position = "前锋";
    expect(buildSeasonHonors([a, b, c])[4].winners.map((row) => row.playerId)).toEqual(["2"]);
  });

  it("leaves all six awards vacant for no scores, even when zero point keepers appear on the leaderboard", () => {
    for (const candidates of [[], [player("1", { position: "门将" }), player("2", { internalSeasonPoints: -1 })]]) {
      const awards = buildSeasonHonors(candidates);
      expect(awards).toHaveLength(6);
      expect(awards.every(({ winners, value }) => !winners.length && value === null)).toBe(true);
    }
  });
});
