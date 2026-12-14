import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test, expect, type Page, type TestInfo } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { getInternalSchedule, type InternalFormat, type InternalTeamColor } from "../lib/internal-match";
import { calculateTeamResults } from "../lib/stats/calculate";

const db = new PrismaClient({ datasources: { db: { url: process.env.E2E_DATABASE_URL } } });
test.afterAll(() => db.$disconnect());

async function saveImage(page: Page, label: string, info: TestInfo, name: string) {
  const download = page.waitForEvent("download");
  await page.getByText(label, { exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toContain("灵眸GPU");
  if (label === "保存海报") expect(file.suggestedFilename()).toMatch(/2026-12-13-(三|四)队队内赛-海报\.png$/);
  else expect(file.suggestedFilename()).toBe("灵眸GPU-赛后战报-2026-12-13.png");
  await file.saveAs(info.outputPath(name + ".png"));
  const bytes = await readFile(await file.path());
  const metadata = await sharp(bytes).metadata();
  expect(metadata.format).toBe("png");
  await sharp(bytes).raw().toBuffer();
  return { bytes, ...metadata };
}

async function fixture(seasonId: string, format: InternalFormat, ids: string[]) {
  const matchDayId = randomUUID();
  const games = getInternalSchedule(format).map(([a, b], index) => ({
    matchDayId, sectionNo: index + 1, teamA: a.toUpperCase() as InternalTeamColor,
    teamB: b.toUpperCase() as InternalTeamColor, scoreA: index === 3 ? 0 : 1, scoreB: 0
  }));
  // Save a complete, confirmed order even when the green/blue draw requires a manual decision.
  const results = calculateTeamResults(games, format).map((row) => ({ ...row, needsManualReview: false }));
  await db.matchDay.create({ data: {
    id: matchDayId, seasonId, type: "INTERNAL", internalFormat: format, date: new Date("2026-12-13"),
    parseStatus: "CONFIRMED", confirmedAt: new Date(), rawText: "内部原文",
    awards: { create: { name: "最佳后卫", playerId: ids[2], note: "内部备注" } },
    teamResults: { create: results }
  } });
  for (const game of games) {
    const { id } = await db.internalGame.create({ data: game });
    if (game.scoreA) await db.goalEvent.create({ data: {
      matchDayId, internalGameId: id, matchType: "INTERNAL", teamColor: game.teamA,
      scorerId: game.sectionNo <= 3 ? ids[0] : ids[2], assistPlayerId: ids[1], count: game.scoreA
    } });
  }
  return { matchDayId, results };
}

test("three- and four-team reports download the previewed portrait and the full table on phone and desktop", async ({ page }, info) => {
  const season = await db.season.create({ data: {
    name: "2026 冬季联赛", startDate: new Date("2026-11-01"), endDate: new Date("2026-12-31")
  } });
  const tag = Array.from(randomUUID().slice(0, 2), (digit) => "林陆陈周许何刘苏李高吴郭唐曹孙杨"[parseInt(digit, 16)]).join("");
  const ids: string[] = [];
  try {
    for (const name of ["宇", "杰", "晨"]) {
      const player = await db.player.create({ data: { name: tag + name } });
      ids.push(player.id);
    }
    for (const format of ["THREE_TEAM", "FOUR_TEAM"] as const) {
      const { matchDayId, results } = await fixture(season.id, format, ids);
      const path = "/matchdays/" + matchDayId + "/share";
      const response = await page.request.get("/api/public/matchdays/" + matchDayId);
      expect(response.ok()).toBeTruthy();
      const data = await response.json();
      expect(JSON.stringify(data)).not.toContain("内部");
      expect(data.poster.standings).toEqual(results.map(({ teamColor, matchPoints, rank }) => ({ teamColor, matchPoints, rank })));
      expect(data.poster.highlights).toEqual([
        { label: "本场射手", names: [tag + "宇"], score: "3 球" },
        { label: "本场助攻", names: [tag + "杰"], score: "5 次" },
        { label: "最佳后卫", names: [tag + "晨"] }
      ]);
      for (const width of [390, 1366]) {
        const name = format + "-" + width;
        await page.setViewportSize({ width, height: width === 390 ? 844 : 768 });
        await page.goto(path);
        await page.getByRole("button", { name: "生成海报" }).click();
        const dialog = page.getByRole("dialog", { name: "赛后海报" });
        const image = dialog.getByRole("img", { name: /队内赛赛后海报/ });
        await expect(image).toBeVisible();
        await expect(page.locator(".poster-score-grid strong")).toHaveText(
          ["1 ∶ 0", "1 ∶ 0", "1 ∶ 0", "0 ∶ 0", "1 ∶ 0", "1 ∶ 0"]
        );
        await expect(page.locator(".poster-standings > div")).toHaveCount(results.length);
        if (format === "THREE_TEAM") await expect(page.locator(".match-poster")).not.toContainText("绿队");
        await page.screenshot({ path: info.outputPath(name + "-preview.png"), animations: "disabled" });
        const preview = await image.getAttribute("src");
        const saved = await saveImage(page, "保存海报", info, name + "-poster");
        expect(saved.bytes.equals(Buffer.from(preview!.split(",")[1], "base64"))).toBe(true);
        expect([saved.width, saved.height]).toEqual([1080, 1440]);
        await dialog.getByRole("button", { name: "放大" }).click();
        await expect(image).toHaveCSS("width", "1080px");
        await dialog.getByText("经典战报 · 横版").click();
        const classic = dialog.getByRole("img", { name: /队内赛经典战报/ });
        await expect(classic).toBeVisible();
        await expect(dialog.locator(".poster-preview")).not.toHaveClass(/is-zoomed/);
        await page.screenshot({ path: info.outputPath(name + "-classic-preview.png"), animations: "disabled" });
        const classicPreview = await classic.getAttribute("src");
        const classicFile = await saveImage(page, "保存战报", info, name + "-classic");
        expect(classicFile.bytes.equals(Buffer.from(classicPreview!.split(",")[1], "base64"))).toBe(true);
        await dialog.getByRole("button", { name: "放大" }).click();
        await expect(classic).toHaveCSS("width", classicFile.width + "px");
        await dialog.getByText("新版海报 · 竖版").click();
        await expect(image).toBeVisible();
        expect((await image.getAttribute("src")) === preview).toBe(true);
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
        const table = await saveImage(page, "下载高清图片", info, name + "-table");
        expect(table.bytes.equals(classicFile.bytes)).toBe(true);
        expect(table.width).toBeGreaterThanOrEqual(format === "THREE_TEAM" ? 1920 : 2400);
        expect(table.height).toBeGreaterThan(800);
      }
    }
  } finally {
    await db.season.delete({ where: { id: season.id } });
    await db.player.deleteMany({ where: { id: { in: ids } } });
  }
});

test("draft, external and empty reports never enable the poster action", async ({ page }) => {
  const season = await db.season.create({ data: {
    name: "无战报", startDate: new Date("2026-10-01"), endDate: new Date("2026-10-31")
  } });
  try {
    for (const [type, parseStatus, message] of [
      ["INTERNAL", "PARSED", "比赛不存在或尚未确认"],
      ["INTERNAL", "CONFIRMED", "本场暂无小节记录"],
      ["EXTERNAL", "CONFIRMED", "队外赛暂不生成赛后战报"]
    ] as const) {
      const day = await db.matchDay.create({ data: { type, parseStatus, seasonId: season.id, date: new Date("2026-10-12") } });
      await page.goto("/matchdays/" + day.id + "/share");
      await expect(page.getByText(message)).toBeVisible();
      await expect(page.getByRole("button", { name: "生成海报" })).toBeDisabled();
      await expect(page.getByRole("button", { name: "下载高清图片" })).toBeDisabled();
    }
  } finally {
    await db.season.delete({ where: { id: season.id } });
  }
});

test("poster handles unresolved ranks, a broken logo, long ties and render retry", async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const path = "/api/public/matchdays/poster-edge";
  const response = {
    id: "poster-edge", date: "2026-12-13", type: "INTERNAL", internalFormat: "THREE_TEAM",
    parseStatus: "CONFIRMED", season: { name: "冬季联赛".repeat(12) },
    internalGames: [{ id: "g", sectionNo: 6, teamA: "RED", teamB: "BLUE", scoreA: 0, scoreB: 0 }],
    teamResults: [], goalEvents: [],
    poster: {
      logoUrl: "/uploads/nonexistent-logo.png",
      standings: ["RED", "BLUE", "WHITE"].map(teamColor => ({ teamColor, rank: null as number | null, matchPoints: 1 })),
      highlights: [] as { label: string; names: string[] }[]
    }
  };
  await page.route("**" + path, route => route.fulfill({ json: response }));
  await page.goto("/matchdays/poster-edge/share");
  await page.getByRole("button", { name: "生成海报" }).click();
  const dialog = page.getByRole("dialog", { name: "赛后海报" });
  const art = dialog.locator(".match-poster");
  await expect(dialog.getByRole("img", { name: /队内赛赛后海报/ })).toBeVisible();
  await expect(art).toContainText("名次待核对");
  await expect(art).not.toContainText(/夺冠|本场亮点/);
  await expect(art.locator(".poster-score-grid > div")).toHaveCount(1);
  await expect(art.locator(".poster-heading img")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  response.poster.highlights = [{ label: "最佳后卫", names: Array.from({ length: 36 }, (_, i) => "防守球员" + (i + 1)) }];
  response.poster.standings = ["WHITE", "RED", "BLUE"].map((teamColor, index) =>
    ({ teamColor, rank: index + 1, matchPoints: index === 2 ? 0 : 7 }));
  await page.getByRole("button", { name: "刷新" }).click();
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = () => {
      HTMLCanvasElement.prototype.toDataURL = original;
      throw new Error("Simulated image export failure");
    };
  });
  await page.getByRole("button", { name: "生成海报" }).click();
  await dialog.getByRole("button", { name: "重新生成" }).click();
  await expect(art).toContainText("白队夺冠");
  await expect(art).toContainText("防守球员36");
  const saved = await saveImage(page, "保存海报", info, "long-tie");
  expect(saved.width).toBe(1080);
  expect(saved.height).toBeGreaterThan(1440);
});
