import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { apiErrorResponse } from "@/lib/server/api-error";
import { loadSeasonStats } from "@/lib/server/stats";
import { buildPlayerActivities } from "@/lib/stats/player-activity";
import { hasConfirmedTeamRanks } from "@/lib/stats/match-poster";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const requestedSeasonId = new URL(request.url).searchParams.get("seasonId") ?? undefined;
    const [seasons, players, photos, settings] = await Promise.all([
      prisma.season.findMany({ orderBy: { startDate: "desc" } }),
      prisma.player.findMany({
        select: {
          id: true,
          name: true,
          jerseyNumber: true,
          jerseyName: true,
          position: true,
          avatarUrl: true,
          status: true
        },
        orderBy: { name: "asc" }
      }),
      prisma.teamPhoto.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }]
      }),
      prisma.teamSetting.findUnique({ where: { id: "default" } })
    ]);

    const selectedSeason =
      seasons.find((season) => season.id === requestedSeasonId) ??
      seasons.find((season) => season.status === "ACTIVE") ??
      seasons[0];
    const [seasonData, adjustments] = selectedSeason
      ? await Promise.all([
          loadSeasonStats(selectedSeason.id),
          prisma.playerStatAdjustment.findMany({
            where: { seasonId: selectedSeason.id },
            select: {
              id: true,
              playerId: true,
              seasonId: true,
              metric: true,
              operation: true,
              value: true,
              createdAt: true
            },
            orderBy: { createdAt: "desc" }
          })
        ])
      : [null, []];

    const matches = (seasonData?.matchDays ?? [])
      .slice()
      .sort((a, b) => b.date.getTime() - a.date.getTime() ||
        (b.confirmedAt?.getTime() ?? 0) - (a.confirmedAt?.getTime() ?? 0) || a.id.localeCompare(b.id))
      .map((matchDay) => {
        const ranked = matchDay.type === "INTERNAL" && hasConfirmedTeamRanks(matchDay);
        return {
          id: matchDay.id,
          date: matchDay.date,
          type: matchDay.type,
          internalFormat: matchDay.internalFormat,
          confirmedAt: matchDay.confirmedAt,
          hasReport: matchDay.type === "INTERNAL" && matchDay.internalGames.length > 0,
          goalCount: matchDay.goalEvents.reduce((sum, event) => sum + event.count, 0),
          playerCount: matchDay.assignments.length,
          teamResults: matchDay.teamResults
            .filter((result) => result.teamColor !== "EXTERNAL")
            .map((result) => ({
              teamColor: result.teamColor,
              matchPoints: result.matchPoints,
              goalsFor: result.goalsFor,
              goalsAgainst: result.goalsAgainst,
              goalDifference: result.goalDifference,
              rank: ranked ? result.rank : null
            }))
        };
      });

    const activities = buildPlayerActivities(seasonData?.matchDays ?? [], adjustments);

    return NextResponse.json({
      seasons,
      selectedSeasonId: selectedSeason?.id,
      players,
      photos,
      settings: settings ?? { logoUrl: null },
      stats: seasonData?.playerStats ?? [],
      activities,
      matches
    });
  } catch (error) {
    return apiErrorResponse(error, "获取公开球队数据失败");
  }
}
