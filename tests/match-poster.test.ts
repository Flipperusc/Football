import { describe, expect, it } from "vitest";
import { buildMatchPosterSummary } from "@/lib/stats/match-poster";

const white = { teamColor: "WHITE", rank: 1, matchPoints: 7, needsManualReview: false } as const;
const red = { ...white, teamColor: "RED", rank: 2 } as const;
const blue = { ...white, teamColor: "BLUE", rank: 3, matchPoints: 0 } as const;
const green = { ...white, teamColor: "GREEN", rank: 4, matchPoints: 0 } as const;
const base = { internalFormat: "THREE_TEAM" as const, teamResults: [red, blue, white], awards: [], goalEvents: [] };
const scorer = { name: "阿哲", id: "p1" };
const second = { name: "林川", id: "p2" };
const helper = { name: "小王", id: "p3" };

describe("match poster summary", () => {
  it("respects confirmed ranks when points are tied and keeps all team match points", () => {
    expect(buildMatchPosterSummary(base)).toEqual({
      standings: [
        { teamColor: "WHITE", rank: 1, matchPoints: 7 },
        { teamColor: "RED", rank: 2, matchPoints: 7 },
        { teamColor: "BLUE", rank: 3, matchPoints: 0 }
      ], highlights: []
    });
    const four = buildMatchPosterSummary({ ...base, internalFormat: "FOUR_TEAM", teamResults: [green, ...base.teamResults] });
    expect(four.standings.map((row) => row.teamColor)).toEqual(["WHITE", "RED", "BLUE", "GREEN"]);
  });

  it("does not invent a champion or missing points for incomplete or conflicting results", () => {
    for (const teamResults of [
      [red, blue], [red, blue, { ...white, rank: null }], [red, blue, { ...white, rank: 2 }],
      [red, blue, { ...white, needsManualReview: true }], [red, blue, green]
    ]) {
      const { standings } = buildMatchPosterSummary({ ...base, teamResults });
      expect(standings).toHaveLength(3);
      expect(standings.every((row) => row.rank === null)).toBe(true);
    }
    expect(buildMatchPosterSummary({ ...base, teamResults: [] }).standings[0].matchPoints).toBeNull();
  });

  it("aggregates by formal identity, counts both roles independently and keeps ties", () => {
    const guestGoal = { kind: "NORMAL" as const, count: 1, scorer, assistPlayer: null, scorerIsGuest: true };
    const { highlights } = buildMatchPosterSummary({
      ...base,
      goalEvents: [
        guestGoal,
        { kind: "NORMAL", count: 2, scorer, assistPlayer: null },
        { kind: "NORMAL", count: 3, scorer: second, assistPlayer: null },
        { kind: "NORMAL", count: 1, scorer: { ...second, id: "different" }, assistPlayer: null },
        { kind: "NORMAL", count: 2, scorer: null, assistPlayer: helper },
        { kind: "OWN_GOAL", count: 4, scorer: second, assistPlayer: null }
      ],
      awards: [
        { name: "最佳后卫", player: helper }, { name: " 最佳后卫 ", player: helper },
        { name: "最佳后卫", player: null }, { name: "其他", player: scorer }
      ]
    });
    expect(highlights).toEqual([
      { label: "本场射手", names: ["阿哲", "林川"], score: "3 球" },
      { label: "本场助攻", names: ["小王"], score: "2 次" },
      { label: "最佳后卫", names: ["小王"] }
    ]);
  });
});
