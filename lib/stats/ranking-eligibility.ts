export const AVERAGE_RANKING_MIN_APPEARANCES = 3;

export type RankingScope = "all" | "internal" | "external";

type AttendanceRow = {
  totalAppearances: number;
  internalAppearances: number;
  externalAppearances: number;
};

const appearanceFieldByScope: Record<RankingScope, keyof AttendanceRow> = {
  all: "totalAppearances",
  internal: "internalAppearances",
  external: "externalAppearances"
};

/** Rule keys whose leaderboards are ordered by a per-appearance metric. */
export const averageRankingScopeByRuleKey: Record<string, RankingScope> = {
  "all-goals-rate": "all",
  "all-assists-rate": "all",
  "internal-points-rate": "internal",
  "internal-goals-rate": "internal",
  "internal-assists-rate": "internal",
  "external-goals-rate": "external",
  "external-assists-rate": "external"
};

export function getAverageRankingScope(ruleKey: string) {
  return averageRankingScopeByRuleKey[ruleKey];
}

export function meetsAverageRankingAttendance<T extends AttendanceRow>(row: T, scope: RankingScope) {
  return row[appearanceFieldByScope[scope]] >= AVERAGE_RANKING_MIN_APPEARANCES;
}

export function filterAverageRankingCandidates<T extends AttendanceRow>(rows: T[], scope: RankingScope) {
  return rows.filter((row) => meetsAverageRankingAttendance(row, scope));
}
