import type { MatchDay, Season } from "./client-types";
import { getInternalEntryPath, getInternalMatchLabel } from "./internal-match";

export const MATCH_PAGE_SIZE = 8;
export const matchStatus = {
  PENDING: { label: "待解析", color: "default" },
  PARSED: { label: "待确认", color: "gold" },
  FAILED: { label: "解析失败", color: "red" },
  CONFIRMED: { label: "已入库", color: "green" }
} as const satisfies Record<MatchDay["parseStatus"], { label: string; color: string }>;

export const matchFormats = [
  { value: "THREE_TEAM", label: "三队赛" },
  { value: "FOUR_TEAM", label: "四队赛" },
  { value: "EXTERNAL", label: "队外赛" }
] as const;

export type AdminOverview = {
  playerCount: number;
  seasons: Season[];
  logoUrl: string | null;
};

export type AdminMatch = Required<Pick<MatchDay,
  "id" | "date" | "seasonId" | "type" | "internalFormat" | "parseStatus" | "updatedAt"
>> & { hasReport: boolean };

export type StatusCounts = Record<MatchDay["parseStatus"] | "ALL" | "OPEN", number>;

export type AdminMatchPage = {
  page: number;
  total: number;
  counts: StatusCounts;
  global: StatusCounts;
  matches: AdminMatch[];
};

export function matchLabel(day: Pick<AdminMatch, "type" | "internalFormat">) {
  return day.type === "EXTERNAL" ? "队外赛" : getInternalMatchLabel(day.internalFormat);
}

export function matchAction(day: AdminMatch) {
  const id = encodeURIComponent(day.id);
  if (day.parseStatus === "PARSED" || day.parseStatus === "CONFIRMED") {
    return { href: `/matchdays/${id}/confirm`, label: day.parseStatus === "PARSED" ? "去确认" : "修改" };
  }
  const route = day.type === "EXTERNAL" ? "/matchdays/external" : getInternalEntryPath(day.internalFormat);
  return { href: `${route}?edit=${id}`, label: day.parseStatus === "FAILED" ? "检查录入" : "继续录入" };
}
