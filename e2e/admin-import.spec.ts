import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { importPlayers } from "../lib/server/player-import";
import { playerBulkCreateSchema } from "../lib/validations";
import { signInAdmin } from "./support/admin";

const db = new PrismaClient({
  datasources: { db: { url: process.env.E2E_DATABASE_URL } },
  log: [{ emit: "event", level: "query" }]
});
test.afterAll(() => db.$disconnect());

test("review duplicate names, prevent imports from stale text and explain a late skip", async ({ page }, info) => {
  const prefix = "名单" + randomUUID().slice(0, 5);
  const [existing, first, second, third] = ["甲", "乙", "丙", "丁"].map((name) => prefix + name);
  const where = { name: { startsWith: prefix } };
  const text = [existing, first, second, third].join("\n");
  try {
    await db.player.create({ data: { name: existing, status: "INACTIVE" } });
    await signInAdmin(page);
    await page.goto("/players");
    await page.getByRole("button", { name: "批量录入" }).click();
    const dialog = page.getByRole("dialog", { name: "批量录入球员" });
    const source = dialog.getByLabel("球员名单", { exact: true });
    const submit = dialog.getByRole("button", { name: "导入新球员" });
    await source.fill(text);
    await dialog.getByRole("button", { name: "一键识别球员名单" }).click();
    await expect(dialog.getByText("3 名待导入")).toBeVisible();
    await expect(dialog.getByText("已存在")).toHaveCount(1);
    const thirdRow = dialog.getByLabel("第 3 行球员姓名");
    await thirdRow.fill(first);
    await expect(dialog.getByText("名单中重复")).toHaveCount(1);
    await expect(dialog.getByText("2 名待导入")).toBeVisible();
    await source.fill(text + "\n改过的名单");
    await expect(submit).toBeDisabled();
    await expect(thirdRow).toBeDisabled();
    await dialog.getByRole("button", { name: "恢复原名单" }).click();
    await expect(source).toHaveValue(text);
    await expect(thirdRow).toHaveValue(first);
    await expect(page.locator(".ant-message-notice")).toHaveCount(0);
    for (const width of [1366, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await expect.poll(() => dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      await expect(submit).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath("import-" + width + ".png"), animations: "disabled" });
    }
    await db.player.create({ data: { name: third } });
    const submitted = page.waitForResponse((res) => new URL(res.url()).pathname === "/api/players/bulk");
    await submit.click();
    const response = await submitted;
    expect(response.request().postDataJSON()).toEqual({ players: [{ name: first }, { name: third }] });
    expect(await response.json()).toMatchObject({ createdCount: 1, skipped: [{ name: third }] });
    await expect(dialog).toBeHidden();
    await page.getByText("查看跳过的姓名和原因").click();
    await expect(page.getByText(third + " · 球员已存在")).toBeVisible();
    expect(await db.player.count({ where })).toBe(3);
    expect(await db.player.count({ where: { name: second } })).toBe(0);
  } finally {
    await db.player.deleteMany({ where });
  }
});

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
    expect(totals.insert).toBe(2);
    expect(totals.select).toBeLessThanOrEqual(2);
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

test("a competing player name during alias insertion rolls back the whole import", async () => {
  const prefix = "导入冲突" + randomUUID();
  const alias = prefix + "占用名";
  const body = playerBulkCreateSchema.parse({ players: [
    { name: prefix + "甲", aliases: [{ alias: prefix + "空闲" }] },
    { name: prefix + "乙", aliases: [{ alias }] }
  ] });
  const competing = db.$extends({
    query: { playerAlias: {
      async createManyAndReturn({ args, query }) {
        // A different editor claims a name after the roster check, before
        // the import can register the same value as the second player's alias.
        await db.player.create({ data: { name: alias } });
        return query(args);
      }
    } }
  });
  const where = { name: { startsWith: prefix } };
  try {
    await expect(importPlayers(competing as unknown as PrismaClient, body)).rejects.toMatchObject({
      code: "PLAYER_ALIAS_USED_AS_NAME", status: 409, value: alias
    });
    expect(await db.player.findMany({ where, select: { name: true } })).toEqual([{ name: alias }]);
    expect(await db.playerAlias.count({ where: { alias: { startsWith: prefix } } })).toBe(0);
  } finally {
    await db.player.deleteMany({ where });
  }
});
