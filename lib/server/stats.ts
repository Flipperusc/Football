import { prisma } from "@/lib/prisma";
import type { Player, PlayerStatAdjustment, Prisma } from "@prisma/client";
import { buildSeasonHonors } from "@/lib/stats/season-honors";
import { buildPlayerActivities } from "@/lib/stats/player-activity";
import {
  calculateSeasonPlayerStats,
  rankGoalkeepers,
  rankPlayers
} from "@/lib/stats/calculate";
import { isBestDefenderAwardName } from "@/lib/stats/awards";
import {
  filterAverageRankingCandidates,
  type RankingScope
} from "@/lib/stats/ranking-eligibility";
import type {
  AwardInput,
  GoalEventInput,
  MatchDayInput,
  PlayerInput,
  PlayerPointInput,
  PlayerSeasonStats,
  TeamAssignmentInput
} from "@/lib/stats/types";

type AdjustmentMetric =
  | "INTERNAL_GOALS"
  | "INTERNAL_ASSISTS"
  | "INTERNAL_APPEARANCES"
  | "INTERNAL_SEASON_POINTS"
  | "EXTERNAL_GOALS"
  | "EXTERNAL_ASSISTS"
  | "EXTERNAL_APPEARANCES";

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
} satisfies Record<AdjustmentMetric, keyof PlayerSeasonStats>;

function safeRate(numerator: number, denominator: number) {
  if (denominator === 0) return 0;
  return Number((numerator / denominator).toFixed(2));
}

function applyStatAdjustments(
  playerStats: PlayerSeasonStats[],
  adjustments: StatAdjustment[]
) {
  const rowsByPlayer = new Map(playerStats.map((row) => [row.playerId, { ...row }]));

  for (const adjustment of adjustments) {
    const row = rowsByPlayer.get(adjustment.playerId);
    if (!row) continue;
    const field = metricFieldMap[adjustment.metric];
    const current = Number(row[field] ?? 0);
    (row[field] as number) =
      adjustment.operation === "SET" ? adjustment.value : current + adjustment.value;
  }

  return Array.from(rowsByPlayer.values()).map((row) => {
    const totalGoals = row.internalGoals + row.externalGoals;
    const totalAssists = row.internalAssists + row.externalAssists;
    const totalAppearances = row.internalAppearances + row.externalAppearances;

    return {
      ...row,
      totalGoals,
      totalAssists,
      totalAppearances,
      goalsPerAppearance: safeRate(totalGoals, totalAppearances),
      assistsPerAppearance: safeRate(totalAssists, totalAppearances),
      pointsPerInternalAppearance: safeRate(row.internalSeasonPoints, row.internalAppearances)
    };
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
  const typedPlayers: PlayerInput[] = players.map((player) => ({
    id: player.id,
    name: player.name,
    position: player.position
  }));
  const profileByPlayerId = new Map(players.map((player) => [player.id, player]));
  const typedMatchDays: MatchDayInput[] = matchDays.map((matchDay) => ({
    id: matchDay.id,
    seasonId: matchDay.seasonId,
    type: matchDay.type
  }));
  const assignments: TeamAssignmentInput[] = matchDays.flatMap((matchDay) =>
    matchDay.assignments.map((assignment) => ({
      matchDayId: assignment.matchDayId,
      teamColor: assignment.teamColor,
      playerId: assignment.playerId,
      pointsEligible: assignment.pointsEligible
    }))
  );
  // Keep both sets of assignments for public tie ordering. Only internal games
  // can contribute goals, assists, points or awards to the hall of fame.
  const scoringDays = scope === "honors" ? matchDays.filter((day) => day.type === "INTERNAL") : matchDays;
  const goalEvents: GoalEventInput[] = scoringDays.flatMap((matchDay) =>
    matchDay.goalEvents.map((event) => ({
      matchDayId: event.matchDayId,
      matchType: event.matchType,
      teamColor: event.teamColor,
      kind: event.kind,
      scorerId: event.scorerId,
      assistPlayerId: event.assistPlayerId,
      count: event.count
    }))
  );
  const awards: AwardInput[] = scoringDays.flatMap((matchDay) =>
    matchDay.awards.map((award) => ({
      matchDayId: award.matchDayId,
      name: award.name,
      playerId: award.playerId,
      points: award.points
    }))
  );
  const bestDefenderPointsByPlayerMatchday = new Map<string, number>();
  for (const award of awards) {
    if (!award.playerId || !isBestDefenderAwardName(award.name) || award.points === 0) continue;
    const key = `${award.matchDayId}:${award.playerId}`;
    bestDefenderPointsByPlayerMatchday.set(
      key,
      (bestDefenderPointsByPlayerMatchday.get(key) ?? 0) + award.points
    );
  }
  const playerPoints: PlayerPointInput[] = scoringDays.flatMap((matchDay) =>
    matchDay.playerPoints.map((point) => {
      const excludedPoints = Math.min(
        bestDefenderPointsByPlayerMatchday.get(`${point.matchDayId}:${point.playerId}`) ?? 0,
        Math.max(point.bonusPoints, 0)
      );

      return {
        matchDayId: point.matchDayId,
        playerId: point.playerId,
        basePoints: point.basePoints,
        bonusPoints: point.bonusPoints - excludedPoints,
        totalPoints: point.totalPoints - excludedPoints
      };
    })
  );

  return applyStatAdjustments(
    calculateSeasonPlayerStats({
      players: typedPlayers,
      matchDays: typedMatchDays,
      assignments,
      goalEvents,
      playerPoints,
      awards
    }),
    statAdjustments
  ).map((row) => ({
    ...row,
    avatarUrl: profileByPlayerId.get(row.playerId)?.avatarUrl ?? null,
    jerseyNumber: profileByPlayerId.get(row.playerId)?.jerseyNumber ?? null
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
