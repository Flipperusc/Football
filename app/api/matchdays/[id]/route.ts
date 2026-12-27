import { assertParticipantCorrections } from "@/lib/server/participant-corrections";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { matchDayUpdateSchema, recordVersionSchema } from "@/lib/validations";
import { assertTrialPlayerScope, replaceTrialPlayers } from "@/lib/server/trial-players";
import { apiErrorResponse } from "@/lib/server/api-error";
import { normalizeInternalFormat } from "@/lib/internal-match";
import { matchRosterError } from "@/lib/matchday-roster";
import { MatchDayChanged } from "@/lib/server/event-confirmation";
import {
  getEditorMatchDay, matchDayReceipt, matchDayRelations, readMatchDraft
} from "@/lib/server/matchday-entry";
import { nextMatchDayVersion } from "@/lib/server/matchday-version";

type Context = { params: Promise<{ id: string }> };

function notFound() {
  return NextResponse.json({ message: "比赛录入不存在或已被删除" }, { status: 404 });
}

export async function GET(request: Request, { params }: Context) {
  const { id } = await params;
  const view = new URL(request.url).searchParams.get("view");
  if (view === "entry" || view === "confirm") {
    const data = await getEditorMatchDay(id, view === "confirm");
    return data ? NextResponse.json(data) : notFound();
  }
  const matchDay = await prisma.matchDay.findUnique({
    where: { id },
    include: {
      ...matchDayRelations,
      internalGames: { include: { goals: true }, orderBy: { sectionNo: "asc" } },
      goalEvents: { include: { scorer: true, assistPlayer: true, scorerTrialPlayer: true, assistTrialPlayer: true } },
      teamResults: true, playerPoints: true, awards: true,
      parseResults: { orderBy: { createdAt: "desc" }, take: 5 }
    }
  });
  if (!matchDay) return notFound();
  const draft = readMatchDraft(matchDay);
  const players = draft.assignments?.length
    ? await prisma.player.findMany({ where: { id: { in: draft.assignments.map((row) => row.playerId) } } }) : [];
  const byId = new Map(players.map((player) => [player.id, player]));
  return NextResponse.json({
    ...matchDay,
    assignments: draft.assignments?.map((row) => ({
      ...row, id: `draft-${row.playerId}`, matchDayId: id, player: byId.get(row.playerId)
    })) ?? matchDay.assignments,
    trialPlayers: draft.trialPlayers?.map((row) => ({ ...row, matchDayId: id })) ?? matchDay.trialPlayers
  });
}

export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  const compact = new URL(request.url).searchParams.get("view") === "entry";
  try {
    const { assignments, trialPlayers, matchDayVersion, ...fields } = matchDayUpdateSchema.parse(await request.json());
    return await prisma.$transaction(async (tx) => {
      const current = await tx.matchDay.findUniqueOrThrow({
        where: { id }, select: { type: true, internalFormat: true, confirmedAt: true, updatedAt: true }
      });
      if (matchDayVersion && current.updatedAt.getTime() !== Date.parse(matchDayVersion)) throw new MatchDayChanged();
      const issue = matchRosterError({
        type: current.type, internalFormat: normalizeInternalFormat(current.internalFormat), assignments, trialPlayers
      });
      if (issue) return NextResponse.json({ message: issue }, { status: 400 });
      if (trialPlayers) await assertTrialPlayerScope(tx, id, trialPlayers);
      if (fields.participantCorrections) await assertParticipantCorrections(tx, fields.participantCorrections);

      // Lock the parent by version before changing any child rows. Editing a
      // published match retains its official lineup until manual confirmation.
      const receipt = await tx.matchDay.update({
        where: { id, updatedAt: current.updatedAt },
        data: {
          ...fields,
          ...(current.updatedAt && { updatedAt: nextMatchDayVersion(current.updatedAt) }),
          ...(current.confirmedAt
            ? { parseStatus: "CONFIRMED", draftAssignments: assignments, draftTrialPlayers: trialPlayers }
            : trialPlayers ? { draftTrialPlayers: Prisma.DbNull } : {})
        },
        select: matchDayReceipt
      });
      if (!current.confirmedAt) {
        if (trialPlayers) await replaceTrialPlayers(tx, id, trialPlayers);
        if (assignments) {
          await tx.teamAssignment.deleteMany({ where: { matchDayId: id } });
          if (assignments.length) {
            await tx.teamAssignment.createMany({ data: assignments.map((row) => ({ matchDayId: id, ...row })) });
          }
        }
      }
      const result = compact ? receipt : await tx.matchDay.findUniqueOrThrow({ where: { id }, include: matchDayRelations });
      return NextResponse.json(result);
    });
  } catch (error) {
    if (error instanceof MatchDayChanged ||
        (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025")) {
      return NextResponse.json({
        code: "MATCH_DAY_CHANGED", message: "比赛已更新或删除，本次修改未保存，请核对最新内容"
      }, { status: 409 });
    }
    return apiErrorResponse(error, "保存比赛日失败");
  }
}

export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  const versions = new URL(request.url).searchParams.getAll("version");
  const version = recordVersionSchema.safeParse(versions[0]);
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
