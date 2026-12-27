import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { importPlayers } from "../lib/server/player-import";
import { playerBulkCreateSchema } from "../lib/validations";

const db = new PrismaClient({
  datasources: { db: { url: process.env.E2E_DATABASE_URL } },
  log: [{ emit: "event", level: "query" }]
});
test.afterAll(() => db.$disconnect());

test("import a roster with aliases in input order, and skip repeats without duplicating data", async () => {
  const prefix = "名单回归" + randomUUID();
  const players = Array.from({ length: 40 }, (_, i) => ({
    name: prefix + "球员" + i, jerseyNumber: i + 1,
    aliases: [{ alias: prefix + "昵称" + i, aliasType: "NICKNAME" }, { alias: prefix + "简称" + i }]
  }));
  const body = playerBulkCreateSchema.parse({ players });
  const where = { name: { startsWith: prefix } };
  try {
    await db.player.count();
    const totals = { select: 0, insert: 0 };
    db.$on("query", ({ query }) => {
      if (/^SELECT .*"(?:Player|PlayerAlias)"/.test(query)) totals.select++;
      if (/^INSERT INTO "(?:public"\.")?(?:Player|PlayerAlias)"/.test(query)) totals.insert++;
    });
    const { created, skipped } = await importPlayers(db, body);
    console.log("Prisma statements for 40 new players and 80 aliases", JSON.stringify(totals));
    expect(created.map((p) => p.name)).toEqual(players.map((p) => p.name));
    expect(skipped).toHaveLength(0);
    created.forEach((player, i) => {
      expect(player.jerseyNumber).toBe(i + 1);
      expect(player.aliases).toHaveLength(2);
      for (const expected of players[i].aliases) {
        expect(player.aliases).toContainEqual(expect.objectContaining({
          alias: expected.alias, playerId: player.id, aliasType: expected.aliasType ?? "MANUAL"
        }));
      }
    });
    const again = await importPlayers(db, body);
    expect(again.created).toHaveLength(0);
    expect(again.skipped).toHaveLength(players.length);
    expect(await db.player.count({ where })).toBe(players.length);
    expect(await db.playerAlias.count({ where: { player: where } })).toBe(players.length * 2);
  } finally {
    await db.player.deleteMany({ where });
  }
});
