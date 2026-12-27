import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { apiErrorResponse } from "@/lib/server/api-error";
import {
  assertPlayerPayloadsAvailable,
  translatePlayerIdentityWriteError,
  type IdentityCandidate
} from "@/lib/server/player-identities";
import { playerUpdateSchema, recordVersionSchema } from "@/lib/validations";

function changedPlayer() {
  return NextResponse.json({
    code: "PLAYER_CHANGED", message: "球员资料已更新或删除，请核对最新内容"
  }, { status: 409 });
}

export async function GET(_: Request, { params: routeParams }: { params: Promise<{ id: string }> }) {
  const params = await routeParams;
  const player = await prisma.player.findUnique({
    where: { id: params.id },
    include: { aliases: true }
  });
  if (!player) return NextResponse.json({ message: "球员不存在或已删除" }, { status: 404 });
  return NextResponse.json(player);
}

export async function PATCH(request: Request, { params: routeParams }: { params: Promise<{ id: string }> }) {
  const params = await routeParams;
  try {
    const { version, ...data } = playerUpdateSchema.parse(await request.json());
    const candidates: IdentityCandidate[] = data.name
      ? [
          {
            ownerId: params.id,
            ownerName: data.name,
            value: data.name,
            kind: "PLAYER_NAME"
          }
        ]
      : [];

    if (data.name) {
      await assertPlayerPayloadsAvailable(prisma, [{ ownerId: params.id, name: data.name }]);
    }

    const player = await prisma.player
      .update({
        where: { id: params.id, ...(version && { updatedAt: new Date(version) }) },
        data,
        include: { aliases: true }
      })
      .catch((error) => translatePlayerIdentityWriteError(error, candidates));
    return NextResponse.json(player);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return changedPlayer();
    return apiErrorResponse(error, "更新球员失败");
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const versions = new URL(request.url).searchParams.getAll("version");
  const version = recordVersionSchema.safeParse(versions[0]);
  if (!version.success || versions.length > 1) {
    return NextResponse.json({ message: "球员版本无效，请刷新名单" }, { status: 400 });
  }
  try {
    // The eligibility check belongs to the delete itself. A preflight count
    // alone could be invalid by the time the operator confirms deletion.
    const deleted = await prisma.player.deleteMany({ where: {
      id, updatedAt: version.data ? new Date(version.data) : undefined,
      assignments: { none: {} }, goals: { none: {} }, assists: { none: {} },
      points: { none: {} }, awards: { none: {} }, statAdjustments: { none: {} },
      trialResolutions: { none: { matchDayId: { not: null } } }
    } });
    if (deleted.count) return NextResponse.json({ ok: true });
    const player = await prisma.player.findUnique({ where: { id }, select: { name: true, updatedAt: true } });
    if (!player) return NextResponse.json({ message: "球员不存在或已删除" }, { status: 404 });
    if (version.data && player.updatedAt.getTime() !== Date.parse(version.data)) return changedPlayer();
    return NextResponse.json({
      code: "PLAYER_IN_USE", message: `球员“${player.name}”已有比赛或人工数据记录，不能删除。已离队可将状态改为停用。`
    }, { status: 409 });
  } catch (error) {
    return apiErrorResponse(error, "删除球员失败");
  }
}
