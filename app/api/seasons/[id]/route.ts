import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { seasonDeleteCheckSchema, seasonUpdateSchema } from "@/lib/validations";
import { invalidSeasonRange, isSeasonRangeValid } from "@/lib/season-dates";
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

function changed() {
  return NextResponse.json({ message: "赛季或关联记录已变化，请核对最新数据后重试" }, { status: 409 });
}

function missing() {
  return NextResponse.json({ message: "赛季不存在或已删除" }, { status: 404 });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = seasonUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    const invalidRange = body.error.issues.some((issue) => issue.message === invalidSeasonRange);
    return NextResponse.json({ message: invalidRange ? invalidSeasonRange : "请检查赛季名称、日期和状态" }, { status: 400 });
  }
  const { version, ...data } = body.data;
  // When only one endpoint changes, compare the other date in the UPDATE itself.
  const where: Prisma.SeasonWhereUniqueInput = { id };
  if (version) where.updatedAt = new Date(version);
  if (data.startDate && !data.endDate) where.endDate = { gte: data.startDate };
  if (data.endDate && !data.startDate) where.startDate = { lte: data.endDate };
  try {
    const season = await prisma.season.update({ where, data });
    return NextResponse.json(season);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      const current = await prisma.season.findUnique({ where: { id } });
      if (!current) return missing();
      if (version && current.updatedAt.toISOString() !== version) return changed();
      if (!isSeasonRangeValid({ ...current, ...data })) {
        return NextResponse.json({ message: invalidSeasonRange }, { status: 400 });
      }
      return changed();
    }
    return apiErrorResponse(error, "更新赛季失败");
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const query = new URL(request.url).searchParams;
  const check = query.size ? seasonDeleteCheckSchema.safeParse(Object.fromEntries(query)) : null;
  if (check && !check.success) {
    return NextResponse.json({ message: "删除信息无效，请刷新赛季列表" }, { status: 400 });
  }
  const expected = check?.data;
  try {
    const result = await prisma.$transaction(async (tx) => {
      if (expected) {
        const current = await tx.season.findUnique({
          where: { id },
          select: { updatedAt: true, _count: { select: { matchDays: true, statAdjustments: true } } }
        });
        if (!current) return "missing";
        if (current.updatedAt.toISOString() !== expected.version ||
            current._count.matchDays !== expected.matches ||
            current._count.statAdjustments !== expected.adjustments) return "changed";
      }
      const deleted = await tx.season.deleteMany({ where: { id } });
      return deleted.count ? "deleted" : "missing";
    }, { isolationLevel: "Serializable" });
    if (result === "changed") return changed();
    if (result === "missing") return missing();
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return changed();
    return apiErrorResponse(error, "删除赛季失败");
  }
}
