import { NextResponse } from "next/server";
import { z } from "zod";
import { loadPlayerSeasonDetail } from "@/lib/server/stats";

const viewSchema = z.literal("summary").nullable();

export async function GET(
  request: Request,
  { params }: { params: Promise<{ seasonId: string; playerId: string }> }
) {
  const view = viewSchema.safeParse(new URL(request.url).searchParams.get("view"));
  if (!view.success) return NextResponse.json({ message: "球员视图无效" }, { status: 400 });
  const { seasonId, playerId } = await params;
  const result = await loadPlayerSeasonDetail(seasonId, playerId, view.data === "summary");
  if ("error" in result) return NextResponse.json({ message: result.error }, { status: 404 });
  return NextResponse.json(result);
}
