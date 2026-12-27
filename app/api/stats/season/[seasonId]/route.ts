import { seasonResponse } from "@/lib/server/season-response";
import { loadSeasonStats } from "@/lib/server/stats";

export async function GET(_: Request, { params: routeParams }: { params: Promise<{ seasonId: string }> }) {
  const params = await routeParams;
  return seasonResponse(loadSeasonStats(params.seasonId));
}
