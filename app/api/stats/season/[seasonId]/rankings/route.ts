import { NextResponse } from "next/server";
import { loadSeasonPlayerStats } from "@/lib/server/stats";
import { buildSeasonRankings } from "@/lib/stats/season-rankings";

export async function GET(_: Request, { params }: { params: Promise<{ seasonId: string }> }) {
  const { seasonId } = await params;
  const players = await loadSeasonPlayerStats(seasonId);
  if (!players) return NextResponse.json({ message: "Season not found" }, { status: 404 });
  return NextResponse.json(buildSeasonRankings(players));
}
