import { describe, expect, it } from "vitest";
import { buildPlayerActivities, groupPlayerActivities } from "@/lib/stats/player-activity";

describe("player activity timeline", () => {
  it("keeps same-day matches distinct and orders all sections before points", () => {
    const events = buildPlayerActivities(["first", "second"].map((id) => ({
      id, type: "INTERNAL" as const, date: "2026-12-13", internalFormat: "FOUR_TEAM" as const,
      internalGames: [{ id: "a", sectionNo: 3 }, { id: "b", sectionNo: 1 }],
      goalEvents: [
        { id: id + "1", internalGameId: "a", scorerId: "p", count: 2 },
        { id: id + "2", internalGameId: "b", scorerId: null, assistPlayerId: "p", count: 1 },
        { id: id + "3", internalGameId: "b", scorerId: "p", kind: "OWN_GOAL" as const, count: 1 }
      ],
      playerPoints: [{ id, playerId: "p", basePoints: 3, bonusPoints: 1 }]
    })), []);
    const groups = groupPlayerActivities(events);
    expect(groups).toHaveLength(2);
    for (const group of groups) {
      expect(group.summary).toBe("2 球 · 1 助 · 4 分 · 乌龙 1");
      expect(group.events.map(event => event.sectionNo)).toEqual([1, 1, 3, undefined, undefined]);
    }
  });
  it("shows an own goal as an event without a personal goal or assist increase", () => {
    const rows = buildPlayerActivities([{ id: "m", date: "2026-10-19T00:00:00Z", type: "INTERNAL",
      internalGames: [{ id: "g", sectionNo: 1 }], playerPoints: [],
      goalEvents: [{ id: "own", internalGameId: "g", scorerId: "p1", assistPlayerId: "p2", kind: "OWN_GOAL", count: 1 }]
    }], []);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "OWN_GOAL", playerId: "p1", changeLabel: "不计个人进球和助攻" });
    expect(rows[0].description).toContain("乌龙");
  });
  it("labels four-team internal matches in the player timeline", () => {
    const rows = buildPlayerActivities([{
      id: "m4",
      date: "2026-12-05T00:00:00Z",
      type: "INTERNAL",
      internalFormat: "FOUR_TEAM",
      internalGames: [],
      goalEvents: [],
      playerPoints: [{ id: "p4", playerId: "player-4", basePoints: 4, bonusPoints: 0 }]
    }], []);

    expect(rows[0].description).toContain("队内赛（四队）球队排名积分");
    expect(rows[0].changeLabel).toBe("积分 +4");
  });

  it("builds goal, assist, point and manual adjustment reasons", () => {
    const rows = buildPlayerActivities(
      [
        {
          id: "match-1",
          date: "2026-01-10T00:00:00.000Z",
          type: "INTERNAL",
          internalGames: [{ id: "game-1", sectionNo: 1 }],
          goalEvents: [
            {
              id: "goal-1",
              internalGameId: "game-1",
              scorerId: "player-1",
              assistPlayerId: "player-2",
              count: 1
            }
          ],
          playerPoints: [
            {
              id: "point-1",
              playerId: "player-1",
              basePoints: 3,
              bonusPoints: 1,
              reason: "当场最佳"
            }
          ]
        }
      ],
      [
        {
          id: "adjustment-1",
          playerId: "player-1",
          metric: "INTERNAL_GOALS",
          operation: "ADJUST",
          value: -1,
          reason: "更正重复进球",
          createdAt: "2026-01-11T08:00:00.000Z"
        }
      ]
    );

    expect(rows).toContainEqual(
      expect.objectContaining({
        playerId: "player-1",
        description: "1.10队内赛第一节进1球",
        changeLabel: "进球数 +1"
      })
    );
    expect(rows).toContainEqual(
      expect.objectContaining({
        playerId: "player-2",
        description: "1.10队内赛第一节完成1次助攻",
        changeLabel: "助攻数 +1"
      })
    );
    expect(rows).toContainEqual(
      expect.objectContaining({
        description: "1.10队内赛球队排名积分",
        changeLabel: "积分 +3"
      })
    );
    expect(rows).toContainEqual(
      expect.objectContaining({
        description: "1.10队内赛当场最佳",
        changeLabel: "积分 +1"
      })
    );
    expect(groupPlayerActivities(rows.filter(row => row.playerId === "player-1"))).toMatchObject([
      { label: "人工调整", summary: "进球数 -1" },
      { summary: "1 球 · 4 分" }
    ]);
    expect(rows[0]).toEqual(
      expect.objectContaining({
        description: "1.11人工调整队内进球：更正重复进球",
        changeLabel: "进球数 -1"
      })
    );
  });
});
