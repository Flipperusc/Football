import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { choose, signInAdmin } from "./support/admin";

const db = new PrismaClient({ datasources: { db: { url: process.env.E2E_DATABASE_URL } } });
test.afterAll(() => db.$disconnect());

async function fixture() {
  const mark = randomUUID().slice(0, 6);
  const season = await db.season.create({
    data: { name: "周末联赛 " + mark, startDate: new Date("2026-12-01"), endDate: new Date("2027-02-28") }
  });
  const player = await db.player.create({ data: { name: "李恒" + mark } });
  return { season, player, async cleanup() {
    await db.season.delete({ where: { id: season.id } });
    await db.player.delete({ where: { id: player.id } });
  } };
}

test("save an empty-text draft once, resume, retry loading, and protect a later edit", async ({ page }, info) => {
  const { season, player, cleanup } = await fixture();
  try {
    await signInAdmin(page);
    await page.goto("/matchdays/external");
    await choose(page, /赛季/, season.name);
    await choose(page, /出勤名单/, player.name);
    await page.getByLabel(/日期/).fill("2026-12-22");
    let parseCalls = 0;
    page.on("request", (req) => { if (new URL(req.url()).pathname.endsWith("/parse")) parseCalls++; });
    const draft = page.getByRole("button", { name: "保存草稿" });
    await page.getByRole("button", { name: "保存并解析" }).click();
    await expect(page.getByText("请填写赛后文本后再解析")).toBeVisible();
    await draft.click();
    await expect(page.getByText("正在编辑待解析的比赛")).toBeVisible();
    const match = await db.matchDay.findFirstOrThrow({ where: { seasonId: season.id }, include: { assignments: true } });
    expect(match).toMatchObject({ parseStatus: "PENDING", rawText: "", assignments: [{ playerId: player.id }] });
    await expect(page).toHaveURL(new RegExp("edit=" + match.id + "$"));
    await page.getByLabel(/赛后文本/).fill("第一版赛后纪要");
    const saved = page.waitForResponse((res) => res.request().method() === "PATCH");
    await draft.click();
    expect((await saved).ok()).toBeTruthy();
    expect(parseCalls).toBe(0);
    expect(await db.matchDay.count({ where: { seasonId: season.id } })).toBe(1);
    expect(await db.matchParseResult.count({ where: { matchDayId: match.id } })).toBe(0);

    await page.getByRole("link", { name: "查看待解析比赛" }).click();
    await expect(page).toHaveURL(/status=PENDING/);
    const url = `/api/matchdays/${match.id}`;
    await page.route("**" + url + "?view=entry", (route) =>
      route.fulfill({ status: 503, json: { message: "临时不可用" } }), { times: 1 });
    await page.locator(`tr[data-row-key="${match.id}"]`).getByRole("link", { name: "继续录入" }).click();
    await expect(page.getByText("无法打开比赛录入")).toBeVisible();
    await expect(draft).toHaveCount(0);
    await page.getByRole("button", { name: /重\s*试/ }).click();
    await expect(page.getByLabel(/赛后文本/)).toHaveValue("第一版赛后纪要");
    const before = await db.matchDay.findUniqueOrThrow({ where: { id: match.id } });
    await db.matchDay.update({ where: { id: match.id }, data: { rawText: "另一位管理员的内容" } });
    await page.getByLabel(/赛后文本/).fill("我正在编辑的内容");
    const conflict = page.waitForResponse((res) => res.request().method() === "PATCH");
    await draft.click();
    expect((await conflict).status()).toBe(409);
    await expect(page.getByText("未能保存，输入已保留")).toBeVisible();
    await expect(page.getByLabel(/赛后文本/)).toHaveValue("我正在编辑的内容");
    await expect(draft).toBeDisabled();
    await page.setViewportSize({ width: 390, height: 844 });
    await draft.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("draft-390.png"), animations: "disabled" });
    const staleParse = await page.evaluate(async ({ url, version }) => {
      const response = await fetch(url + "/parse", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText: "旧页面内容", matchType: "EXTERNAL", matchDayVersion: version })
      });
      return { status: response.status, code: (await response.json()).code };
    }, { url, version: before.updatedAt.toISOString() });
    expect(staleParse).toEqual({ status: 409, code: "MATCH_DAY_CHANGED" });
    expect(await db.matchDay.findUniqueOrThrow({ where: { id: match.id } })).toMatchObject({
      rawText: "另一位管理员的内容", parseStatus: "PENDING"
    });
    await page.goto("/matchdays/external?edit=missing-" + match.id);
    await expect(page.getByText("无法打开比赛录入")).toBeVisible();
    await expect(draft).toHaveCount(0);
  } finally {
    await cleanup();
  }
});

test("ignore stale results on saved drafts and retry the version from a failed parse", async ({ page }) => {
  const { season, player, cleanup } = await fixture();
  try {
    const match = await db.matchDay.create({ data: {
      type: "EXTERNAL", seasonId: season.id, date: new Date("2026-12-18"),
      rawText: "新草稿", assignments: { create: { playerId: player.id, teamColor: "EXTERNAL" } },
      parseResults: { create: {
        status: "SUCCESS", rawText: "旧内容", modelName: "test", parsedJson: { matchType: "external", events: [] }
      } }
    } });
    await signInAdmin(page);
    const path = "/matchdays/" + match.id;
    await page.goto(path + "/confirm");
    await expect(page.getByText("当前比赛还没有可确认的解析结果")).toBeVisible();
    await page.getByRole("link", { name: "返回录入" }).click();
    await page.getByLabel(/赛后文本/).fill("队外赛，双方0比0战平");
    const parsePath = "/api" + path + "/parse";
    await page.route((url) => url.pathname === parsePath, async (route) => {
      const failed = await db.matchDay.update({ where: { id: match.id }, data: { parseStatus: "FAILED" } });
      await route.fulfill({
        status: 504, headers: { "X-Match-Day-Version": failed.updatedAt.toISOString() },
        json: { code: "AI_TIMEOUT", message: "解析暂时超时" }
      });
    }, { times: 1 });
    await page.getByRole("button", { name: "保存并解析" }).click();
    await expect(page.getByText("解析未完成，比赛信息已保存")).toBeVisible();
    const receipt = page.waitForResponse((res) => new URL(res.url()).pathname === parsePath);
    await page.getByRole("button", { name: "重新解析", exact: true }).click();
    const parsed = await (await receipt).json();
    const saved = await db.matchDay.findUniqueOrThrow({ where: { id: match.id } });
    expect(parsed).toEqual({ updatedAt: saved.updatedAt.toISOString(), usedFallback: true });
    await expect(page).toHaveURL(new RegExp(path + "/confirm$"));
    await expect(page.getByRole("button", { name: "确认入库" })).toBeEnabled();
    expect(await db.matchDay.count({ where: { seasonId: season.id } })).toBe(1);
    await db.matchDay.update({ where: { id: match.id }, data: { parseStatus: "CONFIRMED", confirmedAt: new Date() } });
    await page.getByRole("button", { name: "返回修改" }).click();
    await expect(page.getByText("正在修改已入库的比赛")).toBeVisible();
    await expect(page.getByRole("button", { name: "保存草稿" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "保存修改并重新解析" })).toBeEnabled();
  } finally {
    await cleanup();
  }
});
