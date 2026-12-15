import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { apiErrorResponse } from "@/lib/server/api-error";
import { buildMatchPosterSummary } from "@/lib/stats/match-poster";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params: routeParams }: { params: Promise<{ id: string }> }) {
  const params = await routeParams;
  try {
    const matchDay = await prisma.matchDay.findFirst({
      where: { id: params.id, parseStatus: "CONFIRMED" },
      select: {
        id: true,
        date: true,
        type: true,
        internalFormat: true,
        parseStatus: true,
        season: { select: { name: true } },
        awards: { select: { name: true, player: { select: { id: true, name: true } } } },
        internalGames: {
          select: {
            id: true,
            sectionNo: true,
            teamA: true,
            teamB: true,
            scoreA: true,
            scoreB: true
          },
          orderBy: { sectionNo: "asc" }
        },
        goalEvents: {
          select: {
            id: true,
            internalGameId: true,
            teamColor: true,
            kind: true,
            scorerRosterTeam: true,
            assistRosterTeam: true,
            scorerIsGuest: true,
            assistIsGuest: true,
            scorerId: true,
            assistPlayerId: true,
            count: true,
            scorer: { select: { id: true, name: true } },
            scorerTrialPlayer: { select: { id: true, name: true } },
            assistTrialPlayer: { select: { id: true, name: true } },
            assistPlayer: { select: { id: true, name: true } }
          }
        },
        teamResults: {
          select: {
            teamColor: true,
            matchPoints: true,
            goalsFor: true,
            goalsAgainst: true,
            goalDifference: true,
            rank: true,
            needsManualReview: true
          }
        }
      }
    });

    if (!matchDay) {
      return NextResponse.json({ message: "比赛不存在或尚未确认" }, { status: 404 });
    }
    const { awards, ...report } = matchDay;
    if (matchDay.type !== "INTERNAL" || !matchDay.internalGames.length) return NextResponse.json(report);
    const settings = await prisma.teamSetting.findUnique({
      where: { id: "default" }, select: { logoUrl: true }
    }).catch(() => null);
    return NextResponse.json({
      ...report,
      poster: { ...buildMatchPosterSummary({ ...report, awards }), logoUrl: settings?.logoUrl ?? null }
    });
  } catch (error) {
    return apiErrorResponse(error, "获取公开赛后战报失败");
  }
}
