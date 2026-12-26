import type { InternalFormat, InternalTeamColor } from "./internal-match";

export type PublicMatchDaySummary = {
  id: string;
  date: string;
  type: "INTERNAL" | "EXTERNAL";
  internalFormat: InternalFormat;
  hasReport: boolean;
  goalCount: number;
  playerCount: number;
  teamResults: {
    teamColor: InternalTeamColor;
    matchPoints: number;
    rank: number | null;
  }[];
};

export function publicReportLinks(matches: PublicMatchDaySummary[], seasonId: string | undefined, ranking: string) {
  const params = new URLSearchParams();
  if (seasonId) params.set("season", seasonId);
  if (ranking !== "all-goals") params.set("ranking", ranking);
  const query = params.size ? "?" + params.toString() : "";
  return new Map(matches.filter(match => match.type === "INTERNAL" && match.hasReport)
    .map(match => [match.id, "/matchdays/" + encodeURIComponent(match.id) + "/share" + query]));
}

export function reportHomeHref(params: Pick<URLSearchParams, "get">) {
  const season = params.get("season");
  if (!season) return "/";
  const query = new URLSearchParams({ season });
  const ranking = params.get("ranking");
  if (ranking) query.set("ranking", ranking);
  return "/?" + query.toString() + "#latest";
}
