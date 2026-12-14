import { expect, test, type Page } from "@playwright/test";
import { rankingRuleGroups } from "../lib/ranking-rules";

const seasons = ["春", "夏", "秋"].map((name, index) => ({ id: String(index), name: name + "季联赛", status: "ACTIVE" }));
const players = Array.from({ length: 12 }, (_, index) => ({
  id: String(index), name: index === 11 ? "测试球员长姓名不遮住右侧数字" : "队员" + String(index + 1),
  position: index < 2 ? "门将" : "前锋", jerseyNumber: index + 1, status: "ACTIVE"
}));

function overview(seasonId: string) {
  return {
    selectedSeasonId: seasonId, seasons, players, settings: {}, photos: [], matches: [], activities: [],
    stats: players.map((p, index) => ({
      ...p, playerId: p.id, totalGoals: 14 - index, totalAssists: 15 - index, totalAppearances: 4,
      internalSeasonPoints: 14 - index, internalAppearances: index === 0 ? 2 : 3,
      internalGoals: 13 - index, internalAssists: 12 - index, bestDefenderAwards: index % 3,
      externalGoals: 1, externalAssists: 3, externalAppearances: index === 0 ? 2 : 1,
      goalsPerAppearance: (14 - index) / 4
    }))
  };
}

async function chooseScope(page: Page, label: string) {
  await page.locator(".club-ranking-controls").getByText(label, { exact: true }).click();
}

test("public ranking controls fit phone widths and expose all 15 rankings", async ({ page }, info) => {
  await page.route("**/api/public/overview*", (route) => route.fulfill({ json: overview("0") }));
  const tabs = page.locator(".public-ranking-tabs");
  const more = tabs.getByRole("button", { name: /更多榜单/ });
  const choices = page.getByRole("dialog", { name: "更多队内榜单" });
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: width <= 360 ? 800 : 844 });
    await page.goto("/?width=" + width);
    await expect(tabs).toBeVisible();
    await expect(page.getByLabel("查找球员")).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".public-ranking-row").nth(2)).toBeInViewport({ ratio: 1 });
    for (const group of rankingRuleGroups) {
      await chooseScope(page, group.label);
      if (group.scope === "internal") {
        await more.click();
        await choices.getByRole("button", { name: "队内场均进球" }).click();
        await expect(choices).toBeHidden();
        await expect(more).toHaveText("场均进球");
        if (width === 320) await page.screenshot({ path: info.outputPath("narrow.png") });
      }
      const fits = await tabs.locator("button").evaluateAll((buttons) => buttons.every((button) => {
        const rect = button.getBoundingClientRect();
        return rect.width >= 44 && rect.height >= 44 && rect.left >= 0 && rect.right <= innerWidth
          && button.scrollWidth <= button.clientWidth + 1;
      }));
      expect(fits, group.scope + " at " + width).toBeTruthy();
      expect(await tabs.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    }
  }
  for (const group of rankingRuleGroups) {
    await chooseScope(page, group.label);
    for (const rule of group.rules) {
      const direct = tabs.getByRole(group.scope === "internal" ? "button" : "tab", { name: rule.title, exact: true });
      if (await direct.count()) await direct.click();
      else {
        await more.click();
        await choices.getByRole("button", { name: rule.title, exact: true }).click();
        await expect(choices).toBeHidden();
      }
      await expect(page.getByRole("tabpanel", { name: rule.title, exact: true })).toBeVisible();
      if (rule.key === "internal-goals-rate") {
        await expect(page.locator(".public-rank-name").first()).toHaveText("队员2");
      }
    }
  }
  await chooseScope(page, "队内赛");
  await more.click();
  await choices.getByRole("button", { name: "门将榜" }).click();
  await expect(more).toBeFocused();
  await more.click();
  await expect(choices.getByRole("button", { name: "门将榜" })).toHaveAttribute("aria-pressed", "true");
  await expect(choices.getByRole("button", { name: "门将榜" })).toBeFocused();
  await page.screenshot({ path: info.outputPath("more.png") });
  await page.keyboard.press("Escape");
  await expect(choices).toBeHidden();
  await expect(more).toHaveText("门将榜");
  await page.getByRole("button", { name: "规则", exact: true }).click();
  const rules = page.getByRole("dialog", { name: "榜单规则" });
  await expect(rules.getByRole("heading", { name: "门将榜" })).toBeVisible();
  await expect(rules.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(rules).toBeHidden();
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(tabs.getByRole("tab")).toHaveCount(8);
  await expect(tabs.getByRole("tab", { name: "门将榜" })).toHaveAttribute("aria-selected", "true");
  await page.screenshot({ path: info.outputPath("desktop.png") });
});

test("player drawer and out-of-order season loads preserve the selected ranking", async ({ page }) => {
  let fail = true;
  let release!: () => void;
  const first = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/public/overview*", async (route) => {
    const id = new URL(route.request().url()).searchParams.get("seasonId") ?? "0";
    if (id === "1") await first;
    if (fail && id === "0" && route.request().url().includes("seasonId")) {
      fail = false;
      return route.fulfill({ status: 500, json: { message: "暂时无法切换赛季" } });
    }
    return route.fulfill({ json: overview(id) });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("tab", { name: "总助攻榜" }).click();
  await page.getByRole("button", { name: "查看全部 12 人" }).click();
  const eleventh = page.locator(".public-ranking-row").nth(10);
  await eleventh.scrollIntoViewIfNeeded();
  const originalY = await page.evaluate(() => window.scrollY);
  await eleventh.click();
  await expect(page.getByRole("dialog")).toContainText("队员11");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(eleventh).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBe(originalY);
  const select = page.getByLabel("选择赛季", { exact: true });
  const slow = page.waitForResponse(/overview.*seasonId=1/);
  await select.selectOption("1");
  await select.selectOption("2");
  await expect(page).toHaveURL(/season=2/);
  release();
  await slow;
  await expect(select).toHaveValue("2");
  await select.selectOption("0");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("暂时无法切换赛季");
  await expect(select).toHaveValue("2");
  await page.getByRole("button", { name: "重新加载" }).click();
  await expect(page).toHaveURL(/season=0/);
  await expect(page.getByRole("tab", { name: "总助攻榜" })).toHaveAttribute("aria-selected", "true");
});
