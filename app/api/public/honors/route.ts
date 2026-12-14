import { NextResponse } from "next/server";
import { z } from "zod";
import { loadSeasonHonors } from "@/lib/server/stats";

export const dynamic = "force-dynamic";

const seasonIdSchema = z.string().trim().min(1).max(128).optional();

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const result = seasonIdSchema.safeParse(params.get("seasonId") ?? undefined);
  if (!result.success) return NextResponse.json({ message: "赛季参数无效" }, { status: 400 });
  try {
    const data = await loadSeasonHonors(result.data);
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "暂时无法获取历届荣誉，请重试" }, { status: 503 });
  }
}
