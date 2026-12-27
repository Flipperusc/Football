import { rankGoalkeepers, rankPlayers } from "./calculate";
import { filterAverageRankingCandidates } from "./ranking-eligibility";
import type { PlayerSeasonStats } from "./types";

const metrics = {
  goals: "totalGoals",
  assists: "totalAssists",
  appearances: "totalAppearances",
  internalPoints: "internalSeasonPoints",
  bestDefenders: "bestDefenderAwards"
} as const satisfies Record<string, keyof PlayerSeasonStats>;

export type SeasonRankingKey =
  | keyof typeof metrics
  | "goalkeepers"
  | "goalsPerAppearance"
  | "pointsPerInternalAppearance";

// The dashboard, single active admin tab and full rankings API share the same tie rules.
export function rankSeasonPlayers<T extends PlayerSeasonStats>(players: T[], key: SeasonRankingKey): T[] {
  if (key === "goalkeepers") return rankGoalkeepers(players);
  if (key === "goalsPerAppearance" || key === "pointsPerInternalAppearance") {
    const scope = key === "goalsPerAppearance" ? "all" : "internal";
    const eligible = filterAverageRankingCandidates(players, scope).filter((row) => row[key] > 0);
    return rankPlayers(eligible, key);
  }
  return rankPlayers(players, metrics[key]);
}

export function buildSeasonRankings<T extends PlayerSeasonStats>(players: T[]) {
  return {
    goals: rankSeasonPlayers(players, "goals"),
    assists: rankSeasonPlayers(players, "assists"),
    appearances: rankSeasonPlayers(players, "appearances"),
    internalPoints: rankSeasonPlayers(players, "internalPoints"),
    goalkeepers: rankSeasonPlayers(players, "goalkeepers"),
    bestDefenders: rankSeasonPlayers(players, "bestDefenders"),
    goalsPerAppearance: rankSeasonPlayers(players, "goalsPerAppearance"),
    pointsPerInternalAppearance: rankSeasonPlayers(players, "pointsPerInternalAppearance")
  } satisfies Record<SeasonRankingKey, T[]>;
}
