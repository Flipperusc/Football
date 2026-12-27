import { NextResponse } from "next/server";
import { seasonResponse } from "@/lib/server/season-response";
import { z } from "zod";
import { loadSeasonPlayerStats } from "@/lib/server/stats";
import { rankSeasonPlayers } from "@/lib/stats/season-rankings";
import type { ScoringLeader } from "@/lib/client-types";

const viewSchema = z.literal("leaders").nullable();

export async function GET(request: Request, { params }: { params: Promise<{ seasonId: string }> }) {
  const view = viewSchema.safeParse(new URL(request.url).searchParams.get("view"));
  if (!view.success) return NextResponse.json({ message: "统计视图无效" }, { status: 400 });
  const { seasonId } = await params;
  return seasonResponse(loadSeasonPlayerStats(seasonId), (players) => {
    if (view.data !== "leaders") return NextResponse.json(players);
    const leaders = rankSeasonPlayers(players, "goals").slice(0, 8).map(
      ({ playerId, name, totalGoals, totalAssists, totalAppearances, internalSeasonPoints }): ScoringLeader =>
        ({ playerId, name, totalGoals, totalAssists, totalAppearances, internalSeasonPoints })
    );
    return NextResponse.json(leaders);
  });
}
