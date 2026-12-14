import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { seasonUpdateSchema } from "@/lib/validations";
import { apiErrorResponse } from "@/lib/server/api-error";

export async function GET(_: Request, { params: routeParams }: { params: Promise<{ id: string }> }) {
  const params = await routeParams;
  try {
    const season = await prisma.season.findUnique({
      where: { id: params.id },
      include: { matchDays: true }
    });
    if (!season) return NextResponse.json({ message: "Season not found" }, { status: 404 });
    return NextResponse.json(season);
  } catch (error) {
    return apiErrorResponse(error, "获取赛季失败");
  }
}

export async function PATCH(request: Request, { params: routeParams }: { params: Promise<{ id: string }> }) {
  const params = await routeParams;
  try {
    const body = seasonUpdateSchema.parse(await request.json());
    const season = await prisma.season.update({
      where: { id: params.id },
      data: body
    });
    return NextResponse.json(season);
  } catch (error) {
    return apiErrorResponse(error, "更新赛季失败");
  }
}

export async function DELETE(_: Request, { params: routeParams }: { params: Promise<{ id: string }> }) {
  const params = await routeParams;
  try {
    await prisma.season.delete({ where: { id: params.id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiErrorResponse(error, "删除赛季失败");
  }
}
