import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { loadSeasonOptions } from "@/lib/server/season-options";
import { seasonCreateSchema } from "@/lib/validations";
import { invalidSeasonRange } from "@/lib/season-dates";
import { apiErrorResponse } from "@/lib/server/api-error";

const seasonView = z.literal("options").nullable();

export async function GET(request: Request) {
  const view = seasonView.safeParse(new URL(request.url).searchParams.get("view"));
  if (!view.success) return NextResponse.json({ message: "赛季视图无效" }, { status: 400 });
  try {
    if (view.data === "options") return NextResponse.json(await loadSeasonOptions());
    const seasons = await prisma.season.findMany({
      include: { _count: { select: { matchDays: true, statAdjustments: true } } },
      orderBy: [{ startDate: "desc" }, { id: "asc" }]
    });
    return NextResponse.json(seasons);
  } catch (error) {
    return apiErrorResponse(error, "获取赛季失败");
  }
}

export async function POST(request: Request) {
  try {
    const body = seasonCreateSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) {
      const invalidRange = body.error.issues.some((issue) => issue.message === invalidSeasonRange);
      return NextResponse.json({ message: invalidRange ? invalidSeasonRange : "请检查赛季名称、日期和状态" }, { status: 400 });
    }
    const season = await prisma.season.create({ data: body.data });
    return NextResponse.json(season, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error, "创建赛季失败");
  }
}
