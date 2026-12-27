import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { signInAdmin } from "./support/admin";

const db = new PrismaClient({ datasources: { db: { url: process.env.E2E_DATABASE_URL } } });
test.afterAll(() => db.$disconnect());

test("merge only edited profile fields and reject stale or linked deletion", async ({ page }, info) => {
  const name = "周林" + randomUUID().slice(0, 7);
  const player = await db.player.create({ data: { name, position: "前锋", jerseyNumber: 9, jerseyName: "" } });
  const season = await db.season.create({ data: {
    name: "校队联赛 " + name, startDate: new Date("2026-12-01"), endDate: new Date("2027-01-01")
  } });
  try {
    await signInAdmin(page);
    await page.goto("/players");
    await page.getByLabel("搜索球员姓名或别名、印名或号码").fill(name);
    const row = page.locator(`.players-list tr[data-row-key="${player.id}"]`);
    await row.getByRole("button", { name: /编\s*辑/ }).click();
    const dialog = page.getByRole("dialog");
    const number = dialog.getByRole("spinbutton", { name: /号码/ });
    const save = dialog.getByRole("button", { name: /保\s*存/, exact: true });
    await number.fill("19");
    await db.player.update({ where: { id: player.id }, data: { position: "门将" } });
    const patch = () => page.waitForResponse((res) => res.request().method() === "PATCH");
    const stale = patch();
    await save.click();
    expect((await stale).status()).toBe(409);
    await expect(dialog.getByText(/位置（门将）/)).toBeVisible();
    await expect(dialog.getByText(/号码（19）/)).toBeVisible();
    await expect(number).toHaveValue("19");
    await expect(save).toBeDisabled();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: info.outputPath("player-merge-390.png"), animations: "disabled" });
    await dialog.getByRole("button", { name: "保留我的编辑" }).click();
    await expect(number).toHaveValue("19");
    await expect(dialog.getByRole("combobox", { name: "位置" })).toHaveValue("门将");
    await expect(dialog.getByLabel("背面只印号码")).toBeChecked();
    const merged = patch();
    await save.click();
    const saved = await merged;
    expect(saved.ok()).toBeTruthy();
    expect(saved.request().postDataJSON()).toEqual({ jerseyNumber: 19, version: expect.any(String) });
    await expect(dialog).toBeHidden();
    const readPlayer = () => db.player.findUniqueOrThrow({ where: { id: player.id } });
    expect(await readPlayer()).toMatchObject({ position: "门将", jerseyNumber: 19, jerseyName: "" });

    await page.setViewportSize({ width: 1366, height: 768 });
    await row.getByRole("button", { name: /编\s*辑/ }).click();
    await number.fill("12");
    await db.player.update({ where: { id: player.id }, data: { jerseyNumber: 20 } });
    const sameField = patch();
    await save.click();
    expect((await sameField).status()).toBe(409);
    await expect(dialog.getByText(/号码（20）/)).toBeVisible();
    await expect(dialog.getByText(/号码（12）/)).toBeVisible();
    await dialog.getByRole("button", { name: "使用最新资料" }).click();
    await expect(number).toHaveValue("20");
    const writes: string[] = [];
    page.on("request", (request) => { if (request.method() === "PATCH") writes.push(request.url()); });
    await save.click();
    await expect(dialog).toBeHidden();
    expect(writes).toHaveLength(0);
    expect((await readPlayer()).jerseyNumber).toBe(20);

    async function remove() {
      await row.getByRole("button", { name: /删\s*除/, exact: true }).click();
      const pending = page.waitForResponse((res) => res.request().method() === "DELETE");
      await page.getByRole("button", { name: "确认删除" }).click();
      return pending;
    }
    await db.player.update({ where: { id: player.id }, data: { position: "后卫" } });
    const staleDelete = await remove();
    expect(staleDelete.status()).toBe(409);
    expect(await staleDelete.json()).toMatchObject({ code: "PLAYER_CHANGED" });
    await expect(row).toContainText("后卫");
    const match = await db.matchDay.create({ data: {
      type: "EXTERNAL", seasonId: season.id, date: new Date("2026-12-20"),
      assignments: { create: { playerId: player.id, teamColor: "EXTERNAL" } }
    } });
    const linked = await remove();
    expect(linked.status()).toBe(409);
    expect(await linked.json()).toMatchObject({ code: "PLAYER_IN_USE" });
    expect(await readPlayer()).toMatchObject({ position: "后卫" });
    await db.matchDay.delete({ where: { id: match.id } });
    expect((await remove()).ok()).toBeTruthy();
    await expect(row).toHaveCount(0);
  } finally {
    await db.season.delete({ where: { id: season.id } });
    await db.player.deleteMany({ where: { id: player.id } });
  }
});

test("manage aliases without roster reload and preview manual adjustments against concurrent changes", async ({ page }, info) => {
  const suffix = randomUUID().slice(0, 7);
  const name = "林川" + suffix;
  const alias = "小林" + suffix;
  const season = await db.season.create({ data: {
    name: "冬季联赛 " + suffix, startDate: new Date("2098-01-01"), endDate: new Date("2098-04-01")
  } });
  try {
    const player = await db.player.create({ data: { name, position: "门将", jerseyNumber: 17 } });
    const change = { playerId: player.id, seasonId: season.id, metric: "INTERNAL_SEASON_POINTS" as const };
    await db.playerStatAdjustment.create({ data: { ...change, value: 5, reason: "第一轮积分" } });
    await signInAdmin(page);
    const reads: string[] = [];
    page.on("request", (req) => {
      const path = new URL(req.url()).pathname;
      if (req.method() === "GET" && ["/api/players", "/api/seasons"].includes(path)) reads.push(path);
    });
    await page.goto("/players");
    const search = page.getByLabel("搜索球员姓名或别名、印名或号码");
    await search.fill(name);
    const row = page.locator(`.players-list tr[data-row-key="${player.id}"]`);
    await expect(row).toBeVisible();
    await row.getByLabel(name + "的新别名").fill(alias);
    await row.getByLabel(name + "的新别名").press("Enter");
    await expect(row.getByText(alias, { exact: true })).toBeVisible();
    await search.fill(alias);
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: /编\s*辑/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("背面只印号码").check();
    await dialog.getByRole("button", { name: /保\s*存/ }).click();
    await expect(dialog).toBeHidden();
    await expect(row).toContainText("仅号码");
    await expect.poll(async () => (await db.player.findUnique({ where: { id: player.id } }))?.jerseyName).toBe("");
    expect(reads).toEqual(["/api/players"]);

    await row.getByRole("button", { name: "手动加减" }).click();
    const preview = dialog.locator(".adjustment-preview");
    await expect(preview).toContainText("当前 5");
    await dialog.getByLabel("加减数值").fill("2");
    await expect(preview).toContainText("调整后 7");
    await dialog.getByLabel("原因").fill("复核赛后得分");
    await db.playerStatAdjustment.create({ data: { ...change, value: -2, reason: "其他管理员已调整" } });
    const save = dialog.getByRole("button", { name: "保存变动记录" });
    const stale = page.waitForResponse((res) => res.request().method() === "POST" && res.url().includes("stat-adjustments"));
    await save.click();
    expect((await stale).status()).toBe(409);
    await expect(preview).toContainText("当前 3");
    await expect(preview).toContainText("调整后 5");
    await expect(dialog.getByLabel("原因")).toHaveValue("复核赛后得分");
    expect(await db.playerStatAdjustment.count({ where: change })).toBe(2);
    await save.click();
    await expect(preview).toContainText("当前 5");
    await expect(dialog.locator(".adjustment-history .ant-table-row").first()).toContainText("复核赛后得分");

    await dialog.locator(".ant-form-item").filter({ hasText: "方式" }).locator(".ant-select-selector").click();
    await page.locator(".ant-select-dropdown").getByText("直接设置为", { exact: true }).click();
    await expect(save).toBeDisabled();
    await dialog.getByLabel("目标数值").fill("8");
    await dialog.getByLabel("原因").fill("核对全部比赛后重新设定积分");
    await expect(preview).toContainText("调整后 8");
    await expect(page.locator(".ant-message-notice")).toHaveCount(0);
    for (const width of [1366, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await expect.poll(() => dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await expect(save).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath("adjust-" + width + ".png"), animations: "disabled" });
    }
    await save.click();
    await expect(preview).toContainText("当前 8");
    await expect(dialog.getByLabel("原因")).toHaveValue("");
    const entries = await db.playerStatAdjustment.findMany({ where: change, orderBy: { createdAt: "asc" } });
    expect(entries.map((item) => [item.operation, item.value])).toEqual([
      ["ADJUST", 5], ["ADJUST", -2], ["ADJUST", 2], ["SET", 8]
    ]);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await search.fill(name);
    await row.getByRole("button", { name: "删除别名 " + alias }).click();
    await page.locator(".ant-popconfirm").getByRole("button").last().click();
    await expect(row.getByRole("button", { name: "删除别名 " + alias })).toHaveCount(0);
    await expect(row).toBeVisible();
    expect(reads).toEqual(["/api/players", "/api/seasons"]);
  } finally {
    await db.season.delete({ where: { id: season.id } });
    await db.player.deleteMany({ where: { name } });
  }
});
