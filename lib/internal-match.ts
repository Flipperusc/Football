import type { TeamColor } from "@/lib/stats/types";

export const internalFormats = ["THREE_TEAM", "FOUR_TEAM"] as const;
export type InternalFormat = (typeof internalFormats)[number];
export type InternalTeamColor = Exclude<TeamColor, "EXTERNAL">;
export type AiInternalTeam = Lowercase<InternalTeamColor>;

export const internalTeamOrderByFormat: Record<InternalFormat, readonly InternalTeamColor[]> = {
  THREE_TEAM: ["RED", "BLUE", "WHITE"],
  FOUR_TEAM: ["RED", "GREEN", "BLUE", "WHITE"]
};

export const internalTeamLabels: Record<InternalTeamColor, string> = {
  RED: "红队",
  GREEN: "绿队",
  BLUE: "蓝队",
  WHITE: "白队"
};

export const internalTeamTagColors: Record<InternalTeamColor, string> = {
  RED: "red",
  GREEN: "green",
  BLUE: "blue",
  WHITE: "default"
};

export const aiInternalTeamLabels: Record<AiInternalTeam, string> = {
  red: "红队",
  green: "绿队",
  blue: "蓝队",
  white: "白队"
};

export const internalScheduleByFormat: Record<
  InternalFormat,
  ReadonlyArray<readonly [AiInternalTeam, AiInternalTeam]>
> = {
  THREE_TEAM: [
    ["white", "blue"],
    ["white", "red"],
    ["red", "blue"],
    ["white", "blue"],
    ["white", "red"],
    ["red", "blue"]
  ],
  FOUR_TEAM: [
    ["red", "green"],
    ["red", "blue"],
    ["red", "white"],
    ["green", "blue"],
    ["green", "white"],
    ["blue", "white"]
  ]
};

export const internalPointsByRank: Record<InternalFormat, Record<number, number>> = {
  THREE_TEAM: { 1: 3, 2: 2, 3: 1 },
  FOUR_TEAM: { 1: 4, 2: 3, 3: 2, 4: 1 }
};

export function normalizeInternalFormat(value: unknown): InternalFormat {
  return value === "FOUR_TEAM" ? "FOUR_TEAM" : "THREE_TEAM";
}

export function getInternalTeams(format: InternalFormat): readonly InternalTeamColor[] {
  return internalTeamOrderByFormat[format];
}

export function getInternalSchedule(format: InternalFormat) {
  return internalScheduleByFormat[format];
}

export function getInternalPointsByRank(format: InternalFormat, rank: number) {
  return internalPointsByRank[format][rank] ?? 0;
}

export function getInternalMatchLabel(format: InternalFormat) {
  return format === "FOUR_TEAM" ? "队内赛（四队）" : "队内赛";
}

export function getInternalEntryPath(format: InternalFormat) {
  return format === "FOUR_TEAM" ? "/matchdays/internal-four" : "/matchdays/internal";
}

export function isInternalTeamColor(value: unknown): value is InternalTeamColor {
  return value === "RED" || value === "GREEN" || value === "BLUE" || value === "WHITE";
}

export function isAiInternalTeam(value: unknown): value is AiInternalTeam {
  return value === "red" || value === "green" || value === "blue" || value === "white";
}
