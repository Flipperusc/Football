import { rankingRuleGroups } from "@/lib/ranking-rules";
import { rankGoalkeepers, rankPublicPlayers } from "./calculate";
import {
  AVERAGE_RANKING_MIN_APPEARANCES,
  filterAverageRankingCandidates,
  getAverageRankingScope,
  meetsAverageRankingAttendance
} from "./ranking-eligibility";
import type { PlayerSeasonStats } from "./types";

type Metric = {
  unit: string;
  value: (player: PlayerSeasonStats) => number;
};

const metrics: Record<string, Metric> = {
  "all-goals": { unit: "球", value: row => row.totalGoals },
  "all-assists": { unit: "助", value: row => row.totalAssists },
  "all-appearances": { unit: "场", value: row => row.totalAppearances },
  "all-goals-rate": { unit: "球/场", value: row => row.goalsPerAppearance },
  "internal-points": { unit: "分", value: row => row.internalSeasonPoints },
  "internal-goalkeepers": { unit: "分", value: row => row.internalSeasonPoints },
  "internal-goals": { unit: "球", value: row => row.internalGoals },
  "internal-assists": { unit: "助", value: row => row.internalAssists },
  "internal-appearances": { unit: "场", value: row => row.internalAppearances },
  "best-defenders": { unit: "次", value: row => row.bestDefenderAwards },
  "internal-points-rate": { unit: "分/场", value: row => row.internalAppearances > 0 ? row.internalSeasonPoints / row.internalAppearances : 0 },
  "internal-goals-rate": { unit: "球/场", value: row => row.internalAppearances > 0 ? row.internalGoals / row.internalAppearances : 0 },
  "external-goals": { unit: "球", value: row => row.externalGoals },
  "external-assists": { unit: "助", value: row => row.externalAssists },
  "external-appearances": { unit: "场", value: row => row.externalAppearances }
};

// The visible rules are the allowlist for shared URLs, including the compact mobile menu.
export function resolvePublicRanking(key?: string | null) {
  const group = rankingRuleGroups.find(item => item.rules.some(rule => rule.key === key)) ?? rankingRuleGroups[0];
  const rule = group.rules.find(item => item.key === key) ?? group.rules[0];
  return { group, rule };
}

export function buildPublicRanking<T extends PlayerSeasonStats>(stats: T[], key: string) {
  const { rule } = resolvePublicRanking(key);
  const { unit, value } = metrics[rule.key];
  const averageScope = getAverageRankingScope(rule.key);
  const candidates = averageScope ? filterAverageRankingCandidates(stats, averageScope) : stats;
  const rows = rule.key === "internal-goalkeepers"
    ? rankGoalkeepers(candidates)
    : rankPublicPlayers(candidates, value);
  const emptyText = averageScope && !candidates.length
    ? `暂无球员达到 ${AVERAGE_RANKING_MIN_APPEARANCES} 场出勤门槛`
    : "本赛季暂无该项数据";
  return {
    ...rule, rows, metricLabel: unit, valueGetter: value, emptyText,
    formatter: (score: number) => averageScope ? score.toFixed(2) : String(score)
  };
}

const profileRankings = ["all-goals", "all-assists", "all-appearances", "all-goals-rate"] as const;

// A profile uses exactly the same cutoff, tie order and 1-based positions as the full lists.
export function getPlayerRankLabels(stats: PlayerSeasonStats[], playerId: string) {
  const player = stats.find(row => row.playerId === playerId);
  return profileRankings.map(key => {
    const scope = getAverageRankingScope(key);
    if (player && scope && !meetsAverageRankingAttendance(player, scope)) {
      return `不足 ${AVERAGE_RANKING_MIN_APPEARANCES} 场`;
    }
    const index = buildPublicRanking(stats, key).rows.findIndex(row => row.playerId === playerId);
    return index < 0 ? "未上榜" : `第 ${index + 1} 名`;
  });
}
