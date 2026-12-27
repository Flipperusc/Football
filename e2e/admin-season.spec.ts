import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { signInAdmin } from "./support/admin";

const db = new PrismaClient({ datasources: { db: { url: process.env.E2E_DATABASE_URL } } });
test.afterAll(() => db.$disconnect());

test("season dates, links and stale cascade preview are checked against actual stored records", async ({ page }) => {
  const name = "跨月赛季 " + randomUUID().slice(0, 8);
  try {
    await signInAdmin(page);
    await page.goto("/seasons");
    await page.getByRole("button", { name: "创建赛季" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("名称").fill(name);
    await dialog.getByLabel("开始日期").fill("2027-01-31");
    await dialog.getByLabel("结束日期").fill("2027-01-30");
    await dialog.getByRole("button", { name: "创建赛季" }).click();
    await expect(dialog.getByText("结束日期不能早于开始日期")).toBeVisible();
    await dialog.getByLabel("结束日期").fill("2027-01-31");
    await dialog.getByRole("button", { name: "创建赛季" }).click();
    await expect(dialog).toBeHidden();
    await page.getByLabel("搜索赛季").fill(name);
    const row = page.locator(".seasons-list .ant-table-row").filter({ hasText: name });
    await expect(row).toBeVisible();
    const saved = await db.season.findFirstOrThrow({ where: { name } });
    expect(saved.startDate).toEqual(saved.endDate);
    await expect(row.getByRole("link", { name })).toHaveAttribute("href", "/rankings?seasonId=" + saved.id);
    await expect(row.getByText("0 场")).toHaveAttribute("href", "/admin?seasonId=" + saved.id);
    const partial = await page.evaluate(async (id) => {
      const response = await fetch("/api/seasons/" + id, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endDate: "2027-01-30" })
      });
      return response.status;
    }, saved.id);
    expect(partial).toBe(400);
    await row.getByRole("button", { name: /编\s*辑/ }).click();
    await db.season.update({ where: { id: saved.id }, data: { endDate: new Date("2027-02-28") } });
    await dialog.getByRole("button", { name: "保存赛季" }).click();
    await dialog.getByRole("button", { name: "载入最新内容" }).click();
    await expect(dialog.getByLabel("结束日期")).toHaveValue("2027-02-28");
    await dialog.getByRole("button", { name: "保存赛季" }).click();
    await expect(dialog).toBeHidden();
    await row.getByRole("button", { name: "删除赛季 " + name }).click();
    await expect(page.getByText(/同时删除 0 个比赛日/)).toBeVisible();
    await db.matchDay.create({ data: { seasonId: saved.id, date: saved.startDate, type: "EXTERNAL" } });
    const pending = page.waitForResponse((response) => response.request().method() === "DELETE");
    await page.getByRole("button", { name: "确认删除" }).click();
    expect((await pending).status()).toBe(409);
    await expect(row.getByText("1 场")).toBeVisible();
    expect(await db.matchDay.count({ where: { seasonId: saved.id } })).toBe(1);
  } finally {
    await db.season.deleteMany({ where: { name } });
  }
});
