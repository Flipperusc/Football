import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { PrismaClient, type Player } from "@prisma/client";
import type { SeasonHonor } from "../lib/stats/season-honors";

const db = new PrismaClient({ datasources: { db: { url: process.env.E2E_DATABASE_URL } } });
test.afterAll(() => db.$disconnect());

async function seedResults(seasonId: string, players: Player[]) {
  const [a, b, c, d, e] = players;
  for (const four of [false, true]) {
    const participants = four ? [a, b, c, d, e] : [a, b, d, e];
    await db.matchDay.create({ data: {
      seasonId, date: new Date(four ? "2026-03-08" : "2026-02-08"), type: "INTERNAL",
      internalFormat: four ? "FOUR_TEAM" : "THREE_TEAM", parseStatus: "CONFIRMED",
      rawText: "内部原文", draftAssignments: [{ note: "内部草稿" }],
      assignments: { create: participants.map(player => ({ playerId: player.id, teamColor: "RED" as const })) },
      goalEvents: { create: [
        { scorerId: a.id, count: four ? 2 : 6, assistPlayerId: d.id, matchType: "INTERNAL", scorerIsGuest: true },
        { scorerId: b.id, count: four ? 5 : 3, matchType: "INTERNAL" },
        { scorerId: c.id, count: 1, matchType: "INTERNAL" },
        { scorerId: c.id, count: 5, matchType: "INTERNAL", kind: "OWN_GOAL" }
      ] },
      playerPoints: { create: [
        { playerId: a.id, basePoints: four ? 4 : 3, totalPoints: four ? 4 : 3 },
        { playerId: b.id, basePoints: 3, totalPoints: 3 },
        { playerId: d.id, basePoints: 1, bonusPoints: 4, totalPoints: 5 },
        ...(four ? [{ playerId: c.id, basePoints: 4, bonusPoints: 2, totalPoints: 6 }] : [])
      ] },
      awards: { create: { playerId: d.id, name: "最佳后卫", points: 4, note: "内部备注" } }
    } });
  }
  await db.matchDay.create({ data: {
    seasonId, date: new Date("2026-03-15"), type: "EXTERNAL", parseStatus: "CONFIRMED",
    assignments: { create: [{ playerId: b.id, teamColor: "EXTERNAL" }, { playerId: c.id, teamColor: "EXTERNAL" }] },
    goalEvents: { create: { scorerId: c.id, count: 20, assistPlayerId: b.id, matchType: "EXTERNAL" } },
    awards: { create: Array.from({ length: 3 }, () => ({ name: "最佳后卫", playerId: c.id })) }
  } });
  await db.matchDay.create({ data: {
    seasonId, date: new Date("2026-03-22"), type: "INTERNAL", parseStatus: "PARSED",
    goalEvents: { create: { scorerId: d.id, count: 30, matchType: "INTERNAL" } }
  } });
}

async function openHonors(page: Page) {
  if (await page.getByRole("button", { name: "打开导航" }).isVisible()) {
    await page.getByRole("button", { name: "打开导航" }).click();
    await page.getByRole("menuitem", { name: "荣誉殿堂" }).click();
  } else {
    await page.getByRole("button", { name: "荣誉殿堂" }).click();
  }
  const dialog = page.getByRole("dialog", { name: "荣誉殿堂" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("ended seasons recompute six internal honors after admin corrections and disappear when reopened", async ({ browser, page }, info) => {
  const admin = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const people: Player[] = [];
  const seasonIds: string[] = [];
  const tag = "陈林李吴郑徐陆周刘张郭钱王罗何孙"[parseInt(randomUUID()[0], 16)];
  try {
    for (const year of [2025, 2026]) {
      const season = await db.season.create({ data: {
        name: "春季联赛", startDate: new Date(year + "-01-01"), endDate: new Date(year + "-03-31")
      } });
      seasonIds.push(season.id);
    }
    const [old, current] = seasonIds;
    for (const [index, name] of ["子谦", "明远", "雨晨", "宇航", "柏林"].entries()) {
      people.push(await db.player.create({ data: {
        name: tag + name, jerseyNumber: index + 7, position: [1, 2].includes(index) ? "门将" : "前锋",
        status: index === 0 ? "INACTIVE" : "ACTIVE"
      } }));
    }
    const [a, b, c, d] = people;
    await seedResults(current, people);
    const getHonors = async () => {
      const response = await page.request.get("/api/public/honors");
      expect(response.status()).toBe(200);
      const result = await response.json();
      expect(JSON.stringify(result)).not.toContain("内部");
      return result as { selectedSeasonId: string | null; honors: SeasonHonor[]; seasons: { id: string }[] };
    };
    expect(await getHonors()).toEqual({ seasons: [], selectedSeasonId: null, honors: [] });
    expect((await page.request.get("/api/public/honors?seasonId=%20")).status()).toBe(400);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/?season=" + old);
    await expect(page.getByLabel("选择赛季")).toHaveValue(old);
    const dialog = await openHonors(page);
    await expect(dialog.getByText("还没有已结束的赛季")).toBeVisible();
    await dialog.getByRole("button", { name: /close|关闭/i }).click();
    await expect(dialog).toBeHidden();

    const login = await admin.request.post("/api/admin/login", { data: {
      username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD
    } });
    expect(login.ok()).toBeTruthy();
    await admin.goto("/seasons");
    async function toggle(year: string, status: "已结束" | "进行中") {
      const row = admin.getByRole("row").filter({ hasText: year + "-03-31" });
      await row.getByRole("button", { name: "标记为" + status }).click();
      await expect(row.getByText(status, { exact: true })).toBeVisible();
    }
    await toggle("2025", "已结束");
    await toggle("2026", "已结束");
    const published = await getHonors();
    expect(published.seasons.map(season => season.id)).toEqual([current, old]);
    expect(published.selectedSeasonId).toBe(current);
    expect(published.honors.map(honor => honor.value)).toEqual([8, 8, 2, 7, 6, 2]);
    expect(published.honors.map(honor => honor.winners.map(winner => winner.jerseyNumber))).toEqual([
      [8, 7], [10], [8, 11, 10, 7], [7], [8, 9], [10]
    ]);
    expect(await db.award.count({ where: { matchDay: { seasonId: current } } })).toBe(5);
    await page.locator(".club-ranking-controls").getByText("队内赛", { exact: true }).click();
    await page.getByRole("button", { name: "队内助攻榜" }).click();
    await openHonors(page);
    const select = dialog.getByRole("combobox", { name: "选择荣誉赛季" });
    const award = (name: string) => dialog.getByRole("region", { name });
    await expect(select).toHaveValue(current);
    await expect(select.locator("option")).toHaveText([
      "春季联赛（2026-01-01 至 2026-03-31）", "春季联赛（2025-01-01 至 2025-03-31）"
    ]);
    await expect(award("金靴")).toContainText("并列");
    await expect(award("金靴").locator("li strong")).toHaveText([b.name + "#8", a.name + "#7"]);
    await expect(award("金靴").locator("li b")).toHaveText(["8球", "8球"]);
    await expect(award("出勤王").locator("li")).toHaveCount(4);
    await expect(award("最佳后卫")).toContainText(d.name);
    await expect(award("最佳门将")).toContainText("按当前登记位置评选");
    await expect(dialog).toHaveCSS("transform", "none");
    await page.screenshot({ path: info.outputPath("honors-mobile.png"), animations: "disabled" });
    await select.selectOption(old);
    await expect(dialog.getByText("暂缺", { exact: true })).toHaveCount(6);
    await select.selectOption(current);
    await expect(award("金靴")).toContainText("并列");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page.getByLabel("选择赛季")).toHaveValue(old);
    await expect(page.getByRole("button", { name: "队内助攻榜" })).toHaveAttribute("aria-pressed", "true");

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.route("**/api/public/honors*", route => route.fulfill({ status: 503, json: {} }));
    await openHonors(page);
    await expect(dialog.getByRole("alert")).toContainText("暂时无法获取历届荣誉");
    await page.unroute("**/api/public/honors*");
    await dialog.getByRole("button", { name: "重新加载" }).click();
    await expect(award("金靴")).toContainText("并列");
    await expect(dialog).toHaveCSS("transform", "none");
    await page.screenshot({ path: info.outputPath("honors-desktop.png"), animations: "disabled" });
    async function adjust(playerId: string, metric: string, value: number) {
      const response = await admin.request.post("/api/players/" + playerId + "/stat-adjustments", {
        data: { seasonId: current, metric, value, operation: "ADJUST", reason: "内部更正原因" }
      });
      expect(response.status()).toBe(201);
    }
    await adjust(c.id, "EXTERNAL_GOALS", 40);
    expect((await getHonors()).honors[0]).toEqual(published.honors[0]);
    await adjust(a.id, "INTERNAL_GOALS", 1);
    await adjust(c.id, "INTERNAL_SEASON_POINTS", 3);
    const refresh = dialog.getByRole("button", { name: "刷新荣誉" });
    await refresh.click();
    await expect(award("金靴").locator("li strong")).toHaveText([a.name + "#7"]);
    await expect(award("金靴").locator("li b")).toHaveText(["9球"]);
    await expect(award("积分王")).toContainText(c.name);
    await expect(award("最佳门将")).toContainText(c.name);
    const profile = await admin.request.patch("/api/players/" + c.id, { data: { position: "前锋" } });
    expect(profile.ok()).toBeTruthy();
    await refresh.click();
    await expect(award("最佳门将").locator("li strong")).toHaveText([b.name + "#8"]);
    await expect(award("最佳门将").locator("li b")).toHaveText(["6分"]);
    expect(await (await page.request.get("/api/public/overview?seasonId=" + current)).text()).not.toContain("内部更正原因");
    await toggle("2026", "进行中");
    await refresh.click();
    await expect(select).toHaveValue(old);
    await expect(select.locator("option")).toHaveCount(1);
    await expect(dialog.getByText("暂缺", { exact: true })).toHaveCount(6);
    expect((await admin.request.delete("/api/seasons/" + old)).ok()).toBeTruthy();
    await refresh.click();
    await expect(dialog.getByText("还没有已结束的赛季")).toBeVisible();
  } finally {
    await admin.close();
    await db.season.deleteMany({ where: { id: { in: seasonIds } } });
    await db.player.deleteMany({ where: { id: { in: people.map(p => p.id) } } });
  }
});
