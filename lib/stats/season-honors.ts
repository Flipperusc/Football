import { rankGoalkeepers, rankPublicPlayers } from "./calculate";
import type { PlayerSeasonStats } from "./types";

type HonorCandidate = PlayerSeasonStats & {
  jerseyNumber: number | null;
  avatarUrl: string | null;
};

const honors = [
  { key: "goals", title: "金靴", metric: "internalGoals", unit: "球" },
  { key: "assists", title: "助攻王", metric: "internalAssists", unit: "助攻" },
  { key: "attendance", title: "出勤王", metric: "internalAppearances", unit: "场" },
  { key: "points", title: "积分王", metric: "internalSeasonPoints", unit: "分" },
  { key: "goalkeeper", title: "最佳门将", metric: "internalSeasonPoints", unit: "分" },
  { key: "defender", title: "最佳后卫", metric: "bestDefenderAwards", unit: "次" }
] as const;

/** Candidates use confirmed internal events and effective adjustments for one ended season. */
export function buildSeasonHonors(candidates: HonorCandidate[]) {
  return honors.map(({ key, title, metric, unit }) => {
    const ranked = key === "goalkeeper"
      ? rankGoalkeepers(candidates)
      : rankPublicPlayers(candidates, (player) => player[metric]);
    const highest = ranked[0]?.[metric] ?? 0;
    // Attendance and names only order tied winners. They cannot break a tie.
    const winners = highest > 0
      ? ranked.filter((player) => player[metric] === highest)
        .map(({ playerId, name, jerseyNumber, avatarUrl }) => ({ playerId, name, jerseyNumber, avatarUrl }))
      : [];
    return { key, title, unit, value: highest > 0 ? highest : null, winners };
  });
}

export type SeasonHonor = ReturnType<typeof buildSeasonHonors>[number];
