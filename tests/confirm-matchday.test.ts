import { reversedSections } from "./support/section-rows";
import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import {
  confirmMatchDay,
  TeamRankingConfirmationRequired
} from "@/lib/server/confirm-matchday";
import { PlayerIdentityConflictError } from "@/lib/server/player-identities";

describe("confirmMatchDay identity preflight", () => {
  it("does not delete formal match data when a saved alias conflicts", async () => {
    const formalDeletes = {
      goalEvent: vi.fn(),
      playerMatchdayPoint: vi.fn(),
      teamMatchdayResult: vi.fn(),
      award: vi.fn(),
      internalGame: vi.fn()
    };
    const tx = {
      $queryRaw: vi.fn(),
      matchDay: {
        findUnique: vi.fn().mockResolvedValue({ id: "match-1", type: "EXTERNAL", assignments: [] })
      },
      player: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([{ id: "player-1", name: "甲", aliases: [] }])
          .mockResolvedValueOnce([
            { id: "player-1", name: "甲", status: "ACTIVE", aliases: [] },
            {
              id: "player-2",
              name: "乙",
              status: "ACTIVE",
              aliases: [{ alias: "共享名" }]
            }
          ])
      },
      goalEvent: { deleteMany: formalDeletes.goalEvent },
      playerMatchdayPoint: { deleteMany: formalDeletes.playerMatchdayPoint },
      teamMatchdayResult: { deleteMany: formalDeletes.teamMatchdayResult },
      award: { deleteMany: formalDeletes.award },
      internalGame: { deleteMany: formalDeletes.internalGame }
    };
    const prisma = {
      $transaction: vi.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx))
    } as unknown as PrismaClient;

    await expect(
      confirmMatchDay(prisma, {
        matchDayId: "match-1",
        parsedJson: {
          matchType: "external",
          events: [],
          awards: [],
          bonusPoints: [],
          uncertainItems: []
        },
        saveAliases: [
          { playerId: "player-1", rawName: "共享名", aliasType: "MANUAL" }
        ]
      })
    ).rejects.toMatchObject({
      status: 409,
      code: "PLAYER_ALIAS_CONFLICT",
      value: "共享名"
    } satisfies Partial<PlayerIdentityConflictError>);

    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "ReadCommitted" });
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.matchDay.findUnique.mock.invocationCallOrder[0]);
    expect(formalDeletes.goalEvent).not.toHaveBeenCalled();
    expect(formalDeletes.playerMatchdayPoint).not.toHaveBeenCalled();
    expect(formalDeletes.teamMatchdayResult).not.toHaveBeenCalled();
    expect(formalDeletes.award).not.toHaveBeenCalled();
    expect(formalDeletes.internalGame).not.toHaveBeenCalled();
  });
  it("does not start a transaction before unresolved team rankings are confirmed", async () => {
    const prisma = {
      $transaction: vi.fn()
    } as unknown as PrismaClient;

    await expect(
      confirmMatchDay(prisma, {
        matchDayId: "match-1",
        parsedJson: {
          matchType: "internal",
          games: [
            { sectionNo: 1, teamA: "white", teamB: "blue", scoreA: 0, scoreB: 0, events: [], rawText: "" },
            { sectionNo: 2, teamA: "white", teamB: "red", scoreA: 0, scoreB: 0, events: [], rawText: "" },
            { sectionNo: 3, teamA: "red", teamB: "blue", scoreA: 0, scoreB: 0, events: [], rawText: "" }
          ],
          awards: [],
          bonusPoints: [],
          uncertainItems: []
        }
      })
    ).rejects.toBeInstanceOf(TeamRankingConfirmationRequired);

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("writes a normal roster goal without an exception confirmation", async () => {
    const goalCreate = vi.fn().mockResolvedValue({ id: "goal-1" });
    const tx = {
      matchDay: {
        findUnique: vi.fn().mockResolvedValue({
          id: "match-1",
          rawText: "第一节 1:0 甲进球",
          type: "INTERNAL",
          assignments: [{ matchDayId: "match-1", playerId: "player-1", teamColor: "WHITE" }]
        }),
        update: vi.fn().mockResolvedValue({ id: "match-1" })
      },
      player: { findMany: vi.fn().mockResolvedValue([{ id: "player-1" }]) },
      goalEvent: { deleteMany: vi.fn(), createMany: goalCreate },
      playerMatchdayPoint: { deleteMany: vi.fn(), createMany: vi.fn() },
      teamMatchdayResult: { deleteMany: vi.fn(), createMany: vi.fn() },
      award: { deleteMany: vi.fn(), createMany: vi.fn() },
      internalGame: {
        deleteMany: vi.fn(),
        createManyAndReturn: vi.fn(reversedSections)
      },
      playerAlias: { create: vi.fn() },
      matchParseResult: { create: vi.fn() }
    };
    const prisma = {
      $transaction: vi.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx))
    } as unknown as PrismaClient;

    await confirmMatchDay(prisma, {
      matchDayId: "match-1",
      parsedJson: {
        matchType: "internal",
        games: [
          {
            sectionNo: 1,
            teamA: "white",
            teamB: "blue",
            scoreA: 1,
            scoreB: 0,
            rawText: "第一节 1:0 甲进球",
            events: [
              {
                type: "goal",
                team: "white",
                scorer: { rawName: "甲", playerId: "player-1", confidence: 1, candidates: [] },
                assist: null,
                count: 1,
                rawText: "甲进球",
                confidence: 1,
                needsReview: false
              }
            ]
          },
          { sectionNo: 2, teamA: "white", teamB: "red", scoreA: 0, scoreB: 0, events: [], rawText: "" },
          { sectionNo: 3, teamA: "red", teamB: "blue", scoreA: 0, scoreB: 0, events: [], rawText: "" }
        ],
        awards: [],
        bonusPoints: [],
        uncertainItems: []
      },
      manualTeamRanks: [
        { teamColor: "WHITE", rank: 1 },
        { teamColor: "RED", rank: 2 },
        { teamColor: "BLUE", rank: 3 }
      ]
    });

    expect(goalCreate).toHaveBeenCalledWith({
      data: [expect.objectContaining({ scorerId: "player-1", teamColor: "WHITE", internalGameId: "game-1" })]
    });
  });

  it("writes four-team manual rankings with 4/3/2/1 base points", async () => {
    const teamResultCreate = vi.fn().mockResolvedValue({ id: "result-1" });
    const playerPointCreate = vi.fn().mockResolvedValue({ id: "point-1" });
    const tx = {
      matchDay: {
        findUnique: vi.fn().mockResolvedValue({
          id: "match-1",
          rawText: "",
          type: "INTERNAL",
          internalFormat: "FOUR_TEAM",
          assignments: [
            { matchDayId: "match-1", playerId: "red-1", teamColor: "RED" },
            { matchDayId: "match-1", playerId: "green-1", teamColor: "GREEN" },
            { matchDayId: "match-1", playerId: "blue-1", teamColor: "BLUE" },
            { matchDayId: "match-1", playerId: "white-1", teamColor: "WHITE" }
          ],
          trialPlayers: []
        }),
        update: vi.fn().mockResolvedValue({ id: "match-1" })
      },
      goalEvent: { deleteMany: vi.fn(), createMany: vi.fn() },
      playerMatchdayPoint: { deleteMany: vi.fn(), createMany: playerPointCreate },
      teamMatchdayResult: { deleteMany: vi.fn(), createMany: teamResultCreate },
      award: { deleteMany: vi.fn(), createMany: vi.fn() },
      internalGame: {
        deleteMany: vi.fn(),
        createManyAndReturn: vi.fn(reversedSections)
      },
      matchParseResult: { create: vi.fn() }
    };
    const prisma = {
      $transaction: vi.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx))
    } as unknown as PrismaClient;

    await confirmMatchDay(prisma, {
      matchDayId: "match-1",
      parsedJson: {
        matchType: "internal",
        format: "FOUR_TEAM",
        games: [
          { sectionNo: 1, teamA: "red", teamB: "green", scoreA: 0, scoreB: 0, events: [], rawText: "" },
          { sectionNo: 2, teamA: "red", teamB: "blue", scoreA: 0, scoreB: 0, events: [], rawText: "" },
          { sectionNo: 3, teamA: "red", teamB: "white", scoreA: 0, scoreB: 0, events: [], rawText: "" },
          { sectionNo: 4, teamA: "green", teamB: "blue", scoreA: 0, scoreB: 0, events: [], rawText: "" },
          { sectionNo: 5, teamA: "green", teamB: "white", scoreA: 0, scoreB: 0, events: [], rawText: "" },
          { sectionNo: 6, teamA: "blue", teamB: "white", scoreA: 0, scoreB: 0, events: [], rawText: "" }
        ],
        awards: [],
        bonusPoints: [],
        uncertainItems: []
      },
      manualTeamRanks: [
        { teamColor: "WHITE", rank: 1 },
        { teamColor: "BLUE", rank: 2 },
        { teamColor: "GREEN", rank: 3 },
        { teamColor: "RED", rank: 4 }
      ]
    });

    expect(teamResultCreate).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({ teamColor: "WHITE", rank: 1, seasonPointsAwarded: 4 }),
        expect.objectContaining({ teamColor: "BLUE", rank: 2, seasonPointsAwarded: 3 }),
        expect.objectContaining({ teamColor: "GREEN", rank: 3, seasonPointsAwarded: 2 }),
        expect.objectContaining({ teamColor: "RED", rank: 4, seasonPointsAwarded: 1 })
      ])
    });
    expect(playerPointCreate).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({ playerId: "red-1", basePoints: 1, totalPoints: 1 }),
        expect.objectContaining({ playerId: "green-1", basePoints: 2, totalPoints: 2 }),
        expect.objectContaining({ playerId: "blue-1", basePoints: 3, totalPoints: 3 }),
        expect.objectContaining({ playerId: "white-1", basePoints: 4, totalPoints: 4 })
      ]),
      skipDuplicates: true
    });
  });

  it("rejects a cross-team assist before deleting confirmed data", async () => {
    const formalDeletes = {
      goalEvent: vi.fn(),
      playerMatchdayPoint: vi.fn(),
      teamMatchdayResult: vi.fn(),
      award: vi.fn(),
      internalGame: vi.fn()
    };
    const tx = {
      player: { findMany: vi.fn().mockResolvedValue([{ id: "scorer-1" }, { id: "assist-1" }]) },
      matchDay: {
        findUnique: vi.fn().mockResolvedValue({
          id: "match-1",
          type: "INTERNAL",
          assignments: [
            { matchDayId: "match-1", playerId: "scorer-1", teamColor: "WHITE" },
            { matchDayId: "match-1", playerId: "assist-1", teamColor: "RED" }
          ]
        })
      },
      goalEvent: { deleteMany: formalDeletes.goalEvent },
      playerMatchdayPoint: { deleteMany: formalDeletes.playerMatchdayPoint },
      teamMatchdayResult: { deleteMany: formalDeletes.teamMatchdayResult },
      award: { deleteMany: formalDeletes.award },
      internalGame: { deleteMany: formalDeletes.internalGame }
    };
    const prisma = {
      $transaction: vi.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx))
    } as unknown as PrismaClient;

    await expect(
      confirmMatchDay(prisma, {
        matchDayId: "match-1",
        parsedJson: {
          matchType: "internal",
          games: [
            {
              sectionNo: 1,
              teamA: "white",
              teamB: "blue",
              scoreA: 1,
              scoreB: 0,
              rawText: "第一节 1:0 乙助攻甲",
              events: [
                {
                  type: "goal",
                  team: "white",
                  scorer: { rawName: "甲", playerId: "scorer-1", confidence: 1, candidates: [] },
                  assist: { rawName: "乙", playerId: "assist-1", confidence: 1, candidates: [] },
                  count: 1,
                  rawText: "乙助攻甲",
                  confidence: 1,
                  needsReview: false
                }
              ]
            },
            { sectionNo: 2, teamA: "white", teamB: "red", scoreA: 0, scoreB: 0, events: [], rawText: "" },
            { sectionNo: 3, teamA: "red", teamB: "blue", scoreA: 0, scoreB: 0, events: [], rawText: "" }
          ],
          awards: [],
          bonusPoints: [],
          uncertainItems: []
        },
        manualTeamRanks: [
          { teamColor: "WHITE", rank: 1 },
          { teamColor: "RED", rank: 2 },
          { teamColor: "BLUE", rank: 3 }
        ]
      })
    ).rejects.toMatchObject({ code: "MATCH_EVENT_CONFIRMATION_REQUIRED" });

    expect(formalDeletes.goalEvent).not.toHaveBeenCalled();
    expect(formalDeletes.internalGame).not.toHaveBeenCalled();
  });

});
