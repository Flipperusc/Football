import { MatchInputError } from "@/lib/server/match-input-error";
import { lockMatchDay, nextMatchDayVersion } from "@/lib/server/matchday-version";
import { Prisma, type PrismaClient } from "@prisma/client";
import { parseResultSchema, type InternalParseResult, type ParseResult } from "@/lib/ai/schemas";
import { unusedParticipantCorrections } from "@/lib/ai/participant-corrections";
import { teamAssignmentInputSchema, trialPlayersInputSchema, participantCorrectionsSchema } from "@/lib/validations";
import { assertTrialPlayerScope, replaceTrialPlayers } from "@/lib/server/trial-players";
import { getAdminCredentials } from "@/lib/admin-auth";
import { inspectInternalEvents, type EventResolution, type TrialParticipant } from "@/lib/match-events";
import { createEventConfirmation, verifyEventConfirmation, EventConfirmationRequired, MatchDayChanged } from "@/lib/server/event-confirmation";
import { calculateTeamResults, allocatePlayerMatchdayPoints } from "@/lib/stats/calculate";
import { isBestDefenderAwardName } from "@/lib/stats/awards";
import {
  assertPlayerPayloadsAvailable,
  translatePlayerIdentityWriteError,
  type IdentityCandidate
} from "@/lib/server/player-identities";
import type { BonusPointInput, TeamColor } from "@/lib/stats/types";
import {
  getInternalPointsByRank,
  getInternalTeams,
  normalizeInternalFormat,
  type AiInternalTeam,
  type InternalFormat,
  type InternalTeamColor
} from "@/lib/internal-match";

type ManualTeamRank = {
  teamColor: InternalTeamColor;
  rank: number;
};

type ConfirmInput = {
  matchDayId: string;
  parsedJson: unknown;
  eventConfirmationToken?: string;
  matchDayVersion?: string;
  trialPlayers?: TrialParticipant[];
  teamAssignments?: {
    teamColor: TeamColor;
    playerId: string;
    role?: "PLAYER" | "GOALKEEPER";
    isCaptain?: boolean;
    pointsEligible?: boolean;
  }[];
  manualTeamRanks?: ManualTeamRank[];
  saveAliases?: {
    playerId: string;
    rawName: string;
    aliasType: "NICKNAME" | "TYPO" | "SHORT_NAME" | "MANUAL";
  }[];
};

export class TeamRankingConfirmationRequired extends Error {
  readonly status = 409;
  readonly code = "TEAM_RANKING_CONFIRMATION_REQUIRED";

  constructor(
    readonly teamResults: ReturnType<typeof calculateTeamResults>,
    readonly format: InternalFormat = "THREE_TEAM"
  ) {
    super(
      format === "FOUR_TEAM"
        ? "四队自动排名仍有并列，请人工确认第 1、2、3、4 名后再入库"
        : "三队自动排名仍有并列，请人工确认第 1、2、3 名后再入库"
    );
    this.name = "TeamRankingConfirmationRequired";
  }
}

const colorToDb = {
  red: "RED",
  green: "GREEN",
  blue: "BLUE",
  white: "WHITE",
  external: "EXTERNAL"
} as const;

function awardPointsForStorage(name: string, points: number) {
  return isBestDefenderAwardName(name) ? 0 : points;
}

function collectMissingPlayers(parsed: ParseResult) {
  const events = parsed.matchType === "internal" ? parsed.games.flatMap((game) => game.events) : parsed.events;
  return events
    .filter((event) => !(event.scorer.playerId || (parsed.matchType === "internal" && event.scorer.trialPlayerId)) || (event.assist && !(event.assist.playerId || (parsed.matchType === "internal" && event.assist.trialPlayerId))))
    .map((event) => event.rawText);
}

function applyManualTeamRanks(
  teamResults: ReturnType<typeof calculateTeamResults>,
  manualTeamRanks: ManualTeamRank[],
  format: InternalFormat
) {
  const expectedTeams = getInternalTeams(format);
  const rankByTeam = new Map(manualTeamRanks.map((row) => [row.teamColor, row.rank]));
  const ranks = manualTeamRanks.map((row) => row.rank);
  if (
    manualTeamRanks.length !== expectedTeams.length ||
    rankByTeam.size !== expectedTeams.length ||
    new Set(ranks).size !== expectedTeams.length ||
    ranks.some((rank) => rank < 1 || rank > expectedTeams.length) ||
    expectedTeams.some((team) => !rankByTeam.has(team))
  ) {
    throw new MatchInputError(
      format === "FOUR_TEAM"
        ? "人工排名必须完整包含红、绿、蓝、白四队，且第 1、2、3、4 名不能重复"
        : "人工排名必须完整包含红、蓝、白三队，且第 1、2、3 名不能重复"
    );
  }

  return teamResults
    .map((result) => {
      const rank = rankByTeam.get(result.teamColor as InternalTeamColor);
      if (!rank) throw new MatchInputError(`缺少 ${result.teamColor} 队的人工排名`);
      return {
        ...result,
        rank,
        seasonPointsAwarded: getInternalPointsByRank(format, rank),
        needsManualReview: false
      };
    })
    .sort((left, right) => (left.rank ?? 99) - (right.rank ?? 99));
}

async function writeInternalGoals(
  tx: Prisma.TransactionClient, matchDayId: string, parsed: InternalParseResult,
  sections: Prisma.InternalGameCreateManyInput[], resolutions: Map<string, EventResolution>
) {
  if (!sections.length) return;
  const games = await tx.internalGame.createManyAndReturn({
    data: sections, select: { id: true, sectionNo: true }
  });
  // PostgreSQL does not guarantee the order of INSERT ... RETURNING.
  const gameIds = new Map(games.map((game) => [game.sectionNo, game.id]));
  const goals: Prisma.GoalEventCreateManyInput[] = [];
  const confirmedAt = new Date();
  let confirmedBy: string | undefined;
  for (const [gameIndex, game] of parsed.games.entries()) {
    const internalGameId = gameIds.get(game.sectionNo);
    if (!internalGameId) throw new Error(`未能保存第 ${game.sectionNo} 节，请重新确认`);
    for (const [eventIndex, event] of game.events.entries()) {
      const resolution = resolutions.get(`${gameIndex}:${eventIndex}`);
      if (!resolution) throw new MatchInputError(`第 ${game.sectionNo} 节存在未确认的得分队伍`);
      event.team = resolution.teamColor.toLowerCase() as AiInternalTeam;
      event.needsTeamSelection = false;
      if (resolution.isException) confirmedBy ??= getAdminCredentials().username;
      goals.push({
        matchDayId, internalGameId, matchType: "INTERNAL",
        teamColor: resolution.teamColor,
        kind: event.type === "own_goal" ? "OWN_GOAL" : "NORMAL",
        scorerRosterTeam: resolution.scorerRosterTeam,
        assistRosterTeam: resolution.assistRosterTeam,
        scorerIsGuest: resolution.scorerIsGuest,
        assistIsGuest: resolution.assistIsGuest,
        exceptionConfirmedAt: resolution.isException ? confirmedAt : null,
        exceptionConfirmedBy: resolution.isException ? confirmedBy : null,
        scorerId: event.scorer.playerId,
        scorerTrialPlayerId: event.scorer.trialPlayerId ?? null,
        assistTrialPlayerId: event.assist?.trialPlayerId ?? null,
        assistPlayerId: event.assist?.playerId ?? null,
        count: event.count,
        rawText: event.rawText,
        needsReview: event.needsReview
      });
    }
  }
  if (goals.length) await tx.goalEvent.createMany({ data: goals });
}

function buildAwardRows(parsed: ParseResult, matchDayId: string) {
  return parsed.awards.flatMap((award) => {
    const points = awardPointsForStorage(award.name, award.points);
    return award.players.map((player) => ({
      matchDayId, name: award.name, playerId: player.playerId, points, rawText: award.rawText
    }));
  });
}

const confirmationDetails = {
  trialPlayers: true,
  assignments: { include: { player: true } },
  internalGames: true,
  goalEvents: true,
  teamResults: true,
  playerPoints: true,
  awards: true
} satisfies Prisma.MatchDayInclude;

type ConfirmedMatch = Prisma.MatchDayGetPayload<{ include: typeof confirmationDetails }>;
type Receipt = Pick<ConfirmedMatch, "id" | "updatedAt">;

export function confirmMatchDay(prisma: PrismaClient, input: ConfirmInput): Promise<ConfirmedMatch>;
export function confirmMatchDay(prisma: PrismaClient, input: ConfirmInput, mode: "full" | "minimal"): Promise<Receipt>;
export async function confirmMatchDay(prisma: PrismaClient, input: ConfirmInput, mode: "full" | "minimal" = "full") {
  const parsed = parseResultSchema.parse(input.parsedJson);
  if (parsed.awards.some((award) => award.players.some((person) => person.trialPlayerId)) || parsed.bonusPoints.some((bonus) => bonus.player.trialPlayerId)) throw new MatchInputError("试训球员不参与正式个人奖项或额外积分");
  const missingPlayers = collectMissingPlayers(parsed);
  if (missingPlayers.length > 0) {
    throw new MatchInputError(`仍有未匹配球员，不能确认入库：${missingPlayers.join("、")}`);
  }

  const awards = buildAwardRows(parsed, input.matchDayId);
  const typedGames =
    parsed.matchType === "internal"
      ? parsed.games.map((game) => ({
          matchDayId: input.matchDayId,
          sectionNo: game.sectionNo,
          teamA: colorToDb[game.teamA],
          teamB: colorToDb[game.teamB],
          scoreA: game.scoreA,
          scoreB: game.scoreB,
          rawText: game.rawText
        }))
      : [];
  const format = parsed.matchType === "internal" ? parsed.format : "THREE_TEAM";
  if (parsed.matchType === "internal") {
    const allowedTeams = new Set(getInternalTeams(format).map((team) => team.toLowerCase()));
    if (parsed.games.some((game) => !allowedTeams.has(game.teamA) || !allowedTeams.has(game.teamB))) {
      throw new MatchInputError("小节对阵包含当前队内赛制不支持的颜色");
    }
  }
  const calculatedTeamResults =
    parsed.matchType === "internal" ? calculateTeamResults(typedGames, format) : [];
  const needsManualRanking = calculatedTeamResults.some((result) => result.needsManualReview);
  if (parsed.matchType === "internal" && needsManualRanking && !input.manualTeamRanks && !parsed.games.some((game) => game.events.length)) {
    throw new TeamRankingConfirmationRequired(calculatedTeamResults, format);
  }
  const confirmedTeamResults =
    needsManualRanking && input.manualTeamRanks
      ? applyManualTeamRanks(calculatedTeamResults, input.manualTeamRanks, format)
      : calculatedTeamResults;

  const aliasesToSave = input.saveAliases ?? [];
  const writesIdentity = aliasesToSave.length > 0;
  return prisma.$transaction(async (tx) => {
    if (writesIdentity) await lockMatchDay(tx, input.matchDayId);
    const matchDay = await tx.matchDay.findUnique({
      where: { id: input.matchDayId },
      include: { assignments: true, trialPlayers: true }
    });
    if (!matchDay) throw new MatchInputError("比赛日不存在");
    if (input.matchDayVersion && matchDay.updatedAt.getTime() !== Date.parse(input.matchDayVersion)) throw new MatchDayChanged();
    if (matchDay.type.toLowerCase() !== parsed.matchType) throw new MatchInputError("比赛类型与确认内容不一致");
    if (parsed.matchType === "internal" && normalizeInternalFormat(matchDay.internalFormat) !== parsed.format) {
      throw new MatchInputError("队内赛制与确认内容不一致，请重新加载比赛");
    }

    const requestedAssignments = input.teamAssignments ?? (Array.isArray(matchDay.draftAssignments) ? teamAssignmentInputSchema.array().parse(matchDay.draftAssignments) : undefined);
    const requestedTrials = input.trialPlayers ?? (Array.isArray(matchDay.draftTrialPlayers) ? trialPlayersInputSchema.parse(matchDay.draftTrialPlayers) : undefined);
    const trialPlayers = requestedTrials === undefined ? matchDay.trialPlayers ?? [] : trialPlayersInputSchema.parse(requestedTrials);
    if (parsed.matchType === "external" && trialPlayers.length) throw new MatchInputError("队外赛不支持试训身份");
    if (requestedTrials) await assertTrialPlayerScope(tx, input.matchDayId, trialPlayers);
    const events = parsed.matchType === "internal" ? parsed.games.flatMap((game) => game.events) : parsed.events;
    const formalIds = [...new Set(events.flatMap((event) => [event.scorer.playerId, event.assist?.playerId]).filter((id): id is string => Boolean(id)))];
    if (formalIds.length) {
      const existingPlayers = await tx.player.findMany({ where: { id: { in: formalIds } }, select: { id: true } });
      const existingIds = new Set(existingPlayers.map((player) => player.id));
      if (formalIds.some((id) => !existingIds.has(id))) throw new MatchInputError("事件中的正式球员不存在，请重新加载后匹配球员");
    }
    const aliasesByOwner = new Map<string, string[]>();
    for (const { playerId, rawName } of aliasesToSave) {
      const names = aliasesByOwner.get(playerId);
      if (names) names.push(rawName);
      else aliasesByOwner.set(playerId, [rawName]);
    }
    const aliasOwnerIds = [...aliasesByOwner.keys()];
    const aliasOwners = aliasOwnerIds.length
      ? await tx.player.findMany({
          where: { id: { in: aliasOwnerIds } },
          select: { id: true, name: true, aliases: { select: { alias: true } } }
        })
      : [];
    const aliasOwnerNameById = new Map(aliasOwners.map((player) => [player.id, player.name]));
    const existingAliasesByOwnerId = new Map(
      aliasOwners.map((player) => [
        player.id,
        new Set(player.aliases.map((alias) => alias.alias))
      ])
    );
    const missingAliasOwner = aliasOwnerIds.find((playerId) => !aliasOwnerNameById.has(playerId));
    if (missingAliasOwner) {
      throw new MatchInputError(`保存别名的球员不存在：${missingAliasOwner}`);
    }
    if (aliasesToSave.length > 0) {
      await assertPlayerPayloadsAvailable(
        tx,
        aliasOwnerIds.map((playerId) => ({
          ownerId: playerId,
          name: aliasOwnerNameById.get(playerId)!,
          aliases: aliasesByOwner.get(playerId)!
        })),
        { allowExistingAliasForSameOwner: true }
      );
    }

    const activeAssignments = (requestedAssignments ?? matchDay.assignments).map(({ playerId, teamColor }) => ({
      matchDayId: input.matchDayId, teamColor, playerId, pointsEligible: true
    }));

    if (parsed.matchType === "internal") {
      const allowedTeams = new Set<string>(getInternalTeams(format));
      if (activeAssignments.some((assignment) => !allowedTeams.has(assignment.teamColor))) {
        throw new MatchInputError("分队名单包含当前队内赛制不支持的颜色");
      }
    }

    if (parsed.matchType === "internal" && !activeAssignments.length) {
      throw new MatchInputError(
        "队内赛缺少分队名单，无法分配排名积分。请先返回录入页填写各队球员。"
      );
    }

    const resolutionByKey = new Map<string, EventResolution>();
    if (parsed.matchType === "internal") {
      const inspection = inspectInternalEvents(parsed, activeAssignments, trialPlayers);
      if (inspection.issues.length) throw new MatchInputError(inspection.issues.join("；"));
      const context = { matchDayId: input.matchDayId, updatedAt: matchDay.updatedAt, parsed, assignments: activeAssignments, trialPlayers };
      if (inspection.exceptions.length || trialPlayers.length || (requestedTrials && (matchDay.trialPlayers ?? []).length) || input.eventConfirmationToken) {
        const complete = inspection.exceptions.every((exception) => exception.team);
        if (!complete || !verifyEventConfirmation(input.eventConfirmationToken, context)) {
          throw new EventConfirmationRequired(inspection.exceptions, complete ? createEventConfirmation(context) : undefined);
        }
      }
      if (needsManualRanking && !input.manualTeamRanks) throw new TeamRankingConfirmationRequired(calculatedTeamResults, format);
      for (const resolution of inspection.resolutions) resolutionByKey.set(resolution.key, resolution);
    }

    await tx.goalEvent.deleteMany({ where: { matchDayId: input.matchDayId } });
    await tx.playerMatchdayPoint.deleteMany({ where: { matchDayId: input.matchDayId } });
    await tx.teamMatchdayResult.deleteMany({ where: { matchDayId: input.matchDayId } });
    await tx.award.deleteMany({ where: { matchDayId: input.matchDayId } });
    await tx.internalGame.deleteMany({ where: { matchDayId: input.matchDayId } });

    if (requestedTrials) await replaceTrialPlayers(tx, input.matchDayId, trialPlayers);

    if (requestedAssignments) {
      await tx.teamAssignment.deleteMany({ where: { matchDayId: input.matchDayId } });
      if (requestedAssignments.length > 0) {
        await tx.teamAssignment.createMany({
          data: requestedAssignments.map((assignment) => ({
            matchDayId: input.matchDayId,
            teamColor: assignment.teamColor,
            playerId: assignment.playerId,
            role: assignment.role ?? "PLAYER",
            isCaptain: assignment.isCaptain ?? false,
            pointsEligible: true
          })),
          skipDuplicates: true
        });
      }
    }

    for (const alias of aliasesToSave) {
      if (existingAliasesByOwnerId.get(alias.playerId)?.has(alias.rawName)) continue;
      const candidate: IdentityCandidate = {
        ownerId: alias.playerId,
        ownerName: aliasOwnerNameById.get(alias.playerId)!,
        value: alias.rawName,
        kind: "ALIAS"
      };
      await tx.playerAlias
        .create({
          data: {
            playerId: alias.playerId,
            alias: alias.rawName,
            aliasType: alias.aliasType
          }
        })
        .catch((error) => translatePlayerIdentityWriteError(error, [candidate]));
    }

    if (parsed.matchType === "internal") {
      await writeInternalGoals(tx, input.matchDayId, parsed, typedGames, resolutionByKey);
      const teamResults = confirmedTeamResults;
      await tx.teamMatchdayResult.createMany({
        data: teamResults.map((result) => ({
          matchDayId: input.matchDayId,
          teamColor: result.teamColor,
          matchPoints: result.matchPoints,
          goalsFor: result.goalsFor,
          goalsAgainst: result.goalsAgainst,
          goalDifference: result.goalDifference,
          rank: result.rank,
          seasonPointsAwarded: result.seasonPointsAwarded,
          needsManualReview: result.needsManualReview
        }))
      });

      const textBonusPoints: BonusPointInput[] = parsed.bonusPoints
        .filter((bonus) => bonus.player.playerId)
        .map((bonus) => ({
          playerId: bonus.player.playerId!,
          points: bonus.points,
          reason: bonus.reason
        }));
      const awardBonusPoints: BonusPointInput[] = awards.flatMap((award) =>
        award.playerId && award.points !== 0
          ? [{ playerId: award.playerId, points: award.points, reason: award.name }]
          : []
      );
      const bonusPoints = [...textBonusPoints, ...awardBonusPoints];
      const firstReason = new Map<string, BonusPointInput["reason"]>();
      for (const bonus of bonusPoints) {
        if (!firstReason.has(bonus.playerId)) firstReason.set(bonus.playerId, bonus.reason);
      }
      const playerPoints = allocatePlayerMatchdayPoints({
        teamResults,
        assignments: activeAssignments,
        bonusPoints
      });
      if (playerPoints.length > 0) {
        await tx.playerMatchdayPoint.createMany({
          data: playerPoints.map((point) => ({
            matchDayId: input.matchDayId,
            playerId: point.playerId,
            basePoints: point.basePoints,
            bonusPoints: point.bonusPoints,
            totalPoints: point.totalPoints,
            reason: firstReason.get(point.playerId)
          })),
          skipDuplicates: true
        });
      }
    } else {
      const goals: Prisma.GoalEventCreateManyInput[] = parsed.events.map((event) => ({
        matchDayId: input.matchDayId,
        matchType: "EXTERNAL",
        teamColor: "EXTERNAL",
        scorerId: event.scorer.playerId,
        assistPlayerId: event.assist?.playerId ?? null,
        count: event.count,
        rawText: event.rawText,
        needsReview: event.needsReview
      }));
      if (goals.length) await tx.goalEvent.createMany({ data: goals });
    }
    if (awards.length) await tx.award.createMany({ data: awards });

    await tx.matchParseResult.create({
      select: { id: true },
      data: {
        matchDayId: input.matchDayId,
        rawText: matchDay.rawText ?? "",
        parsedJson: parsed,
        modelName: "manual-confirmation",
        status: "SUCCESS"
      }
    });

    const write = {
      where: { id: input.matchDayId },
      data: {
        parseStatus: "CONFIRMED",
        participantCorrections: unusedParticipantCorrections(parsed, Array.isArray(matchDay.participantCorrections) ? participantCorrectionsSchema.parse(matchDay.participantCorrections) : []),
        draftAssignments: Prisma.DbNull,
        draftTrialPlayers: Prisma.DbNull,
        updatedAt: matchDay.updatedAt && nextMatchDayVersion(matchDay.updatedAt),
        confirmedAt: new Date()
      }
    } satisfies Prisma.MatchDayUpdateArgs;
    return mode === "minimal"
      ? tx.matchDay.update({ ...write, select: { id: true, updatedAt: true } })
      : tx.matchDay.update({ ...write, include: confirmationDetails });
  }, { isolationLevel: writesIdentity ? "ReadCommitted" : "Serializable" });
}
