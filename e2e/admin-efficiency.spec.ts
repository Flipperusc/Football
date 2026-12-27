import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { signInAdmin } from "./support/admin";
import type { AdminMatchPage } from "@/lib/admin-matches";

const db = new PrismaClient({ datasources: { db: { url: process.env.E2E_DATABASE_URL } } });
test.afterAll(async () => { await db.$disconnect(); });

async function season() {
  return db.season.create({
    data: {
      name: "冬季联赛 " + randomUUID().slice(0, 6),
      startDate: new Date("2026-12-01"), endDate: new Date("2026-12-31"), status: "ENDED"
    }
  });
}

async function snapshots(page: Page, info: TestInfo, name: string) {
  for (const [width, height] of [[1366, 768], [390, 844], [320, 740]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (name === "average") {
      await expect(page.locator(".rankings-panel .score-column").last()).toBeInViewport({ ratio: 1 });
      if (width < 768) await expect(page.locator(".board-attendance").first()).toHaveText("队内出勤 3 场");
    }
    await page.screenshot({ path: info.outputPath(`${name}-${width}.png`), animations: "disabled" });
  }
  await page.setViewportSize({ width: 1366, height: 768 });
}

async function comparePayloads(page: Page, seasonId: string, info: TestInfo) {
  const result = await page.evaluate(async (id) => {
    const read = async (path: string) => {
      const res = await fetch(path);
      if (!res.ok) throw new Error(path + " failed with " + res.status);
      return res.text();
    };
    const [all, summary] = await Promise.all([
      read("/api/matchdays?seasonId=" + id), read("/api/admin/matchdays?seasonId=" + id)
    ]);
    const bytes = (text: string) => new TextEncoder().encode(text).length;
    const data = JSON.parse(summary) as AdminMatchPage;
    return {
      rows: JSON.parse(all).length, total: data.total, pageRows: data.matches.length,
      fullBytes: bytes(all), pageBytes: bytes(summary),
      privateFields: /rawText|draftAssignments|trialPlayers|exceptionConfirmed|participantCorrections/.test(summary)
    };
  }, seasonId);
  expect(result).toMatchObject({ rows: 12, total: 12, pageRows: 8, privateFields: false });
  expect(result.pageBytes).toBeLessThan(result.fullBytes / 3);
  await info.attach("dashboard-payloads", { body: JSON.stringify(result), contentType: "application/json" });
  console.log("Dashboard JSON bytes", result);
}

test("admin pages filter matches, reject stale deletion and recover from the last page", async ({ page }, info) => {
  const fixture = await season();
  const ids = Array.from({ length: 12 }, () => randomUUID());
  try {
    await db.matchDay.createMany({
      data: ids.map((id, i) => ({
        id, seasonId: fixture.id, date: new Date(Date.UTC(2026, 11, i + 1)),
        type: i === 10 ? "EXTERNAL" : "INTERNAL",
        internalFormat: i % 2 ? "FOUR_TEAM" : "THREE_TEAM",
        parseStatus: i === 11 ? "CONFIRMED" : i === 10 ? "FAILED" : i === 9 ? "PARSED" : "PENDING",
        confirmedAt: i === 11 ? new Date() : null,
        rawText: "模拟赛后记录，第一节红队进球。".repeat(40)
      }))
    });
    await db.internalGame.create({ data: {
      matchDayId: ids[11], sectionNo: 1, teamA: "RED", teamB: "GREEN", scoreA: 0, scoreB: 0
    } });
    for (const path of ["/api/admin/dashboard", "/api/admin/matchdays"]) {
      expect((await page.request.get(path)).status()).toBe(401);
    }
    const calls: string[] = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith("/api/")) calls.push(path);
    });
    await signInAdmin(page);
    await expect(page.locator(".matches-list .ant-table-row").first()).toBeVisible();
    expect(calls).not.toContain("/api/matchdays");
    expect(calls).not.toContain("/api/players");
    await page.goto("/admin?seasonId=" + fixture.id);
    const rows = page.locator(".matches-list .ant-table-row");
    await expect(rows).toHaveCount(8);
    await expect(rows.first()).toContainText(fixture.name);
    await expect(rows.first().getByRole("link", { name: "战报" })).toHaveAttribute("href", "/matchdays/" + ids[11] + "/share");
    await expect(rows.nth(1).getByRole("link", { name: "检查录入" })).toHaveAttribute("href", "/matchdays/external?edit=" + ids[10]);
    await expect(rows.nth(2).getByRole("link", { name: "去确认" })).toHaveAttribute("href", "/matchdays/" + ids[9] + "/confirm");
    await snapshots(page, info, "worklist");
    await comparePayloads(page, fixture.id, info);

    const statuses = page.getByRole("group", { name: "比赛状态" });
    await statuses.getByRole("button", { name: /待处理/ }).click();
    await expect(page.locator(".match-management")).toContainText("共 11 场");
    await page.getByLabel("筛选比赛日期").fill("2026-12-11");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("解析失败");
    await page.getByLabel("筛选比赛日期").clear();
    await page.locator(".match-scope .ant-select").nth(1).click();
    await page.locator(".ant-select-dropdown").getByText("队外赛", { exact: true }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("解析失败");
    await page.locator(".match-scope .ant-select").nth(1).click();
    await page.locator(".ant-select-dropdown").getByText("全部赛制", { exact: true }).click();
    await statuses.getByRole("button", { name: /待解析/ }).click();
    await expect(page.locator(".match-management")).toContainText("共 9 场");
    await page.locator(".matches-list .ant-pagination-item-2").click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("2026-12-01");
    await page.reload();
    await expect(rows.first()).toContainText("2026-12-01");
    await db.matchDay.update({ where: { id: ids[0] }, data: { rawText: "其他管理员刚完成的修改" } });

    async function deleteLast() {
      await rows.first().getByRole("button", { name: /删\s*除/ }).click();
      const write = page.waitForResponse((res) => res.request().method() === "DELETE");
      const reload = page.waitForResponse((res) => res.url().includes("/api/admin/matchdays?"));
      await page.getByRole("button", { name: "确认删除" }).click();
      await reload;
      return (await write).status();
    }
    expect(await deleteLast()).toBe(409);
    await expect(page.getByText(/这场比赛已被更新/)).toBeVisible();
    expect(await db.matchDay.findUnique({ where: { id: ids[0] } })).toMatchObject({ rawText: "其他管理员刚完成的修改" });
    expect(await deleteLast()).toBe(200);
    await expect(rows).toHaveCount(8);
    await expect(page.locator(".matches-list .ant-pagination")).toBeHidden();
    expect(await db.matchDay.count({ where: { seasonId: fixture.id } })).toBe(11);
  } finally {
    await db.season.delete({ where: { id: fixture.id } });
  }
});

test("rankings load once, keep original ranks and retain a historical season across profile navigation", async ({ page }, info) => {
  const fixture = await season();
  const names = ["顾远", "林川"].map((name) => name + randomUUID().slice(0, 4));
  try {
    const [first, second] = await Promise.all(names.map((name, i) =>
      db.player.create({ data: { name, jerseyNumber: i ? 7 : 17, position: i ? "门将" : "前锋" } })));
    for (let i = 0; i < 3; i++) {
      const date = new Date(Date.UTC(2026, 11, 5 + i));
      await db.matchDay.create({ data: {
        seasonId: fixture.id, type: "INTERNAL", date, parseStatus: "CONFIRMED", confirmedAt: date,
        rawText: "不应随精简视图发送的录入内容",
        assignments: { create: [first, second].map(({ id }) => ({ playerId: id, teamColor: "RED" })) },
        goalEvents: { create: [first, second].map(({ id }, j) =>
          ({ matchType: "INTERNAL", teamColor: "RED", scorerId: id, count: j ? 1 : 2 })) },
        playerPoints: { create: [first, second].map(({ id }, j) =>
          ({ playerId: id, totalPoints: j ? 3 : 1, basePoints: j ? 3 : 1 })) }
      } });
    }
    await signInAdmin(page);
    const base = "/api/stats/season/" + fixture.id;
    const requests: string[] = [];
    page.on("request", (req) => { if (req.url().includes(base + "/")) requests.push(new URL(req.url()).pathname); });
    await page.goto("/rankings?seasonId=" + fixture.id + "&board=goals");
    const search = page.getByLabel("榜单内搜索");
    await search.fill("#7");
    const row = page.locator(".rankings-panel tr").filter({ hasText: second.name });
    await expect(row.locator(".rank-number")).toHaveText("2");
    await expect(page.locator(".rankings-panel")).not.toContainText(first.name);
    await search.clear();
    for (const board of ["总数据", "门将榜"]) {
      await page.getByRole("tab", { name: board }).click();
      await expect(page.getByRole("columnheader", { name: "队内助攻" })).toBeVisible();
      await page.setViewportSize({ width: 390, height: 844 });
      const open = page.getByRole("button", { name: "展开" + second.name + "的更多数据" });
      await open.click();
      const details = page.locator(".board-breakdown:visible");
      await expect(details.locator("div").filter({ hasText: "队内进球" }).locator("dd")).toHaveText("3");
      await expect(details.locator("div").filter({ hasText: "场均积分" }).locator("dd")).toHaveText("3.00");
      await expect(details.locator("dt")).toHaveCount(board === "总数据" ? 11 : 4);
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        await expect.poll(() => page.locator(".rankings-panel .ant-table-content").evaluate(
          (el) => el.scrollWidth <= el.clientWidth
        )).toBe(true);
        await page.screenshot({ path: info.outputPath((board === "总数据" ? "totals-" : "keeper-") + width + ".png"),
          animations: "disabled" });
      }
      await page.getByRole("button", { name: "收起" + second.name + "的更多数据" }).click();
      await expect(details).toHaveCount(0);
      await page.setViewportSize({ width: 1366, height: 768 });
      await expect(page.getByRole("columnheader", { name: "队内助攻" })).toBeVisible();
    }
    await page.getByRole("tab", { name: "场均" }).click();
    await page.getByText("队内场均积分", { exact: true }).click();
    await expect(row.locator(".rank-number")).toHaveText("1");
    await expect(row).toContainText("3.00");
    expect(requests).toEqual([base + "/players"]);
    await snapshots(page, info, "average");
    const detail = page.waitForResponse((res) => res.url().includes(base + "/player/" + second.id + "?view=summary"));
    await row.getByRole("link").click();
    expect(await (await detail).text()).not.toMatch(/rawText|draftAssignments|exceptionConfirmed/);
    await expect(page.locator(".profile-heading")).toContainText(second.name);
    await expect(page.locator(".player-log .ant-table-row")).toHaveCount(3);
    await page.getByRole("link", { name: "返回赛季榜单" }).click();
    await expect(row.locator(".rank-number")).toHaveText("1");
    expect(new URL(page.url()).searchParams.get("seasonId")).toBe(fixture.id);
    expect(new URL(page.url()).searchParams.get("board")).toBe("pointsPerInternalAppearance");
  } finally {
    await db.season.delete({ where: { id: fixture.id } });
    await db.player.deleteMany({ where: { name: { in: names } } });
  }
});

test("admin retries a failed list independently and keeps an unsaved logo through a refresh", async ({ page }) => {
  await page.route("**/api/admin/matchdays", (route) =>
    route.fulfill({ status: 503, json: { message: "临时无法读取比赛" } }), { times: 1 });
  await signInAdmin(page);
  const section = page.locator(".match-management");
  await expect(section.getByText("临时无法读取比赛")).toBeVisible();
  await section.getByRole("button", { name: /重\s*试/ }).click();
  await expect(section.locator(".matches-list")).toBeVisible();
  const panel = page.locator(".team-brand-settings-panel");
  const save = panel.getByRole("button", { name: /保存 Logo/ });
  await expect(save).toBeDisabled();
  const file = await sharp({ create: { width: 112, height: 112, channels: 3, background: "#2154a1" } }).png().toBuffer();
  await panel.locator('input[type="file"]').setInputFiles({ name: "fixture.png", mimeType: "image/png", buffer: file });
  await expect(save).toBeEnabled();
  await expect(panel.getByRole("img", { name: "球队 Logo 预览" })).toHaveAttribute("src", /variant=logo/);
  const refresh = page.waitForResponse((res) => res.url().endsWith("/api/admin/dashboard"));
  await page.getByRole("button", { name: /刷\s*新/ }).click();
  await refresh;
  await expect(panel.getByText(/新图片尚未保存/)).toBeVisible();
  await expect(save).toBeEnabled();
  await page.route("**/api/team-settings", (route) =>
    route.fulfill({ status: 503, json: { message: "球队设置暂不可用" } }), { times: 1 });
  await save.click();
  await expect(page.getByText("球队设置暂不可用")).toBeVisible();
  await expect(panel.getByText(/新图片尚未保存/)).toBeVisible();
  await panel.getByRole("button", { name: /撤\s*销/ }).click();
  await expect(save).toBeDisabled();
});
