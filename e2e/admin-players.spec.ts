import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { signInAdmin } from "./support/admin";

const db = new PrismaClient({ datasources: { db: { url: process.env.E2E_DATABASE_URL } } });
test.afterAll(() => db.$disconnect());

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
