import { prisma } from "@/lib/prisma";
import type { Player, PlayerStatAdjustment, Prisma } from "@prisma/client";
import { buildSeasonHonors } from "@/lib/stats/season-honors";
import { buildPlayerActivities } from "@/lib/stats/player-activity";
import {
  calculateSeasonPlayerStats,
  seasonTotals,
  rankGoalkeepers,
  rankPlayers
} from "@/lib/stats/calculate";
import { isBestDefenderAwardName } from "@/lib/stats/awards";
import {
  filterAverageRankingCandidates,
  type RankingScope
} from "@/lib/stats/ranking-eligibility";
import type { PlayerPointInput, PlayerSeasonStats } from "@/lib/stats/types";

type StatAdjustment = Pick<PlayerStatAdjustment, "playerId" | "metric" | "operation" | "value">;
type StatPlayer = Pick<Player, "id" | "name" | "position" | "jerseyNumber" | "avatarUrl">;

const metricFieldMap = {
  INTERNAL_GOALS: "internalGoals",
  INTERNAL_ASSISTS: "internalAssists",
  INTERNAL_APPEARANCES: "internalAppearances",
  INTERNAL_SEASON_POINTS: "internalSeasonPoints",
  EXTERNAL_GOALS: "externalGoals",
  EXTERNAL_ASSISTS: "externalAssists",
  EXTERNAL_APPEARANCES: "externalAppearances"
} as const satisfies Record<StatAdjustment["metric"], keyof PlayerSeasonStats>;

function applyStatAdjustments(playerStats: PlayerSeasonStats[], adjustments: StatAdjustment[]) {
  if (!adjustments.length) return playerStats;
  const rows = new Map(playerStats.map((row) => [row.playerId, row]));
  const corrected = new Map<string, PlayerSeasonStats>();
  for (const { playerId, metric, operation, value } of adjustments) {
    const original = rows.get(playerId);
    if (!original) continue;
    const row = corrected.get(playerId) ?? { ...original };
    const field = metricFieldMap[metric];
    row[field] = operation === "SET" ? value : row[field] + value;
    corrected.set(playerId, row);
  }
  return playerStats.map((row) => {
    const updated = corrected.get(row.playerId);
    return updated ? { ...updated, ...seasonTotals(updated) } : row;
  });
}

function rankAveragePlayers(
  stats: PlayerSeasonStats[],
  key: "goalsPerAppearance" | "pointsPerInternalAppearance",
  scope: RankingScope
) {
  const eligible = filterAverageRankingCandidates(stats, scope).filter(
    (row) => Number(row[key]) > 0
  );
  return rankPlayers(eligible, key);
}

async function loadSeasonData(db: Prisma.TransactionClient, seasonId: string, scope: "all" | "honors") {
  const [season, players, matchDays, statAdjustments] = await Promise.all([
    db.season.findUnique({ where: { id: seasonId } }),
    db.player.findMany({
      select: { id: true, name: true, position: true, jerseyNumber: true, avatarUrl: true },
      orderBy: { name: "asc" }
    }),
    db.matchDay.findMany({
      where: { seasonId, parseStatus: "CONFIRMED" },
      include: {
        assignments: true,
        internalGames: true,
        goalEvents: true,
        playerPoints: true,
        teamResults: true,
        awards: true
      },
      orderBy: { date: "asc" }
    }),
    db.playerStatAdjustment.findMany({
      where: { seasonId },
      select: { playerId: true, metric: true, operation: true, value: true },
      orderBy: { createdAt: "asc" }
    })
  ]);

  if (!season) return null;

  return { season, matchDays, playerStats: assemblePlayerStats(players, matchDays, statAdjustments, scope) };
}

// The overview already has the season and public roster. Omit draft text and parsing
// metadata, and use the same adjustments for the totals and profile activity.
const overviewMatchSelect = {
  id: true, seasonId: true, type: true, date: true, internalFormat: true, confirmedAt: true,
  assignments: { select: { matchDayId: true, playerId: true, teamColor: true, pointsEligible: true } },
  internalGames: { select: { id: true, sectionNo: true } },
  goalEvents: { select: {
    id: true, matchDayId: true, internalGameId: true, matchType: true, teamColor: true,
    kind: true, scorerId: true, assistPlayerId: true, count: true
  } },
  playerPoints: { select: {
    id: true, matchDayId: true, playerId: true, basePoints: true, bonusPoints: true, totalPoints: true, reason: true
  } },
  teamResults: { select: {
    teamColor: true, matchPoints: true, goalsFor: true, goalsAgainst: true, goalDifference: true,
    rank: true, needsManualReview: true
  } },
  awards: { select: { matchDayId: true, name: true, playerId: true, points: true } }
} satisfies Prisma.MatchDaySelect;

export async function loadPublicSeasonStats(seasonId: string, players: StatPlayer[]) {
  const [matchDays, adjustments] = await Promise.all([
    prisma.matchDay.findMany({
      where: { seasonId, parseStatus: "CONFIRMED" },
      select: overviewMatchSelect,
      orderBy: { date: "asc" }
    }),
    prisma.playerStatAdjustment.findMany({
      where: { seasonId },
      select: { id: true, playerId: true, metric: true, operation: true, value: true, createdAt: true },
      orderBy: { createdAt: "asc" }
    })
  ]);
  return {
    matchDays,
    playerStats: assemblePlayerStats(players, matchDays, adjustments, "all"),
    activities: buildPlayerActivities(matchDays, adjustments)
  };
}

function assemblePlayerStats(
  players: StatPlayer[],
  matchDays: Prisma.MatchDayGetPayload<{ select: typeof overviewMatchSelect }>[],
  statAdjustments: StatAdjustment[],
  scope: "all" | "honors"
) {
  // Keep both sets of assignments for public tie ordering. Only internal games
  // can contribute goals, assists, points or awards to the hall of fame.
  const scoringDays = scope === "honors" ? matchDays.filter((day) => day.type === "INTERNAL") : matchDays;
  const awards = scoringDays.flatMap((day) => day.awards);
  const bestDefenderPointsByPlayerMatchday = new Map<string, number>();
  for (const award of awards) {
    if (!award.playerId || !isBestDefenderAwardName(award.name) || award.points === 0) continue;
    const key = `${award.matchDayId}:${award.playerId}`;
    bestDefenderPointsByPlayerMatchday.set(
      key,
      (bestDefenderPointsByPlayerMatchday.get(key) ?? 0) + award.points
    );
  }
  const playerPoints: PlayerPointInput[] = scoringDays.flatMap((day) => day.playerPoints);
  if (bestDefenderPointsByPlayerMatchday.size) {
    for (const [index, point] of playerPoints.entries()) {
      const excludedPoints = Math.min(
        bestDefenderPointsByPlayerMatchday.get(`${point.matchDayId}:${point.playerId}`) ?? 0,
        Math.max(point.bonusPoints, 0)
      );
      if (excludedPoints) {
        playerPoints[index] = {
          ...point,
          bonusPoints: point.bonusPoints - excludedPoints,
          totalPoints: point.totalPoints - excludedPoints
        };
      }
    }
  }

  const stats = calculateSeasonPlayerStats({
    players,
    matchDays,
    assignments: matchDays.flatMap((day) => day.assignments),
    goalEvents: scoringDays.flatMap((day) => day.goalEvents),
    playerPoints,
    awards
  });
  // Aggregation and adjustments preserve the input roster order.
  return applyStatAdjustments(stats, statAdjustments).map((row, index) => ({
    ...row,
    avatarUrl: players[index].avatarUrl ?? null,
    jerseyNumber: players[index].jerseyNumber ?? null
  }));
}

export async function loadSeasonHonors(requestedId?: string) {
  // Read status, winners and tie order from a single version of the season.
  return prisma.$transaction(async (db) => {
    const seasons = await db.season.findMany({
      where: { status: "ENDED" },
      select: { id: true, name: true, startDate: true, endDate: true },
      orderBy: [{ endDate: "desc" }, { startDate: "desc" }, { id: "asc" }]
    });
    const selected = seasons.find((season) => season.id === requestedId) ?? seasons[0];
    if (!selected) return { seasons, selectedSeasonId: null, honors: [] };
    const data = await loadSeasonData(db, selected.id, "honors");
    if (!data) throw new Error("赛季数据不可用");
    return { seasons, selectedSeasonId: selected.id, honors: buildSeasonHonors(data.playerStats) };
  }, { isolationLevel: "RepeatableRead" });
}

export async function loadSeasonStats(seasonId: string) {
  const data = await loadSeasonData(prisma, seasonId, "all");
  if (!data) return null;
  const { playerStats } = data;
  return {
    ...data,
    rankings: {
      goals: rankPlayers(playerStats, "totalGoals"),
      assists: rankPlayers(playerStats, "totalAssists"),
      appearances: rankPlayers(playerStats, "totalAppearances"),
      internalPoints: rankPlayers(playerStats, "internalSeasonPoints"),
      goalkeepers: rankGoalkeepers(playerStats),
      bestDefenders: rankPlayers(playerStats, "bestDefenderAwards"),
      goalsPerAppearance: rankAveragePlayers(playerStats, "goalsPerAppearance", "all"),
      pointsPerInternalAppearance: rankAveragePlayers(playerStats, "pointsPerInternalAppearance", "internal")
    }
  };
}
