import { describe, expect, it } from "vitest";
import { calculateSeasonPlayerStats } from "@/lib/stats/calculate";

type SeasonInput = Parameters<typeof calculateSeasonPlayerStats>[0];

const roster = [
  { id: "b", name: "乙", position: "门将" },
  { id: "a", name: "甲" },
  { id: "c", name: "丙" }
];

describe("season aggregation", () => {
  it("counts valid attendance once per day and keeps unassigned participants out of attendance", () => {
    const input: SeasonInput = {
      players: roster,
      matchDays: [
        { id: "i", seasonId: "s", type: "INTERNAL" },
        { id: "j", seasonId: "s", type: "INTERNAL" },
        { id: "e", seasonId: "s", type: "EXTERNAL" }
      ],
      assignments: [
        { matchDayId: "i", teamColor: "RED", playerId: "a" },
        { matchDayId: "i", teamColor: "BLUE", playerId: "a" },
        { matchDayId: "j", teamColor: "GREEN", playerId: "a", pointsEligible: false },
        { matchDayId: "e", teamColor: "EXTERNAL", playerId: "a" },
        { matchDayId: "e", teamColor: "RED", playerId: "b" },
        { matchDayId: "i", teamColor: "EXTERNAL", playerId: "b" },
        { matchDayId: "missing", teamColor: "RED", playerId: "b" },
        { matchDayId: "i", teamColor: "RED", playerId: "unknown" }
      ],
      goalEvents: [
        { matchDayId: "i", matchType: "INTERNAL", scorerId: "a", assistPlayerId: "b", count: 2 },
        { matchDayId: "i", matchType: "INTERNAL", scorerId: null, assistPlayerId: "a", count: 2 },
        { matchDayId: "j", matchType: "INTERNAL", scorerId: "b", assistPlayerId: null, count: 1 },
        { matchDayId: "i", matchType: "INTERNAL", scorerId: "a", assistPlayerId: "b", count: 2, kind: "OWN_GOAL" },
        { matchDayId: "e", matchType: "EXTERNAL", scorerId: "a", assistPlayerId: "a", count: 2 },
        { matchDayId: "e", matchType: "EXTERNAL", scorerId: "a", count: 3, kind: "OWN_GOAL" },
        { matchDayId: "e", matchType: "EXTERNAL", scorerId: "unknown", count: 2 }
      ],
      playerPoints: [
        { matchDayId: "i", playerId: "a", basePoints: 4, bonusPoints: 0, totalPoints: 4 },
        { matchDayId: "j", playerId: "a", basePoints: 2, bonusPoints: -1, totalPoints: 1 }
      ],
      awards: [
        { matchDayId: "j", playerId: "b", name: " 最佳后卫 ", points: 0 },
        { matchDayId: "i", playerId: "b", name: "最佳后卫", points: 1 },
        { matchDayId: "j", playerId: "a", name: "最佳球员", points: 1 },
        { matchDayId: "i", playerId: null, name: "最佳后卫", points: 1 }
      ]
    };
    const original = structuredClone(input);
    const result = calculateSeasonPlayerStats(input);
    expect(input).toEqual(original);
    expect(result.map((row) => row.playerId)).toEqual(["b", "a", "c"]);
    expect(result[0]).toMatchObject({
      position: "门将", internalGoals: 1, internalAssists: 2, totalAppearances: 0,
      goalsPerAppearance: 0, assistsPerAppearance: 0, bestDefenderAwards: 2
    });
    expect(result[1]).toEqual({
      playerId: "a", name: "甲", position: null,
      internalGoals: 2, internalAssists: 2, internalOwnGoals: 2, internalSeasonPoints: 5,
      internalAppearances: 2, externalAppearances: 1, externalGoals: 2, externalAssists: 2,
      totalAppearances: 3, totalGoals: 4, totalAssists: 4, bestDefenderAwards: 0,
      goalsPerAppearance: 1.33, assistsPerAppearance: 1.33, pointsPerInternalAppearance: 2.5
    });
    expect(result[2]).toMatchObject({ totalGoals: 0, totalAssists: 0, totalAppearances: 0, internalSeasonPoints: 0 });
  });

  it("does not carry data across recalculations or depend on an awards array", () => {
    const input = { players: roster, matchDays: [], assignments: [], goalEvents: [], playerPoints: [] };
    const first = calculateSeasonPlayerStats(input);
    first[0].internalGoals = 12;
    const next = calculateSeasonPlayerStats(input);
    expect(next.every((row) => row.internalGoals === 0 && row.bestDefenderAwards === 0)).toBe(true);
    expect(calculateSeasonPlayerStats({ ...input, players: [] })).toEqual([]);
  });
});
