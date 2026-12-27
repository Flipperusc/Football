import { getInternalTeams, type InternalFormat } from "@/lib/internal-match";
import { isBestDefenderAwardName } from "./awards";
import type { TeamColor } from "./types";

type Player = { id: string; name: string };
type Result = { teamColor: TeamColor; rank: number | null; matchPoints: number; needsManualReview: boolean };
type Event = { kind: "NORMAL" | "OWN_GOAL"; count: number; scorer: Player | null; assistPlayer: Player | null };
type Award = { name: string; player: Player | null };

export type PosterHighlight = {
  label: "本场射手" | "本场助攻" | "最佳后卫";
  names: string[];
  score?: string;
};

function eventLeaders(events: Event[], role: "scorer" | "assistPlayer"): PosterHighlight | null {
  const totals = new Map<string, { name: string; count: number }>();
  for (const event of events) {
    const player = event[role];
    if (!player || event.kind !== "NORMAL") continue;
    const count = (totals.get(player.id)?.count ?? 0) + event.count;
    totals.set(player.id, { name: player.name, count });
  }
  const rows = [...totals.values()];
  const highest = Math.max(0, ...rows.map((row) => row.count));
  if (!highest) return null;
  return {
    label: role === "scorer" ? "本场射手" : "本场助攻",
    names: rows.filter((row) => row.count === highest).map((row) => row.name),
    score: highest + (role === "scorer" ? " 球" : " 次")
  };
}

export function hasConfirmedTeamRanks(match: {
  internalFormat: InternalFormat;
  teamResults: Result[];
}) {
  const teams = getInternalTeams(match.internalFormat);
  const results = new Map(match.teamResults.map((result) => [result.teamColor, result]));
  // A tied table may have been resolved manually. Never derive a champion from points.
  const ranks = new Set(match.teamResults.map((row) => row.rank));
  return match.teamResults.length === teams.length && teams.every((team, index) =>
    results.get(team)?.needsManualReview === false && ranks.has(index + 1)
  );
}

export function buildMatchPosterSummary(match: {
  internalFormat: InternalFormat;
  teamResults: Result[];
  goalEvents: Event[];
  awards: Award[];
}) {
  const ranked = hasConfirmedTeamRanks(match);
  const teams = getInternalTeams(match.internalFormat);
  const results = new Map(match.teamResults.map((result) => [result.teamColor, result]));
  const standings = teams.map((teamColor) => {
    const result = results.get(teamColor);
    return { teamColor, rank: ranked ? result?.rank ?? null : null, matchPoints: result?.matchPoints ?? null };
  });
  if (ranked) standings.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));

  const highlights = [
    eventLeaders(match.goalEvents, "scorer"),
    eventLeaders(match.goalEvents, "assistPlayer")
  ].filter((row): row is PosterHighlight => row !== null);
  const defenders = new Map<string, string>();
  for (const award of match.awards) {
    if (award.player && isBestDefenderAwardName(award.name)) defenders.set(award.player.id, award.player.name);
  }
  if (defenders.size) highlights.push({ label: "最佳后卫", names: [...defenders.values()] });
  for (const row of highlights) row.names.sort((a, b) => a.localeCompare(b, "zh-CN"));
  return { standings, highlights };
}

export type MatchPosterSummary = ReturnType<typeof buildMatchPosterSummary>;
