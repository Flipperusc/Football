import { prisma } from "@/lib/prisma";
import type { Player, PlayerStatAdjustment, Prisma } from "@prisma/client";
import { buildSeasonHonors } from "@/lib/stats/season-honors";
import { buildPlayerActivities } from "@/lib/stats/player-activity";
import { calculateSeasonPlayerStats, seasonTotals } from "@/lib/stats/calculate";
import { buildSeasonRankings } from "@/lib/stats/season-rankings";
import { adjustedValue, adjustmentFields } from "@/lib/stat-adjustments";
import { isBestDefenderAwardName } from "@/lib/stats/awards";
import type { PlayerPointInput, PlayerSeasonStats } from "@/lib/stats/types";

type StatAdjustment = Pick<PlayerStatAdjustment, "playerId" | "metric" | "operation" | "value">;
type StatPlayer = Pick<Player, "id" | "name" | "position" | "jerseyNumber" | "avatarUrl">;

const adjustmentOrder = [
  { createdAt: "asc" }, { id: "asc" }
] satisfies Prisma.PlayerStatAdjustmentOrderByWithRelationInput[];

function applyStatAdjustments(playerStats: PlayerSeasonStats[], adjustments: StatAdjustment[]) {
  if (!adjustments.length) return playerStats;
  const rows = new Map(playerStats.map((row) => [row.playerId, row]));
  const corrected = new Map<string, PlayerSeasonStats>();
  for (const { playerId, metric, operation, value } of adjustments) {
    const original = rows.get(playerId);
    if (!original) continue;
    const row = corrected.get(playerId) ?? { ...original };
    const field = adjustmentFields[metric];
    row[field] = adjustedValue(row[field], operation, value);
    corrected.set(playerId, row);
  }
  return playerStats.map((row) => {
    const updated = corrected.get(row.playerId);
    return updated ? { ...updated, ...seasonTotals(updated) } : row;
  });
}

const statMatchSelect = {
  id: true, seasonId: true, type: true,
  assignments: { select: { matchDayId: true, playerId: true, teamColor: true } },
  goalEvents: { select: {
    matchDayId: true, matchType: true, kind: true, scorerId: true, assistPlayerId: true, count: true
  } },
  playerPoints: { select: {
    matchDayId: true, playerId: true, basePoints: true, bonusPoints: true, totalPoints: true
  } },
  awards: { select: { matchDayId: true, name: true, playerId: true, points: true } }
} satisfies Prisma.MatchDaySelect;

type StatMatch = Prisma.MatchDayGetPayload<{ select: typeof statMatchSelect }>;

function loadRoster(db: Prisma.TransactionClient) {
  return db.player.findMany({
    select: { id: true, name: true, position: true, jerseyNumber: true, avatarUrl: true },
    orderBy: { name: "asc" }
  });
}

function loadAdjustments(db: Prisma.TransactionClient, seasonId: string, playerId?: string) {
  return db.playerStatAdjustment.findMany({
    where: { seasonId, playerId },
    select: { playerId: true, metric: true, operation: true, value: true },
    orderBy: adjustmentOrder
  });
}

async function loadCounters(db: Prisma.TransactionClient, seasonId: string, scope: "all" | "honors") {
  const [players, matchDays, adjustments] = await Promise.all([
    loadRoster(db),
    db.matchDay.findMany({
      where: { seasonId, parseStatus: "CONFIRMED" },
      select: statMatchSelect
    }),
    loadAdjustments(db, seasonId)
  ]);
  return assemblePlayerStats(players, matchDays, adjustments, scope);
}

export async function loadSeasonPlayerStats(seasonId: string) {
  const [season, stats] = await Promise.all([
    prisma.season.findUnique({ where: { id: seasonId }, select: { id: true } }),
    loadCounters(prisma, seasonId, "all")
  ]);
  return season ? stats : null;
}

// Public activity needs game and correction details in addition to the counters.
const overviewMatchSelect = {
  ...statMatchSelect,
  date: true, internalFormat: true, confirmedAt: true,
  assignments: { select: { ...statMatchSelect.assignments.select, pointsEligible: true } },
  internalGames: { select: { id: true, sectionNo: true } },
  goalEvents: { select: {
    ...statMatchSelect.goalEvents.select, id: true, internalGameId: true, teamColor: true
  } },
  playerPoints: { select: { ...statMatchSelect.playerPoints.select, id: true, reason: true } },
  teamResults: { select: {
    teamColor: true, matchPoints: true, goalsFor: true, goalsAgainst: true, goalDifference: true,
    rank: true, needsManualReview: true
  } }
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
      orderBy: adjustmentOrder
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
  matchDays: StatMatch[],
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
    const stats = await loadCounters(db, selected.id, "honors");
    return { seasons, selectedSeasonId: selected.id, honors: buildSeasonHonors(stats) };
  }, { isolationLevel: "RepeatableRead" });
}

// Preserve the existing full-season export. List views use loadSeasonPlayerStats.
export async function loadSeasonStats(seasonId: string) {
  const [season, players, matchDays, adjustments] = await Promise.all([
    prisma.season.findUnique({ where: { id: seasonId } }),
    loadRoster(prisma),
    prisma.matchDay.findMany({
      where: { seasonId, parseStatus: "CONFIRMED" },
      include: {
        assignments: true, internalGames: true, goalEvents: true,
        playerPoints: true, teamResults: true, awards: true
      },
      orderBy: { date: "asc" }
    }),
    loadAdjustments(prisma, seasonId)
  ]);
  if (!season) return null;
  const playerStats = assemblePlayerStats(players, matchDays, adjustments, "all");
  return { season, matchDays, playerStats, rankings: buildSeasonRankings(playerStats) };
}

function playerRecords(seasonId: string, playerId: string) {
  const eventFilter = { OR: [{ scorerId: playerId }, { assistPlayerId: playerId }] };
  const where = {
    seasonId,
    OR: [
      { assignments: { some: { playerId } } },
      { goalEvents: { some: eventFilter } },
      // A formal player can receive a bonus or award without a roster entry.
      { playerPoints: { some: { playerId } } },
      { awards: { some: { playerId } } }
    ]
  };
  const select = {
    ...statMatchSelect,
    assignments: { ...statMatchSelect.assignments, where: { playerId } },
    goalEvents: { ...statMatchSelect.goalEvents, where: eventFilter },
    playerPoints: { ...statMatchSelect.playerPoints, where: { playerId } },
    awards: { ...statMatchSelect.awards, where: { playerId } }
  } satisfies Prisma.MatchDaySelect;
  return { where, select };
}

// The editor and its guarded write both use the same confirmed events and correction order.
export async function loadAdjustmentPreview(db: Prisma.TransactionClient, seasonId: string, playerId: string) {
  const { where, select } = playerRecords(seasonId, playerId);
  const [player, season] = await Promise.all([
    db.player.findUnique({
      where: { id: playerId },
      select: { id: true, name: true, position: true, jerseyNumber: true, avatarUrl: true }
    }),
    db.season.findUnique({
      where: { id: seasonId },
      select: {
        matchDays: { where: { ...where, parseStatus: "CONFIRMED" }, select },
        statAdjustments: { where: { playerId }, orderBy: adjustmentOrder }
      }
    })
  ]);
  if (!player || !season) return null;
  const [stats] = assemblePlayerStats([player], season.matchDays, season.statAdjustments, "all");
  return { seasonId, stats, history: [...season.statAdjustments].reverse() };
}

async function loadPlayerMatches(seasonId: string, playerId: string, summary: boolean) {
  const { where, select } = playerRecords(seasonId, playerId);
  const orderBy = [{ date: "desc" }, { id: "asc" }] satisfies Prisma.MatchDayOrderByWithRelationInput[];
  if (summary) {
    return prisma.matchDay.findMany({
      where, orderBy,
      select: {
        ...select, date: true, internalFormat: true, parseStatus: true,
        goalEvents: {
          where: select.goalEvents.where,
          select: {
            ...select.goalEvents.select,
            id: true, teamColor: true, scorerRosterTeam: true, assistRosterTeam: true,
            scorerIsGuest: true, assistIsGuest: true,
            internalGame: { select: { sectionNo: true, teamA: true, teamB: true } }
          }
        }
      }
    });
  }
  return prisma.matchDay.findMany({
    where, orderBy,
    include: {
      assignments: { where: { playerId } },
      goalEvents: {
        where: select.goalEvents.where,
        include: { scorer: true, assistPlayer: true, internalGame: true }
      },
      playerPoints: { where: { playerId } },
      awards: { where: { playerId } },
      teamResults: true
    }
  });
}

export async function loadPlayerSeasonDetail(seasonId: string, playerId: string, summary: boolean) {
  const [season, player] = await Promise.all([
    prisma.season.findUnique({ where: { id: seasonId }, select: { id: true } }),
    prisma.player.findUnique({ where: { id: playerId }, include: { aliases: true } })
  ]);
  if (!season) return { error: "赛季不存在或已删除，请重新选择赛季" } as const;
  if (!player) return { error: "球员不存在或已删除，请刷新名单" } as const;

  const [records, adjustments] = await Promise.all([
    loadPlayerMatches(seasonId, playerId, summary),
    loadAdjustments(prisma, seasonId, playerId)
  ]);
  const confirmed = records.filter((day) => day.parseStatus === "CONFIRMED");
  const [stats] = assemblePlayerStats([player], confirmed, adjustments, "all");
  // Preserve the full API's existing record selection. The summary also shows bonus-only matches.
  const matchRecords = summary ? records : records.filter((day) => day.assignments.length || day.goalEvents.length);
  return { player, stats, matchRecords };
}
