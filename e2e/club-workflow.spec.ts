import { test, expect, type Page, type TestInfo } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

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

async function verifyReportImage(page: Page, minimumWidth: number) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "下载高清图片" }).click();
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
  expect(size.height).toBeGreaterThan(800);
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

test("enter a four-team match, check the public standings and report, then cancel a guest edit", async ({ page, browser }, info) => {
  test.setTimeout(210_000);
  const tag = randomUUID().slice(0, 6);
  const suffix = [...tag].map((hex) => "甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳"[parseInt(hex, 16)]).join("");
  const names = ["林峰", "陈凯", "王海", "夏明"].map((name) => name + suffix);
  const teams = ["红队", "绿队", "蓝队", "白队"];
  const season = await prisma.season.create({
    data: { name: "冬季联赛 " + tag, startDate: new Date("2026-12-01"), endDate: new Date("2026-12-31") }
  });
  const players = await Promise.all(names.map((name) => prisma.player.create({ data: { name } })));
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const home = "/?season=" + season.id;
  try {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(home);
    await page.getByRole("button", { name: "后台", exact: true }).click();
    await page.getByLabel("管理员账号").fill(process.env.ADMIN_USERNAME!);
    await page.getByLabel("管理员密码").fill(process.env.ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "进入后台", exact: true }).click();
    await page.waitForURL("**/admin");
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
    await mobile.locator(".club-match-link").click();
    await expect(mobile.locator(".section-report")).toHaveCount(6);
    await expect(mobile.locator(".report-standings strong")).toHaveText(["9", "6", "3", "0"]);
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
    await mobile.goto(home);
    await expectTopThree(mobile, names);
    await verifyLayouts(page, info, season.id, players[0].id, matchPath);
  } finally {
    await mobile.close();
    await prisma.matchDay.deleteMany({ where: { seasonId: season.id } });
    await prisma.season.delete({ where: { id: season.id } });
    await prisma.player.deleteMany({ where: { id: { in: players.map((p) => p.id) } } });
  }
});
