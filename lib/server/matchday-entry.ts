import { prisma } from "@/lib/prisma";
import { teamAssignmentInputSchema, trialPlayersInputSchema } from "@/lib/validations";

export const matchDayReceipt = { id: true, updatedAt: true } as const;
export const matchDayRelations = {
  assignments: { include: { player: true } },
  trialPlayers: true,
  season: true
} as const;

// Two writes can fall in the same millisecond. A receipt must identify one write.
export function nextMatchDayVersion(previous: Date) {
  return new Date(Math.max(Date.now(), previous.getTime() + 1));
}

export function readMatchDraft(day: { draftAssignments: unknown; draftTrialPlayers: unknown }) {
  return {
    assignments: Array.isArray(day.draftAssignments)
      ? teamAssignmentInputSchema.array().parse(day.draftAssignments) : undefined,
    trialPlayers: Array.isArray(day.draftTrialPlayers)
      ? trialPlayersInputSchema.parse(day.draftTrialPlayers) : undefined
  };
}

// The editors already have a player directory. Only the confirmation page
// needs the most recent parse, and neither editor needs published events.
export async function getEditorMatchDay(id: string, confirm: boolean) {
  const match = await prisma.matchDay.findUnique({
    where: { id },
    select: {
      ...matchDayReceipt, seasonId: true, date: true, type: true, internalFormat: true,
      rawText: true, parseStatus: true, participantCorrections: true,
      draftAssignments: true, draftTrialPlayers: true,
      trialPlayers: { select: { id: true, name: true, confirmed: true } },
      assignments: { select: {
        id: true, teamColor: true, playerId: true, role: true, isCaptain: true, pointsEligible: true
      } },
      parseResults: confirm && {
        orderBy: { createdAt: "desc" }, take: 1,
        select: { id: true, parsedJson: true, status: true, modelName: true, createdAt: true }
      }
    }
  });
  if (!match) return null;
  const { draftAssignments, draftTrialPlayers, assignments, trialPlayers, parseResults, ...other } = match;
  const draft = readMatchDraft({ draftAssignments, draftTrialPlayers });
  // A newly saved draft may still have old results in its history.
  const canConfirm = (match.parseStatus === "PARSED" || match.parseStatus === "CONFIRMED")
    && parseResults?.[0]?.status !== "FAILED";
  return {
    ...other,
    assignments: draft.assignments?.map((row) => ({ ...row, id: `draft-${row.playerId}` })) ?? assignments,
    trialPlayers: draft.trialPlayers ?? trialPlayers,
    ...(confirm && { parseResults: canConfirm ? parseResults : [] })
  };
}
