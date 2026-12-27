import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  player: { findMany: vi.fn(), findUnique: vi.fn() },
  season: { findUnique: vi.fn() },
  playerStatAdjustment: { findMany: vi.fn() },
  matchDay: { findMany: vi.fn() }
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { GET as getPlayers } from "@/app/api/stats/season/[seasonId]/players/route";
import { GET as getSeason } from "@/app/api/stats/season/[seasonId]/route";
import { GET as getRankings } from "@/app/api/stats/season/[seasonId]/rankings/route";
import { GET as getDetail } from "@/app/api/stats/season/[seasonId]/player/[playerId]/route";
import { loadSeasonStats } from "@/lib/server/stats";
import type { PlayerStats } from "@/lib/client-types";

const player = { id: "p", name: "周明", position: "门将", jerseyNumber: 17, avatarUrl: null };
const params = Promise.resolve({ seasonId: "s", playerId: player.id });
const request = (query = "") => new Request("http://localhost/api/stats/season/s/players" + query);
const day = {
  id: "d", seasonId: "s", type: "INTERNAL", parseStatus: "CONFIRMED",
  assignments: [{ matchDayId: "d", playerId: player.id, teamColor: "BLUE" }],
  goalEvents: [{ matchDayId: "d", matchType: "INTERNAL", scorerId: player.id, count: 1 }],
  playerPoints: [{ matchDayId: "d", playerId: player.id, basePoints: 3, bonusPoints: 2, totalPoints: 5 }],
  awards: [{ matchDayId: "d", name: "最佳后卫", playerId: player.id, points: 1 }]
};
const bonusOnly = {
  ...day, id: "award", assignments: [], goalEvents: [], awards: [],
  playerPoints: [{ matchDayId: "award", playerId: player.id, basePoints: 0, bonusPoints: 2, totalPoints: 2 }]
};
const draft = { ...day, id: "pending", parseStatus: "PARSED" };

describe("admin stats queries", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.season.findUnique.mockResolvedValue({ id: "s" });
    db.player.findMany.mockResolvedValue([player]);
    db.player.findUnique.mockResolvedValue(player);
    db.matchDay.findMany.mockResolvedValue([day, bonusOnly]);
    db.playerStatAdjustment.findMany.mockResolvedValue([
      { playerId: player.id, metric: "EXTERNAL_APPEARANCES", operation: "SET", value: 3 },
      { playerId: player.id, metric: "EXTERNAL_APPEARANCES", operation: "ADJUST", value: -1 }
    ]);
  });

  it("keeps player and ranking outputs equal to the full export without drafts or game details", async () => {
    const players = await (await getPlayers(request(), { params })).json();
    const rankings = await (await getRankings(request(), { params })).json();
    for (const [query] of db.matchDay.findMany.mock.calls) {
      expect(query.where).toEqual({ seasonId: "s", parseStatus: "CONFIRMED" });
      expect(query).not.toHaveProperty("include");
      expect(JSON.stringify(query.select)).not.toMatch(/rawText|draft|teamResults|internalGames|reason|exceptionConfirmed/);
    }
    const full = await loadSeasonStats("s");
    expect(players).toEqual(full?.playerStats);
    expect(rankings).toEqual(full?.rankings);
    expect(rankings.goalsPerAppearance[0]).toMatchObject({
      playerId: "p", totalAppearances: 3, internalSeasonPoints: 6, goalsPerAppearance: 0.33
    });
    expect(rankings.pointsPerInternalAppearance).toEqual([]);
  });

  it("returns at most eight leaders and no unused details", async () => {
    db.player.findMany.mockResolvedValue([player, ...Array.from({ length: 20 }, (_, i) =>
      ({ ...player, id: String(i), name: "球员" + i }))]);
    const leaders = await (await getPlayers(request("?view=leaders"), { params })).json();
    expect(leaders).toHaveLength(8);
    expect(leaders[0]).toEqual({
      playerId: "p", name: "周明", totalGoals: 1, totalAssists: 0, totalAppearances: 3, internalSeasonPoints: 6
    });
  });

  it("computes the detail from one player's records and only counts confirmed events", async () => {
    db.matchDay.findMany.mockResolvedValue([day, draft, bonusOnly]);
    const detail = await (await getDetail(request("?view=summary"), { params })).json();
    expect(db.player.findMany).not.toHaveBeenCalled();
    expect(db.matchDay.findMany).toHaveBeenCalledOnce();
    expect(db.playerStatAdjustment.findMany.mock.calls[0][0].where).toEqual({ seasonId: "s", playerId: "p" });
    const query = db.matchDay.findMany.mock.calls[0][0];
    expect(query.where.OR).toContainEqual({ playerPoints: { some: { playerId: "p" } } });
    expect(query.where.OR).toContainEqual({ awards: { some: { playerId: "p" } } });
    expect(query.select.goalEvents.where.OR).toEqual([{ scorerId: "p" }, { assistPlayerId: "p" }]);
    expect(JSON.stringify(query.select)).not.toMatch(/rawText|draftAssignments|teamResults|exceptionConfirmed/);
    expect(detail.matchRecords).toHaveLength(3);
    const legacy = await (await getDetail(request(), { params })).json();
    expect(legacy.matchRecords).toEqual([day, draft]);
    db.matchDay.findMany.mockResolvedValue([day, bonusOnly]);
    const players: PlayerStats[] = await (await getPlayers(request(), { params })).json();
    expect(detail.stats).toEqual(players[0]);
    expect(legacy.stats).toEqual(players[0]);
  });

  it("rejects unknown views and missing players or seasons", async () => {
    expect((await getPlayers(request("?view=private"), { params })).status).toBe(400);
    expect((await getDetail(request("?view=private"), { params })).status).toBe(400);
    db.player.findUnique.mockResolvedValueOnce(null);
    const missing = await getDetail(request(), { params });
    expect(missing.status).toBe(404);
    expect((await missing.json()).message).toContain("球员不存在");
    expect(db.matchDay.findMany).not.toHaveBeenCalled();
    db.season.findUnique.mockResolvedValue(null);
    for (const get of [getSeason, getPlayers, getRankings, getDetail]) {
      const result = await get(request(), { params });
      expect(result.status).toBe(404);
      expect((await result.json()).message).toContain("赛季不存在");
    }
  });

  it("reports database errors separately from an empty ranking or a missing season", async () => {
    db.season.findUnique.mockRejectedValue(new Error("internal driver details"));
    for (const get of [getSeason, getPlayers, getRankings, getDetail]) {
      const result = await get(request(), { params });
      expect(result.status).toBe(500);
      expect(await result.json()).toEqual({ message: "加载赛季统计失败，请稍后重试" });
    }
  });
});
