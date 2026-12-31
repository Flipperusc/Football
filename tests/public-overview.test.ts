import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  player: { findMany: vi.fn() },
  season: { findMany: vi.fn(), findUnique: vi.fn() },
  playerStatAdjustment: { findMany: vi.fn() },
  matchDay: { findMany: vi.fn() },
  teamPhoto: { findMany: vi.fn() },
  teamSetting: { findUnique: vi.fn() }
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { GET } from "@/app/api/public/overview/route";
import { loadSeasonStats } from "@/lib/server/stats";

const season = { id: "winter", status: "ACTIVE" };
const player = { id: "p", name: "明远", position: "门将", jerseyNumber: 17, avatarUrl: null };
const request = () => new Request("http://localhost/api/public/overview");

describe("public overview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.season.findMany.mockResolvedValue([season]);
    db.season.findUnique.mockResolvedValue(season);
    db.player.findMany.mockResolvedValue([player]);
    db.teamSetting.findUnique.mockResolvedValue(null);
    db.teamPhoto.findMany.mockResolvedValue([]);
    db.matchDay.findMany.mockResolvedValue([{
      id: "m", seasonId: season.id, date: new Date("2026-12-15"), type: "INTERNAL", internalFormat: "THREE_TEAM",
      assignments: [{ matchDayId: "m", playerId: "p", teamColor: "BLUE" }],
      internalGames: [{ id: "g", sectionNo: 2 }], teamResults: [],
      goalEvents: [{ id: "e", matchDayId: "m", matchType: "INTERNAL", internalGameId: "g", scorerId: "p", count: 1 }],
      playerPoints: [{ id: "s", matchDayId: "m", playerId: "p", basePoints: 3, bonusPoints: 0, totalPoints: 3 }],
      awards: [{ matchDayId: "m", name: "最佳后卫", playerId: "p", points: 0 }]
    }]);
    db.playerStatAdjustment.findMany.mockResolvedValue([
      { id: "a1", playerId: "p", metric: "INTERNAL_GOALS", operation: "SET", value: 4, createdAt: new Date("2026-12-16") },
      { id: "a2", playerId: "p", metric: "INTERNAL_GOALS", operation: "ADJUST", value: -1, createdAt: new Date("2026-12-17") }
    ]);
  });

  it("reuses the roster and ordered adjustments while matching the full season calculation", async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(db.player.findMany).toHaveBeenCalledOnce();
    expect(db.season.findUnique).not.toHaveBeenCalled();
    expect(db.playerStatAdjustment.findMany).toHaveBeenCalledOnce();
    expect(db.playerStatAdjustment.findMany.mock.calls[0][0].select).not.toHaveProperty("reason");
    const query = db.matchDay.findMany.mock.calls[0][0];
    expect(query.where).toEqual({ seasonId: season.id, parseStatus: "CONFIRMED" });
    expect(JSON.stringify(query.select)).not.toMatch(/rawText|draftAssignments|draftTrialPlayers|exceptionConfirmedBy/);
    expect(data.stats).toEqual((await loadSeasonStats(season.id))?.playerStats);
    expect(data.stats[0]).toMatchObject({ totalGoals: 3, internalSeasonPoints: 3, totalAppearances: 1, jerseyNumber: 17 });
    expect(data.activities.slice(0, 2).map((event: { id: string }) => event.id)).toEqual(["manual-a2", "manual-a1"]);
    expect(data.matches[0]).toMatchObject({ hasReport: true, playerCount: 1 });
  });

  it("keeps the public roster available without a season and skips event queries", async () => {
    db.season.findMany.mockResolvedValueOnce([]);
    expect(await (await GET(request())).json()).toMatchObject({ players: [player], stats: [], matches: [], activities: [] });
    expect(db.matchDay.findMany).not.toHaveBeenCalled();
    expect(db.playerStatAdjustment.findMany).not.toHaveBeenCalled();
  });

  it("resolves a cover without reordering the gallery or revealing a hidden photo", async () => {
    const photos = [{ id: "first", imageUrl: "/a.jpg" }, { id: "second", imageUrl: "/b.jpg" }];
    db.teamPhoto.findMany.mockResolvedValue(photos);
    db.teamSetting.findUnique.mockResolvedValue({ logoUrl: "/logo.jpg", coverPhotoId: "second" });
    const overview = async () => (await GET(request())).json();
    expect(await overview()).toMatchObject({ photos, settings: { logoUrl: "/logo.jpg", coverUrl: "/b.jpg" } });
    expect(db.teamPhoto.findMany.mock.calls[0][0].where).toEqual({ isActive: true });
    db.teamSetting.findUnique.mockResolvedValue({ coverPhotoId: "hidden" });
    expect((await overview()).settings).toEqual({ logoUrl: null, coverUrl: null });
    db.teamPhoto.findMany.mockResolvedValue([]);
    db.teamSetting.findUnique.mockResolvedValue({ coverUrl: "/separate.jpg" });
    expect(await overview()).toMatchObject({ photos: [], settings: { coverUrl: "/separate.jpg" } });
  });

  it("rejects oversized IDs and gives visitors a retry message without server details", async () => {
    expect((await GET(new Request(request().url + "?seasonId=" + "s".repeat(129)))).status).toBe(400);
    expect(db.season.findMany).not.toHaveBeenCalled();
    db.matchDay.findMany.mockRejectedValueOnce(new Error("internal test detail"));
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("internal test detail");
  });
});
