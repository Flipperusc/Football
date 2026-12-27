import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { confirmMatchDay } from "../lib/server/confirm-matchday";

const db = new PrismaClient({
  datasources: { db: { url: process.env.E2E_DATABASE_URL } },
  log: [{ emit: "event", level: "query" }]
});
test.afterAll(() => db.$disconnect());

test("batch writes map every goal to its section and roll back failed re-confirmation", async () => {
  const suffix = randomUUID().slice(0, 6);
  const season = await db.season.create({
    data: { name: "批量入库 " + suffix, startDate: new Date("2026-10-01"), endDate: new Date("2027-01-01") }
  });
  const ids = ["red", "white", "blue"].map((team) => team + suffix);
  try {
    await db.player.createMany({ data: ids.map((id) => ({ id, name: id })) });
    const match = await db.matchDay.create({ data: {
      seasonId: season.id, date: new Date("2026-12-12"), type: "INTERNAL",
      assignments: { create: [
        { playerId: ids[0], teamColor: "RED" }, { playerId: ids[1], teamColor: "WHITE" },
        { playerId: ids[2], teamColor: "BLUE" }
      ] }
    } });
    const names = ["red", "white", "blue"];
    const player = (index: number) => ({ playerId: ids[index], rawName: names[index], confidence: 1 });
    const games = [[1, 2], [0, 1], [0, 2], [1, 2], [0, 1], [0, 2]].map(([a, b], index) => ({
      sectionNo: index + 1, teamA: names[a], teamB: names[b], scoreA: 2, scoreB: 0, rawText: "",
      events: [1, 2].map((n) => ({
        type: "goal", team: names[a], scorer: player(a), rawText: `第${index + 1}节第${n}球`
      }))
    }));
    const awards = [
      { name: "最佳后卫", points: 9, players: [player(0), player(1)], rawText: "" },
      { name: "最佳球员", points: 2, players: [player(0)], rawText: "" }
    ];
    const input = { matchDayId: match.id, parsedJson: { matchType: "internal", games, awards } };
    const writes: Record<string, number> = {};
    db.$on("query", ({ query }) => {
      const table = query.match(/INSERT INTO "(?:public"\.")?(InternalGame|GoalEvent|Award)"/)?.[1];
      if (table) writes[table] = (writes[table] ?? 0) + 1;
    });
    const first = await confirmMatchDay(db, input);
    console.log("INSERT statements for 6 sections, 12 goals and 3 awards", JSON.stringify(writes));
    expect(first.internalGames).toHaveLength(6);
    expect(first.goalEvents).toHaveLength(12);
    expect(first.awards).toHaveLength(3);
    expect(first.awards.filter((award) => award.name === "最佳后卫").map((award) => award.points)).toEqual([0, 0]);
    for (const game of first.internalGames) {
      const goals = first.goalEvents.filter((event) => event.internalGameId === game.id);
      expect(goals).toHaveLength(2);
      expect(goals.every((goal) => goal.rawText?.startsWith(`第${game.sectionNo}节`))).toBeTruthy();
    }

    const stored = () => db.matchDay.findUniqueOrThrow({
      where: { id: match.id },
      include: {
        internalGames: { orderBy: { sectionNo: "asc" } }, goalEvents: { orderBy: { id: "asc" } },
        awards: { orderBy: { id: "asc" } }, playerPoints: { orderBy: { id: "asc" } },
        teamResults: { orderBy: { id: "asc" } }, parseResults: { orderBy: { id: "asc" } }
      }
    });
    const before = await stored();
    const interrupted = db.$extends({
      query: { matchParseResult: {
        async create({ args, query }) {
          await query(args);
          throw new Error("模拟最终写入中断");
        }
      } }
    });
    await expect(confirmMatchDay(interrupted as unknown as PrismaClient, input)).rejects.toThrow("模拟最终写入中断");
    expect(await stored()).toEqual(before);
    const revised = await confirmMatchDay(db, { ...input, parsedJson: { ...input.parsedJson, awards: [] } });
    expect(revised.goalEvents).toHaveLength(12);
    expect(revised.awards).toHaveLength(0);
    expect(revised.internalGames).toHaveLength(6);
    // The failed write also ran all INSERTs before its transaction was rolled back.
    expect(writes).toEqual({ InternalGame: 3, GoalEvent: 3, Award: 2 });

    const external = await db.matchDay.create({ data: {
      seasonId: season.id, date: new Date("2026-12-13"), type: "EXTERNAL",
      assignments: { create: ids.map((playerId) => ({ playerId, teamColor: "EXTERNAL" })) }
    } });
    const receipt = await confirmMatchDay(db, {
      matchDayId: external.id,
      parsedJson: {
        matchType: "external", awards,
        events: ids.map((_, index) => ({
          type: "goal", scorer: player(index), assist: player((index + 1) % ids.length), rawText: "配合进球"
        }))
      }
    }, "minimal");
    expect(Object.keys(receipt).sort()).toEqual(["id", "updatedAt"]);
    const where = { matchDayId: external.id };
    expect(await db.goalEvent.count({ where: { ...where, matchType: "EXTERNAL", internalGameId: null } })).toBe(3);
    expect(await db.award.count({ where })).toBe(3);
    expect(await db.playerMatchdayPoint.count({ where })).toBe(0);
    expect(await db.teamMatchdayResult.count({ where })).toBe(0);
    expect(writes).toEqual({ InternalGame: 3, GoalEvent: 4, Award: 3 });
  } finally {
    await db.season.delete({ where: { id: season.id } });
    await db.player.deleteMany({ where: { id: { in: ids } } });
  }
});
