import { assertParticipantCorrections } from "@/lib/server/participant-corrections";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  matchDayUpdateSchema, matchDayVersionSchema, teamAssignmentInputSchema, trialPlayersInputSchema
} from "@/lib/validations";
import { assertTrialPlayerScope, replaceTrialPlayers } from "@/lib/server/trial-players";
import { apiErrorResponse } from "@/lib/server/api-error";
import { getInternalTeams, normalizeInternalFormat } from "@/lib/internal-match";

export async function GET(_: Request, { params: routeParams }: { params: Promise<{ id: string }> }) {
  const params = await routeParams;
  const matchDay = await prisma.matchDay.findUnique({
    where: { id: params.id },
    include: {
      trialPlayers: true,
      season: true,
      assignments: { include: { player: true } },
      internalGames: { include: { goals: true }, orderBy: { sectionNo: "asc" } },
      goalEvents: { include: { scorer: true, assistPlayer: true, scorerTrialPlayer: true, assistTrialPlayer: true } },
      teamResults: true,
      playerPoints: true,
      awards: true,
      parseResults: { orderBy: { createdAt: "desc" }, take: 5 }
    }
  });
  if (!matchDay) return NextResponse.json({ message: "Match day not found" }, { status: 404 });
  const draftAssignments = Array.isArray(matchDay.draftAssignments) ? teamAssignmentInputSchema.array().parse(matchDay.draftAssignments) : undefined;
  const draftTrials = Array.isArray(matchDay.draftTrialPlayers) ? trialPlayersInputSchema.parse(matchDay.draftTrialPlayers) : undefined;
  const players = draftAssignments ? await prisma.player.findMany({ where: { id: { in: draftAssignments.map((row) => row.playerId) } } }) : [];
  return NextResponse.json({ ...matchDay,
    assignments: draftAssignments ? draftAssignments.map((row) => ({ ...row, id: `draft-${row.playerId}`, matchDayId: params.id, player: players.find((player) => player.id === row.playerId) })) : matchDay.assignments,
    trialPlayers: draftTrials ? draftTrials.map((row) => ({ ...row, matchDayId: params.id })) : matchDay.trialPlayers
  });
}

export async function PATCH(request: Request, { params: routeParams }: { params: Promise<{ id: string }> }) {
  const params = await routeParams;
  try {
  const body = matchDayUpdateSchema.parse(await request.json());
  const { assignments, trialPlayers, ...data } = body;
  const matchDay = await prisma.$transaction(async (tx) => {
    const current = await tx.matchDay.findUniqueOrThrow({ where: { id: params.id }, include: { assignments: true } });
    if (current.type !== "INTERNAL" && trialPlayers?.length) throw new Error("队外赛不支持试训身份");
    if (current.type === "INTERNAL" && assignments) {
      const allowedTeams = new Set<string>(getInternalTeams(normalizeInternalFormat(current.internalFormat)));
      if (assignments.some((assignment) => assignment.teamColor === "EXTERNAL" || !allowedTeams.has(assignment.teamColor))) {
        throw new Error("分队名单包含当前赛制不支持的颜色");
      }
    }
    if (trialPlayers) await assertTrialPlayerScope(tx, params.id, trialPlayers);
    const previousAssignments = Array.isArray(current.draftAssignments) ? teamAssignmentInputSchema.array().parse(current.draftAssignments) : current.assignments;
    if (body.participantCorrections) await assertParticipantCorrections(tx, body.participantCorrections, assignments ?? previousAssignments, current.type);
    if (assignments) for (const row of assignments) row.pointsEligible ??= previousAssignments.find((old) => old.playerId === row.playerId)?.pointsEligible ?? true;
    if (current.confirmedAt) {
      return tx.matchDay.update({ where: { id: params.id }, data: { ...data, parseStatus: "CONFIRMED", draftAssignments: assignments, draftTrialPlayers: trialPlayers }, include: { assignments: { include: { player: true } }, trialPlayers: true, season: true } });
    }
    if (trialPlayers) await replaceTrialPlayers(tx, params.id, trialPlayers);
    if (assignments) {
      await tx.teamAssignment.deleteMany({ where: { matchDayId: params.id } });
      if (assignments.length) await tx.teamAssignment.createMany({ data: assignments.map((assignment) => ({ matchDayId: params.id, ...assignment })), skipDuplicates: true });
    }

    return tx.matchDay.update({
      where: { id: params.id },
      data: { ...data, ...(trialPlayers ? { draftTrialPlayers: Prisma.DbNull } : {}) },
      include: {
        assignments: { include: { player: true } },
        trialPlayers: true,
        season: true
      }
    });
  });
  return NextResponse.json(matchDay);
  } catch (error) { return apiErrorResponse(error, "保存比赛日失败"); }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const versions = new URL(request.url).searchParams.getAll("version");
  const version = matchDayVersionSchema.safeParse(versions[0]);
  if (!version.success || versions.length > 1) {
    return NextResponse.json({ message: "比赛版本无效，请刷新列表" }, { status: 400 });
  }

  try {
    // Compare and delete atomically. Older API clients can still omit the version.
    const result = await prisma.matchDay.deleteMany({
      where: { id, updatedAt: version.data ? new Date(version.data) : undefined }
    });
    if (result.count) return NextResponse.json({ ok: true });
    if (version.data && await prisma.matchDay.findUnique({ where: { id }, select: { id: true } })) {
      return NextResponse.json({ message: "这场比赛已被更新，请核对最新内容后再删除" }, { status: 409 });
    }
    return NextResponse.json({ message: "比赛录入不存在或已被删除" }, { status: 404 });
  } catch {
    return NextResponse.json({ message: "删除比赛录入失败，请刷新后重试" }, { status: 500 });
  }
}
