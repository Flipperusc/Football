import { test, expect, type Page, type TestInfo } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { signInAdmin, toggleSeason } from "./support/admin";

const prisma = new PrismaClient({ datasources: { db: { url: process.env.E2E_DATABASE_URL } } });

test.afterAll(async () => { await prisma.$disconnect(); });

async function choose(page: Page, label: string | RegExp, value: string) {
  const input = page.getByRole("combobox", { name: label, exact: true });
  await page.locator(".ant-select").filter({ has: input }).locator(".ant-select-selector").click();
  if (await input.isEditable()) await input.fill(value);
  const list = await input.getAttribute("aria-controls");
  const popup = page.locator(".ant-select-dropdown").filter({ has: page.locator(`[id="${list}"]`) });
  await popup.getByText(value, { exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();
}

async function verifyReportImage(page: Page, minimumWidth: number, portrait = false) {
  const pending = page.waitForEvent("download");
  if (portrait) await page.getByRole("link", { name: "保存海报" }).click();
  else await page.getByRole("button", { name: "下载高清图片" }).click();
  const file = await pending;
  const png = await readFile(await file.path());
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  const size = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = "data:image/png;base64," + data;
    await image.decode();
    return { width: image.width, height: image.height };
  }, png.toString("base64"));
  expect(size.width).toBeGreaterThanOrEqual(minimumWidth);
  expect(size.height).toBeGreaterThanOrEqual(portrait ? 1440 : 801);
}

async function checkKeeperRanking(mobile: Page, keeper: string) {
  await mobile.locator(".club-ranking-controls").getByText("队内赛", { exact: true }).tap();
  const more = mobile.getByRole("button", { name: /更多榜单/ });
  await more.tap();
  await mobile.getByRole("dialog", { name: "更多队内榜单" }).getByRole("button", { name: "门将榜" }).tap();
  await expect(more).toHaveText("门将榜");
  await expect(mobile.locator(".public-rank-name")).toHaveText([keeper]);
  await mobile.getByRole("button", { name: "规则", exact: true }).tap();
  const rules = mobile.getByRole("dialog", { name: "榜单规则" });
  await expect(rules.getByRole("heading", { name: "门将榜" })).toBeVisible();
  await rules.locator(".ant-modal-close").tap();
  await expect(rules).toBeHidden();
  await mobile.locator(".public-ranking-row").tap();
  const drawer = mobile.locator(".ant-drawer-content");
  await expect(drawer).toContainText(keeper);
  await drawer.locator(".ant-drawer-close").tap();
  await expect(drawer).toBeHidden();
  await expect(more).toHaveText("门将榜");
  await expect(mobile.locator(".public-rank-value")).toHaveText(["3分"]);
}

async function checkPoster(mobile: Page, leader: string, goals: number, firstScore: number) {
  await mobile.getByRole("button", { name: "生成海报" }).tap();
  const dialog = mobile.getByRole("dialog", { name: "赛后海报" });
  await expect(dialog.getByRole("img", { name: "四队队内赛赛后海报" })).toBeVisible();
  await expect(dialog.locator(".poster-winner")).toHaveText("红队夺冠");
  await expect(dialog.locator(".poster-standings strong")).toHaveText(["9分", "6分", "3分", "0分"]);
  await expect(dialog.locator(".poster-score-grid strong")).toHaveText([
    firstScore + " ∶ 0", "1 ∶ 0", "1 ∶ 0", "1 ∶ 0", "1 ∶ 0", "1 ∶ 0"
  ]);
  await expect(dialog.locator(".poster-highlight strong")).toHaveText([leader]);
  await expect(dialog.locator(".poster-highlight b")).toHaveText([goals + " 球"]);
  await verifyReportImage(mobile, 1080, true);
  await dialog.locator(".ant-modal-close").tap();
  await expect(dialog).toBeHidden();
}

async function expectTopThree(page: Page, names: string[]) {
  await expect(page.locator(".public-rank-name")).toHaveText(names.slice(0, 3));
  await expect(page.locator(".public-rank-value")).toHaveText(["3球", "2球", "1球"]);
  await expect(page.getByLabel("查找球员")).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".public-ranking-row").nth(2)).toBeInViewport({ ratio: 1 });
}

async function verifyLayouts(page: Page, info: TestInfo, seasonId: string, playerId: string, matchPath: string) {
  const routes = [
    ["home", "/?season=" + seasonId, ".public-ranking-row"],
    ["admin", "/admin", ".matches-list .ant-table-row"],
    ["players", "/players", ".player-cell"],
    ["details", "/players/" + playerId, ".profile-heading .admin-player-avatar"],
    ["seasons", "/seasons", ".seasons-list .ant-table-row"],
    ["photos", "/team-photos", ".photos-list .ant-table-tbody"],
    ["internal", "/matchdays/internal", ".squads"],
    ["four", "/matchdays/internal-four?edit=" + matchPath.split("/").pop(), ".squads .ant-select-selection-item"],
    ["external", "/matchdays/external", "#rawText"],
    ["confirm", matchPath + "/confirm", ".event-table .ant-table-row"],
    ["rankings", "/rankings?seasonId=" + seasonId, ".rankings-panel .ant-table-row"],
    ["share", matchPath + "/share", ".share-points-row"]
  ];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(new URL(page.url()).pathname + " " + error.message));
  for (const [name, url, ready] of routes) {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(url);
    await expect(page.locator(ready).first()).toBeVisible();
    await expect(page.locator(".ant-spin-spinning")).toHaveCount(0);
    for (const [width, height] of [[1366, 768], [768, 1024], [390, 844]]) {
      await page.setViewportSize({ width, height });
      if (name === "share") await expect(page.locator(width === 1366 ? ".share-card" : ".match-sections")).toBeVisible();
      if (name === "admin" && width === 1366) await expect(page.locator(ready).first()).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath(name + "-" + width + ".png"), animations: "disabled" });
      const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(documentWidth, name + " at " + width).toBeLessThanOrEqual(width);
    }
  }
  expect(errors).toEqual([]);
}

test("confirm and correct a four-team match, then verify the visitor rankings, report, poster and honors", async ({ page, browser }, info) => {
  test.setTimeout(270_000);
  const tag = randomUUID().slice(0, 6);
  const suffix = [...tag].map((hex) => "甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳"[parseInt(hex, 16)]).join("");
  const names = ["林峰", "陈凯", "王海", "夏明"].map((name) => name + suffix);
  const teams = ["红队", "绿队", "蓝队", "白队"];
  const season = await prisma.season.create({
    data: { name: "冬季联赛 " + tag, startDate: new Date("2026-12-01"), endDate: new Date("2026-12-31") }
  });
  const players = await Promise.all(names.map((name, i) => prisma.player.create({
    data: { name, position: i === 1 ? "门将" : "前锋" }
  })));
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const home = "/?season=" + season.id;
  try {
    await page.setViewportSize({ width: 1366, height: 768 });
    await signInAdmin(page, home);
    await page.getByRole("link", { name: "录入四队赛" }).click();
    await expect(page.locator(".squad")).toHaveCount(4);
    await choose(page, /赛季/, season.name);
    await page.getByLabel(/日期/).fill("2026-12-05");
    for (const [index, team] of teams.entries()) await choose(page, team + "普通球员", names[index]);
    const rawText = [
      "第一节红绿1:0" + names[0] + "进球",
      "第二节红蓝1:0" + names[0] + "进球",
      "第三节红白1:0" + names[0] + "进球",
      "第四节绿蓝1:0" + names[1] + "进球",
      "第五节绿白1:0" + names[1] + "进球",
      "第六节蓝白1:0" + names[2] + "进球"
    ].join("\n");
    await page.getByLabel(/赛后文本/).fill(rawText);
    await page.getByRole("button", { name: "保存并解析", exact: true }).click();
    await page.waitForURL(/\/matchdays\/[^/]+\/confirm$/);
    const matchDayId = page.url().split("/").at(-2)!;
    const matchPath = "/matchdays/" + matchDayId;
    await expect(page.getByLabel("第6节A得分")).toHaveValue("1");
    const confirm = page.waitForResponse((r) => r.url().endsWith("/api" + matchPath + "/confirm"));
    await page.getByRole("button", { name: "确认入库", exact: true }).click();
    expect((await confirm).ok()).toBeTruthy();
    await page.waitForURL("**" + matchPath + "/share");
    const results = await prisma.teamMatchdayResult.findMany({ where: { matchDayId }, orderBy: { rank: "asc" } });
    expect(results.map((row) => [row.teamColor, row.matchPoints])).toEqual([
      ["RED", 9], ["GREEN", 6], ["BLUE", 3], ["WHITE", 0]
    ]);
    const points = await prisma.playerMatchdayPoint.findMany({ where: { matchDayId } });
    expect(players.map((p) => points.find((r) => r.playerId === p.id)?.basePoints)).toEqual([4, 3, 2, 1]);
    await expect(page.locator(".share-points-row td")).toHaveText(["9", "6", "3", "0"]);
    await verifyReportImage(page, 2400);

    await mobile.goto(home);
    await expectTopThree(mobile, names);
    await mobile.setViewportSize({ width: 360, height: 800 });
    await expectTopThree(mobile, names);
    await mobile.getByLabel("查找球员").fill(names[3]);
    await mobile.locator(".club-lookup-item").click();
    const drawer = mobile.getByRole("dialog");
    for (const [label, value] of [["总进球", "0"], ["总出勤", "1"], ["赛季积分", "1"]]) {
      await expect(drawer.getByText(label, { exact: true }).locator("..").locator("strong")).toHaveText(value);
    }
    await drawer.locator(".ant-drawer-close").click();
    await expect(drawer).toBeHidden();
    await checkKeeperRanking(mobile, names[1]);
    await mobile.locator(".club-match-link").click();
    await expect(mobile.locator(".section-report")).toHaveCount(6);
    await expect(mobile.locator(".report-standings strong")).toHaveText(["9", "6", "3", "0"]);
    const report = await (await mobile.request.get("/api/public" + matchPath)).json();
    expect(report.poster.standings).toEqual(results.map(({ teamColor, rank, matchPoints }) => ({ teamColor, rank, matchPoints })));
    expect(report.internalGames).toHaveLength(6);
    expect(report.rawText).toBeUndefined();
    await checkPoster(mobile, names[0], 3, 1);
    await verifyReportImage(mobile, 2400);

    const events = () => prisma.goalEvent.findMany({ where: { matchDayId }, orderBy: { id: "asc" } });
    const before = await events();
    await page.goto(matchPath + "/confirm");
    await choose(page, "第1节事件1球员", names[3]);
    await page.getByRole("button", { name: "保存修改并重新入库" }).click();
    await page.getByRole("dialog", { name: "特殊比赛事件确认" }).getByRole("button", { name: "返回修改" }).click();
    await expect(page.locator(".event-table .ant-table-row").first()).toContainText(names[3]);
    expect(await events()).toEqual(before);
    await mobile.reload();
    await expect(mobile.locator(".section-report").first()).toContainText(names[0]);
    await expect(mobile.locator(".section-report").first()).not.toContainText(names[3]);
    await checkPoster(mobile, names[0], 3, 1);
    await mobile.goto(home);
    await expectTopThree(mobile, names);
    await verifyLayouts(page, info, season.id, players[0].id, matchPath);

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/seasons");
    await toggleSeason(page, season.id, "已结束");
    const goldenBoot = async () => {
      const response = await mobile.request.get("/api/public/honors?seasonId=" + season.id);
      expect(response.ok()).toBeTruthy();
      return (await response.json()).honors[0];
    };
    expect(await goldenBoot()).toMatchObject({ value: 3, winners: [{ playerId: players[0].id }] });
    await page.goto(matchPath + "/confirm");
    await choose(page, "第1节事件1球员", names[3]);
    await page.getByLabel("第1节事件1数量").fill("4");
    await page.getByLabel("第1节A得分").fill("4");
    await page.getByRole("button", { name: "保存修改并重新入库" }).click();
    await page.getByRole("dialog", { name: "特殊比赛事件确认" }).getByRole("button", { name: "确认特殊事件并继续" }).click();
    await page.waitForURL("**" + matchPath + "/share");
    await mobile.goto(matchPath + "/share");
    await checkPoster(mobile, names[3], 4, 4);
    expect(await goldenBoot()).toMatchObject({ value: 4, winners: [{ playerId: players[3].id }] });
  } finally {
    await mobile.close();
    await prisma.matchDay.deleteMany({ where: { seasonId: season.id } });
    await prisma.season.delete({ where: { id: season.id } });
    await prisma.player.deleteMany({ where: { id: { in: players.map((p) => p.id) } } });
  }
});
