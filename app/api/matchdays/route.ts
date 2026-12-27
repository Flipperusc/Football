import { assertParticipantCorrections } from "@/lib/server/participant-corrections";
import { apiErrorResponse } from "@/lib/server/api-error";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { matchDayCreateSchema } from "@/lib/validations";
import { matchRosterError } from "@/lib/matchday-roster";
import { matchDayReceipt, matchDayRelations } from "@/lib/server/matchday-entry";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const seasonId = url.searchParams.get("seasonId") ?? undefined;
  const type = url.searchParams.get("type") as "INTERNAL" | "EXTERNAL" | null;
  const matchDays = await prisma.matchDay.findMany({
    where: {
      seasonId,
      type: type ?? undefined
    },
    include: {
      trialPlayers: true,
      season: true,
      assignments: { include: { player: true } },
      teamResults: true,
      _count: { select: { goalEvents: true } }
    },
    orderBy: { date: "desc" }
  });
  return NextResponse.json(matchDays);
}

export async function POST(request: Request) {
  try {
    const body = matchDayCreateSchema.parse(await request.json());
    const issue = matchRosterError(body);
    if (issue) return NextResponse.json({ message: issue }, { status: 400 });
    const { assignments, trialPlayers, ...fields } = body;
    await assertParticipantCorrections(prisma, fields.participantCorrections);
    const data = {
      ...fields,
      trialPlayers: { create: trialPlayers },
      assignments: assignments.length ? { create: assignments } : undefined
    };
    const compact = new URL(request.url).searchParams.get("view") === "entry";
    const matchDay = compact
      ? await prisma.matchDay.create({ data, select: matchDayReceipt })
      : await prisma.matchDay.create({ data, include: matchDayRelations });
    return NextResponse.json(matchDay, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error, "创建比赛日失败");
  }
}
