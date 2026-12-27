import type {
  AwardInput,
  BonusPointInput,
  GoalEventInput,
  InternalGameInput,
  MatchDayInput,
  PlayerInput,
  PlayerPointInput,
  PlayerSeasonStats,
  TeamAssignmentInput,
  TeamColor,
  TeamResult
} from "./types";
import { isBestDefenderAwardName } from "./awards";
import {
  getInternalPointsByRank,
  getInternalTeams,
  type InternalFormat
} from "@/lib/internal-match";

function emptyTeamResult(teamColor: TeamColor): TeamResult {
  return {
    teamColor,
    matchPoints: 0,
    goalsFor: 0,
    goalsAgainst: 0,
    goalDifference: 0,
    rank: null,
    seasonPointsAwarded: 0,
    needsManualReview: false
  };
}

export function calculateSectionPoints(game: InternalGameInput) {
  if (game.scoreA > game.scoreB) {
    return { [game.teamA]: 3, [game.teamB]: 0 } as Partial<Record<TeamColor, number>>;
  }
  if (game.scoreA < game.scoreB) {
    return { [game.teamA]: 0, [game.teamB]: 3 } as Partial<Record<TeamColor, number>>;
  }
  return { [game.teamA]: 1, [game.teamB]: 1 } as Partial<Record<TeamColor, number>>;
}

function headToHead(games: InternalGameInput[], teamA: TeamColor, teamB: TeamColor) {
  return games
    .filter(
      (game) =>
        (game.teamA === teamA && game.teamB === teamB) ||
        (game.teamA === teamB && game.teamB === teamA)
    )
    .reduce(
      (acc, game) => {
        const points = calculateSectionPoints(game);
        acc.pointsA += points[teamA] ?? 0;
        acc.pointsB += points[teamB] ?? 0;
        if (game.teamA === teamA) {
          acc.goalDiffA += game.scoreA - game.scoreB;
          acc.goalDiffB += game.scoreB - game.scoreA;
        } else {
          acc.goalDiffA += game.scoreB - game.scoreA;
          acc.goalDiffB += game.scoreA - game.scoreB;
        }
        return acc;
      },
      { pointsA: 0, pointsB: 0, goalDiffA: 0, goalDiffB: 0 }
    );
}

function compareTeams(games: InternalGameInput[], a: TeamResult, b: TeamResult) {
  if (a.matchPoints !== b.matchPoints) return b.matchPoints - a.matchPoints;
  if (a.goalDifference !== b.goalDifference) return b.goalDifference - a.goalDifference;

  const direct = headToHead(games, a.teamColor, b.teamColor);
  if (direct.pointsA !== direct.pointsB) return direct.pointsB - direct.pointsA;
  if (direct.goalDiffA !== direct.goalDiffB) return direct.goalDiffB - direct.goalDiffA;
  return 0;
}

export function calculateTeamResults(
  games: InternalGameInput[],
  format: InternalFormat = "THREE_TEAM"
): TeamResult[] {
  const results = new Map<TeamColor, TeamResult>(
    getInternalTeams(format).map((team) => [team, emptyTeamResult(team)])
  );

  for (const game of games) {
    const teamA = results.get(game.teamA);
    const teamB = results.get(game.teamB);
    if (!teamA || !teamB) continue;

    const points = calculateSectionPoints(game);
    teamA.matchPoints += points[game.teamA] ?? 0;
    teamB.matchPoints += points[game.teamB] ?? 0;
    teamA.goalsFor += game.scoreA;
    teamA.goalsAgainst += game.scoreB;
    teamB.goalsFor += game.scoreB;
    teamB.goalsAgainst += game.scoreA;
    teamA.goalDifference = teamA.goalsFor - teamA.goalsAgainst;
    teamB.goalDifference = teamB.goalsFor - teamB.goalsAgainst;
  }

  const sorted = Array.from(results.values()).sort((a, b) => compareTeams(games, a, b));
  const unresolved = new Set<TeamColor>();

  sorted.forEach((result, index) => {
    result.rank = index + 1;
    result.seasonPointsAwarded = getInternalPointsByRank(format, index + 1);
  });

  for (let index = 0; index < sorted.length - 1; index += 1) {
    if (compareTeams(games, sorted[index], sorted[index + 1]) === 0) {
      unresolved.add(sorted[index].teamColor);
      unresolved.add(sorted[index + 1].teamColor);
    }
  }

  return sorted.map((result) => ({
    ...result,
    needsManualReview: unresolved.has(result.teamColor)
  }));
}

export function allocatePlayerMatchdayPoints(input: {
  teamResults: TeamResult[];
  assignments: TeamAssignmentInput[];
  bonusPoints?: BonusPointInput[];
}): PlayerPointInput[] {
  const pointsByTeam = new Map(
    input.teamResults.map((result) => [result.teamColor, result.seasonPointsAwarded])
  );
  const pointsByPlayer = new Map<string, PlayerPointInput>();
  for (const assignment of input.assignments.filter((entry) => entry.teamColor !== "EXTERNAL")) {
    const basePoints = pointsByTeam.get(assignment.teamColor) ?? 0;
    pointsByPlayer.set(assignment.playerId, {
      matchDayId: assignment.matchDayId,
      playerId: assignment.playerId,
      basePoints,
      bonusPoints: 0,
      totalPoints: basePoints
    });
  }

  for (const bonus of input.bonusPoints ?? []) {
    const current =
      pointsByPlayer.get(bonus.playerId) ??
      ({
        matchDayId: input.assignments[0]?.matchDayId ?? "",
        playerId: bonus.playerId,
        basePoints: 0,
        bonusPoints: 0,
        totalPoints: 0
      } satisfies PlayerPointInput);
    current.bonusPoints += bonus.points;
    current.totalPoints = current.basePoints + current.bonusPoints;
    pointsByPlayer.set(bonus.playerId, current);
  }

  return Array.from(pointsByPlayer.values());
}

function safeRate(numerator: number, denominator: number) {
  if (denominator === 0) return 0;
  return Number((numerator / denominator).toFixed(2));
}

type SeasonCounters = Pick<PlayerSeasonStats,
  | "internalGoals" | "internalOwnGoals" | "internalAssists" | "internalAppearances"
  | "internalSeasonPoints" | "bestDefenderAwards"
  | "externalGoals" | "externalAssists" | "externalAppearances"
>;

function emptySeasonCounters(): SeasonCounters {
  return {
    internalGoals: 0,
    internalOwnGoals: 0,
    internalAssists: 0,
    internalAppearances: 0,
    internalSeasonPoints: 0,
    bestDefenderAwards: 0,
    externalGoals: 0,
    externalAssists: 0,
    externalAppearances: 0
  };
}

// Recompute from the base counters after manual corrections as well as event aggregation.
export function seasonTotals(row: SeasonCounters) {
  const totalGoals = row.internalGoals + row.externalGoals;
  const totalAssists = row.internalAssists + row.externalAssists;
  const totalAppearances = row.internalAppearances + row.externalAppearances;
  return {
    totalGoals,
    totalAssists,
    totalAppearances,
    goalsPerAppearance: safeRate(totalGoals, totalAppearances),
    assistsPerAppearance: safeRate(totalAssists, totalAppearances),
    pointsPerInternalAppearance: safeRate(row.internalSeasonPoints, row.internalAppearances)
  };
}

export function calculateSeasonPlayerStats(input: {
  players: PlayerInput[];
  matchDays: MatchDayInput[];
  assignments: TeamAssignmentInput[];
  goalEvents: GoalEventInput[];
  playerPoints: PlayerPointInput[];
  awards?: AwardInput[];
}): PlayerSeasonStats[] {
  const matchTypeById = new Map(input.matchDays.map((day) => [day.id, day.type]));
  const totals = new Map(input.players.map((player) => [player.id, emptySeasonCounters()]));
  const attendance = new Map<string, Set<string>>();

  // Only the original roster contributes attendance, once per player per match day.
  for (const { playerId, matchDayId, teamColor } of input.assignments) {
    const row = totals.get(playerId);
    const type = teamColor === "EXTERNAL" ? "EXTERNAL" : "INTERNAL";
    if (!row || matchTypeById.get(matchDayId) !== type) continue;

    const days = attendance.get(playerId) ?? new Set<string>();
    if (days.has(matchDayId)) continue;
    days.add(matchDayId);
    attendance.set(playerId, days);
    if (type === "INTERNAL") row.internalAppearances++;
    else row.externalAppearances++;
  }

  // Each role can independently be a trial player or an unassigned formal player.
  for (const event of input.goalEvents) {
    const scorer = event.scorerId == null ? undefined : totals.get(event.scorerId);
    if (event.kind === "OWN_GOAL") {
      if (scorer && event.matchType === "INTERNAL") scorer.internalOwnGoals += event.count;
      continue;
    }
    const assistant = event.assistPlayerId == null ? undefined : totals.get(event.assistPlayerId);
    if (event.matchType === "INTERNAL") {
      if (scorer) scorer.internalGoals += event.count;
      if (assistant) assistant.internalAssists += event.count;
    } else {
      if (scorer) scorer.externalGoals += event.count;
      if (assistant) assistant.externalAssists += event.count;
    }
  }
  for (const point of input.playerPoints) {
    const row = totals.get(point.playerId);
    if (row) row.internalSeasonPoints += point.totalPoints;
  }
  for (const award of input.awards ?? []) {
    const row = award.playerId == null ? undefined : totals.get(award.playerId);
    if (row && isBestDefenderAwardName(award.name)) row.bestDefenderAwards++;
  }

  return input.players.map((player) => {
    const row = totals.get(player.id)!;
    return {
      playerId: player.id,
      name: player.name,
      position: player.position ?? null,
      ...row,
      ...seasonTotals(row)
    };
  });
}

export function rankPlayers<T extends PlayerSeasonStats>(stats: T[], key: keyof PlayerSeasonStats) {
  return [...stats].sort((a, b) => {
    const left = a[key];
    const right = b[key];
    if (typeof left === "number" && typeof right === "number") {
      return right - left || a.name.localeCompare(b.name);
    }
    return a.name.localeCompare(b.name);
  });
}

/** Public tables use total attendance before name for equal scores. */
export function rankPublicPlayers<T extends PlayerSeasonStats>(stats: T[], score: (player: T) => number) {
  return stats
    .filter((player) => score(player) > 0)
    .sort((a, b) =>
      score(b) - score(a) ||
      b.totalAppearances - a.totalAppearances ||
      a.name.localeCompare(b.name, "zh-CN")
    );
}

export function rankGoalkeepers<T extends PlayerSeasonStats>(stats: T[]) {
  return stats
    .filter((row) => row.position?.trim() === "门将")
    .sort(
      (a, b) =>
        b.internalSeasonPoints - a.internalSeasonPoints ||
        b.internalAppearances - a.internalAppearances ||
        a.name.localeCompare(b.name, "zh-CN")
    );
}
