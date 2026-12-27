import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { confirmMatchDay } from "../lib/server/confirm-matchday";

const db = new PrismaClient({ datasources: { db: { url: process.env.E2E_DATABASE_URL } } });
test.afterAll(() => db.$disconnect());

test("save match aliases atomically, reject concurrent edits and retain confirmed data on failure", async () => {
  const suffix = randomUUID();
  const season = await db.season.create({ data: {
    name: "别名核验" + suffix, startDate: new Date("2026-12-01"), endDate: new Date("2027-01-01")
  } });
  const name = "正式球员" + suffix;
  try {
    const player = await db.player.create({ data: { name } });
    const match = await db.matchDay.create({ data: {
      type: "EXTERNAL", seasonId: season.id, date: new Date("2026-12-15"),
      assignments: { create: { playerId: player.id, teamColor: "EXTERNAL" } }
    } });
    const makeInput = (version: Date, alias: string) => ({
      matchDayId: match.id, matchDayVersion: version.toISOString(),
      parsedJson: { matchType: "external", events: [{
        type: "goal", scorer: { playerId: player.id, rawName: alias, confidence: 1 }, rawText: "进球"
      }] },
      saveAliases: [{ playerId: player.id, rawName: alias, aliasType: "NICKNAME" as const }]
    });
    const getAliases = async () => (await db.playerAlias.findMany({
      where: { playerId: player.id }, orderBy: { alias: "asc" }
    })).map((row) => row.alias);
    const firstAlias = "简称" + suffix;
    const first = await confirmMatchDay(db, makeInput(match.updatedAt, firstAlias));
    expect(await getAliases()).toEqual([firstAlias]);
    expect(first.goalEvents).toHaveLength(1);
    const same = await confirmMatchDay(db, makeInput(first.updatedAt, firstAlias));
    expect(await getAliases()).toEqual([firstAlias]);
    const interrupted = db.$extends({
      query: { matchParseResult: {
        async create({ args, query }) {
          await query(args);
          throw new Error("模拟别名入库后中断");
        }
      } }
    });
    await expect(confirmMatchDay(interrupted as unknown as PrismaClient, makeInput(same.updatedAt, "回滚" + suffix)))
      .rejects.toThrow("模拟别名入库后中断");
    expect(await getAliases()).toEqual([firstAlias]);
    const previous = await db.matchDay.findUniqueOrThrow({ where: { id: match.id }, include: { goalEvents: true } });
    expect(previous.updatedAt).toEqual(same.updatedAt);
    expect(previous.goalEvents).toEqual(same.goalEvents);

    // Two editors submit different aliases for the same version. Only one can win.
    const results = await Promise.allSettled(["甲", "乙"].map((key) =>
      confirmMatchDay(db, makeInput(same.updatedAt, key + suffix))));
    expect(results.filter((row) => row.status === "fulfilled")).toHaveLength(1);
    expect(results.find((row) => row.status === "rejected")).toMatchObject({
      status: "rejected", reason: { code: "MATCH_DAY_CHANGED" }
    });
    expect(await getAliases()).toHaveLength(2);
    expect(await db.goalEvent.count({ where: { matchDayId: match.id } })).toBe(1);
  } finally {
    await db.season.delete({ where: { id: season.id } });
    await db.player.deleteMany({ where: { name } });
  }
});
