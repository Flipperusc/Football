import { NextResponse } from "next/server";
import { seasonResponse } from "@/lib/server/season-response";
import { loadSeasonPlayerStats } from "@/lib/server/stats";
import { buildSeasonRankings } from "@/lib/stats/season-rankings";

export async function GET(_: Request, { params }: { params: Promise<{ seasonId: string }> }) {
  const { seasonId } = await params;
  return seasonResponse(loadSeasonPlayerStats(seasonId), (players) => NextResponse.json(buildSeasonRankings(players)));
}
