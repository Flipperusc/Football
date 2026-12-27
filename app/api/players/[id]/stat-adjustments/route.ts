import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { loadAdjustmentPreview } from "@/lib/server/stats";
import { adjustmentFields } from "@/lib/stat-adjustments";
import { playerStatAdjustmentCreateSchema } from "@/lib/validations";

const historyQuery = z.object({
  seasonId: z.string().min(1).max(128).optional(),
  view: z.literal("preview").optional()
});

function missing() {
  return NextResponse.json({ message: "球员或赛季不存在，请刷新列表" }, { status: 404 });
}

function conflict() {
  return NextResponse.json({ message: "统计已变化，请核对最新数值后重新保存" }, { status: 409 });
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: playerId } = await params;
  const query = historyQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return NextResponse.json({ message: "调整查询条件无效" }, { status: 400 });
  const { seasonId, view } = query.data;
  try {
    if (view === "preview") {
      if (!seasonId) return NextResponse.json({ message: "请选择赛季" }, { status: 400 });
      const result = await prisma.$transaction(
        (db) => loadAdjustmentPreview(db, seasonId, playerId), { isolationLevel: "RepeatableRead" }
      );
      return result ? NextResponse.json(result) : missing();
    }
    const adjustments = await prisma.playerStatAdjustment.findMany({
      where: { playerId, seasonId },
      include: { season: true, player: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }]
    });
    return NextResponse.json(adjustments);
  } catch {
    return NextResponse.json({ message: "加载调整历史失败，请稍后重试" }, { status: 503 });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: playerId } = await params;
  const parsed = playerStatAdjustmentCreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ message: "请检查赛季、调整指标、整数数值和调整原因" }, { status: 400 });

  const { expectedValue, ...body } = parsed.data;
  const create = (db: Prisma.TransactionClient) => db.playerStatAdjustment.create({
    data: { ...body, playerId },
    include: { season: true, player: true }
  });
  try {
    if (expectedValue === undefined) {
      // Preserve the existing API for clients that don't present a preview.
      return NextResponse.json(await create(prisma), { status: 201 });
    }
    const result = await prisma.$transaction(async (db) => {
      const preview = await loadAdjustmentPreview(db, body.seasonId, playerId);
      if (!preview) return "missing";
      if (preview.stats[adjustmentFields[body.metric]] !== expectedValue) return "changed";
      return create(db);
    }, { isolationLevel: "Serializable" });
    if (result === "missing") return missing();
    if (result === "changed") return conflict();
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2034") return conflict();
      if (error.code === "P2003") return missing();
    }
    return NextResponse.json({ message: "保存失败，请先核对调整历史再重试" }, { status: 500 });
  }
}
