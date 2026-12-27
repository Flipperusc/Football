import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import type { PublicMatchDaySummary } from "../lib/public-matches";
import { signInAdmin } from "./support/admin";

const db = new PrismaClient({ datasources: { db: { url: process.env.E2E_DATABASE_URL } } });
test.afterAll(() => db.$disconnect());

test("visitors can enter the management layout and return to the public site on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await signInAdmin(page);
  await expect(page.locator(".admin-layout")).toHaveCSS("display", "grid");
  await expect(page.locator(".admin-sidebar")).toBeVisible();
  await page.reload();
  await expect(page.locator(".admin-layout")).toHaveCSS("display", "grid");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".admin-sidebar")).toBeHidden();
  await page.getByRole("button", { name: "打开后台导航" }).click();
  await expect(page.getByRole("dialog").getByRole("navigation", { name: "后台导航" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("link", { name: "返回前台" }).click();
  await expect(page.locator(".admin-layout")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "球队数据中心" })).toBeVisible();
  await expect(page.getByLabel("查找球员", { exact: true })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("a recent external fixture never hides an older report or links to a draft", async ({ page }, info) => {
  const season = await db.season.create({ data: {
    name: "冬季联赛", startDate: new Date("2026-10-01"), endDate: new Date("2026-12-31")
  } });
  const player = await db.player.create({ data: { name: "林" + randomUUID().slice(0, 6) } });
  const seasonId = season.id;
  try {
    const date = new Date("2026-12-06T00:00:00Z");
    const archived = await db.matchDay.create({ data: {
      seasonId, type: "INTERNAL", date, parseStatus: "CONFIRMED", confirmedAt: new Date("2026-12-06T10:01:00Z"),
      rawText: "禁止公开原文",
      internalGames: { create: { sectionNo: 1, teamA: "RED", teamB: "BLUE", scoreA: 1, scoreB: 0 } },
      playerPoints: { create: { playerId: player.id, basePoints: 1, totalPoints: 1 } },
      teamResults: { create: {
        teamColor: "RED", rank: 1, matchPoints: 3, needsManualReview: true,
        goalsFor: 1, goalsAgainst: 0, goalDifference: 1, seasonPointsAwarded: 1
      } }
    } });
    const empty = await db.matchDay.create({ data: {
      seasonId, type: "INTERNAL", date, internalFormat: "FOUR_TEAM", parseStatus: "CONFIRMED",
      confirmedAt: new Date("2026-12-06T12:00:00Z")
    } });
    const external = await db.matchDay.create({ data: {
      seasonId, type: "EXTERNAL", date: new Date("2026-12-13"), parseStatus: "CONFIRMED",
      assignments: { create: { playerId: player.id, teamColor: "EXTERNAL" } },
      goalEvents: { create: { scorerId: player.id, count: 2, matchType: "EXTERNAL" } }
    } });
    await db.matchDay.create({ data: {
      seasonId, type: "INTERNAL", date: new Date("2026-12-20"), parseStatus: "PARSED"
    } });
    const res = await page.request.get("/api/public/overview?seasonId=" + seasonId);
    const overview = await res.json();
    expect(JSON.stringify(overview)).not.toContain("禁止公开原文");
    expect(overview.matches.map((m: PublicMatchDaySummary) => [m.id, m.hasReport])).toEqual([
      [external.id, false], [empty.id, false], [archived.id, true]
    ]);
    expect(overview.matches[2].teamResults[0].rank).toBeNull();
    await page.setViewportSize({ width: 320, height: 740 });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", { value: undefined });
      Object.defineProperty(navigator, "clipboard", { value: undefined });
    });
    const homepage = "/?season=" + seasonId + "&ranking=internal-points";
    await page.goto(homepage);
    const latest = page.locator("#latest");
    const recent = page.getByRole("link", { name: /查看最近比赛/ });
    await expect(recent).toHaveAttribute("href", "#latest");
    await recent.click();
    await expect(page).toHaveURL(homepage + "#latest");
    await expect(latest).toBeInViewport();
    await expect(latest).toContainText("2 粒进球");
    await expect(latest).toContainText("1 人出勤");
    await expect(latest.getByRole("link")).toHaveCount(0);
    await latest.getByRole("button", { name: "全部 3 场" }).click();
    const drawer = page.getByRole("dialog", { name: "赛季比赛" });
    await expect(drawer.locator("li")).toHaveCount(3);
    await expect(drawer.getByRole("link")).toHaveCount(1);
    await drawer.getByText("队外赛", { exact: true }).first().click();
    await expect(drawer.locator("li")).toHaveCount(1);
    await drawer.getByText("队内赛", { exact: true }).click();
    await expect(drawer.locator("li")).toHaveCount(2);
    await expect(drawer).toContainText("暂无小节记录");
    expect(await drawer.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await drawer.screenshot({ path: info.outputPath("history.png"), animations: "disabled" });
    await drawer.getByRole("link", { name: /查看战报/ }).click();
    await expect(page.locator(".report-standings small")).toHaveText(["待核对", "待核对", "待核对"]);
    await expect(page.locator(".report-standings strong")).toHaveText(["3", "—", "—"]);
    const back = page.getByRole("link", { name: "返回球队首页" });
    await expect(back).toHaveCSS("display", "flex");
    await expect(back).toHaveCSS("min-height", "44px");
    await page.reload();
    await expect(back).toHaveCSS("display", "flex");
    await expect(back).toHaveCSS("min-height", "44px");
    await expect(back).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "分享链接" }).click();
    const url = new URL(page.url());
    await expect(page.getByLabel("战报链接")).toHaveValue(url.origin + "/matchdays/" + archived.id + "/share");
    await back.click();
    await expect(latest).toBeInViewport();
    await expect(page.getByRole("tabpanel", { name: "队内积分榜" })).toBeVisible();
    await expect(page.getByLabel("选择赛季", { exact: true })).toHaveValue(seasonId);
    await page.locator(".public-ranking-row").filter({ hasText: player.name }).click();
    const entries = page.locator(".profile-activity details");
    await entries.nth(0).locator("summary").click();
    await expect(entries.nth(0).getByRole("link")).toHaveCount(0);
    await entries.nth(1).locator("summary").click();
    await expect(entries.nth(1).getByRole("link")).toHaveAttribute("href", url.pathname + url.search);
    await page.keyboard.press("Escape");
    await db.matchDay.update({ where: { id: archived.id }, data: { date: new Date("2026-12-19") } });
    await page.reload();
    const shortcut = page.getByRole("link", { name: /查看最新战报/ });
    await expect(shortcut).toHaveAttribute("href", url.pathname + url.search);
    await expect(latest).toContainText("待核对");
    await expect(latest).not.toContainText("第 1 名");
  } finally {
    await db.season.delete({ where: { id: seasonId } });
    await db.player.delete({ where: { id: player.id } });
  }
});
