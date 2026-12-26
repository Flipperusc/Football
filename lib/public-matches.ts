import type { InternalFormat, InternalTeamColor } from "./internal-match";
import { linkedSeason, publicSelection } from "./public-share";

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
  const params = publicSelection(seasonId, ranking);
  const query = params.size ? "?" + params.toString() : "";
  return new Map(matches.filter(match => match.type === "INTERNAL" && match.hasReport)
    .map(match => [match.id, "/matchdays/" + encodeURIComponent(match.id) + "/share" + query]));
}

export function reportHomeHref(params: Pick<URLSearchParams, "get">) {
  const season = linkedSeason(params);
  if (!season) return "/";
  const query = new URLSearchParams({ season });
  const ranking = params.get("ranking");
  if (ranking) query.set("ranking", ranking);
  return "/?" + query.toString() + "#latest";
}
