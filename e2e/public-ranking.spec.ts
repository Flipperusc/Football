import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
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

test("ranking links, profile positions and browser history agree on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/public/overview*", route => route.fulfill({ json: overview("1") }));
  await page.goto("/?season=1&ranking=internal-goals-rate#rankings");
  const panel = page.getByRole("tabpanel", { name: "队内场均进球" });
  const drawer = page.getByRole("dialog");
  await expect(panel).toBeVisible();
  await expect(page.getByRole("button", { name: /队内场均进球，更多榜单/ })).toBeVisible();
  await expect(panel.locator(".public-rank-context").first()).toContainText("#2");
  await page.getByRole("button", { name: "规则", exact: true }).click();
  const currentRule = page.locator('.public-rules-nav [aria-current="page"]');
  await expect(currentRule).toBeFocused();
  await expect(currentRule).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await panel.locator(".public-ranking-row").first().click();
  await expect(drawer).toHaveAccessibleName("队员2的球员档案");
  await expect(drawer.locator(".profile-totals small")).toHaveText(["第 2 名", "第 2 名", /第 \d+ 名/, "第 2 名"]);
  await page.goBack();
  await expect(drawer).toBeHidden();
  await expect(panel).toBeVisible();
  await page.goForward();
  await expect(drawer.locator("h2")).toHaveText("队员2");
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await chooseScope(page, "队外赛");
  await page.getByRole("tab", { name: "队外助攻榜" }).click();
  await expect(page).toHaveURL(/ranking=external-assists#rankings/);
  await page.reload();
  await expect(page.getByRole("tabpanel", { name: "队外助攻榜" })).toBeVisible();
  await page.goto("/?season=unknown&ranking=unknown&player=unknown");
  await expect(page.getByRole("tabpanel", { name: "总射手榜" })).toBeVisible();
  await expect(page).toHaveURL(/\?season=1$/);
});

test("the homepage recovers from a network failure and loads the sign-in form on demand", async ({ page }) => {
  let offline = true;
  await page.route("**/api/public/overview*", route =>
    offline ? route.abort("failed") : route.fulfill({ json: overview("0") }));
  await page.goto("/?ranking=internal-points");
  await expect(page.locator(".public-alert")).toContainText("请检查网络");
  await expect(page.getByLabel("查找球员", { exact: true })).toBeDisabled();
  offline = false;
  await page.getByRole("button", { name: "重新加载" }).click();
  await expect(page.getByRole("tabpanel", { name: "队内积分榜" })).toBeVisible();
  await expect(page.getByLabel("查找球员", { exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "后台", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "管理员登录" });
  await dialog.getByRole("button", { name: "进入后台" }).click();
  await expect(dialog).toContainText("请输入管理员账号");
  await expect(dialog).toContainText("请输入管理员密码");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.goto("/?admin=login_required");
  await expect(dialog.getByLabel("管理员账号")).toBeVisible();
});

test("player spotlight shows the right kit, scope and expandable match events", async ({ page }, info) => {
  const source = overview("0");
  const entry = { playerId: "0", occurredAt: "2026-12-13T00:00:00Z", matchId: "m", matchLabel: "队内赛" };
  await page.route("**/api/public/overview*", route => route.fulfill({ json: {
    ...source,
    stats: source.stats.map(row => ({ ...row, pointsPerInternalAppearance: row.internalSeasonPoints / row.internalAppearances })),
    players: players.map((p, i) => i === 0 ? { ...p, avatarUrl: "/icon.svg", jerseyNumber: 27 } :
      { ...p, jerseyNumber: null }),
    activities: [
      { ...entry, id: "a", kind: "ASSIST", sectionNo: 3, value: 1, description: "12.13队内赛第三节完成1次助攻", changeLabel: "助攻数 +1" },
      { ...entry, id: "b", kind: "GOAL", sectionNo: 1, value: 2, description: "12.13队内赛第一节进2球", changeLabel: "进球数 +2" }
    ]
  }}));
  const drawer = page.getByRole("dialog");
  for (const width of [320, 390, 1366]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/?season=0&player=0");
    await expect(drawer.locator(".profile-kit b")).toHaveText("27");
    await expect(drawer.locator(".jersey-name")).toHaveText("队员1");
    const jersey = drawer.getByRole("button", { name: "查看球衣正面" });
    await jersey.click();
    await expect(drawer.locator(".jersey-turn")).toHaveAttribute("data-back", "false");
    await drawer.getByRole("button", { name: "查看球衣背面" }).click();
    await expect(drawer.locator(".jersey-turn")).toHaveAttribute("data-back", "true");
    await drawer.locator(".profile-kit img").evaluateAll(images =>
      Promise.all(images.map(image => (image as HTMLImageElement).decode())));
    await expect(drawer.locator(".profile-photo img")).toBeVisible();
    await expect(drawer.locator(".profile-extra strong")).toHaveText(["14", "7.00", "0 次"]);
    await expect(drawer.locator("summary")).toContainText("2 球 · 1 助");
    await drawer.locator("summary").click();
    await expect(drawer.locator("li span")).toHaveText(["第一节进2球", "第三节完成1次助攻"]);
    await drawer.screenshot({ path: info.outputPath("profile-" + width + ".png"), animations: "disabled" });
    await drawer.getByRole("button", { name: "队外赛" }).click();
    await expect(drawer.locator(".profile-metrics strong")).toHaveText(["2", "1", "3"]);
    await expect(drawer.getByText("赛季积分")).toHaveCount(0);
    await expect(drawer.locator(".profile-totals strong")).toHaveText(["14", "15", "4", "3.50"]);
    expect(await drawer.evaluate(node => node.scrollWidth === node.clientWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/?season=0&player=11");
  await expect(drawer.locator(".profile-kit b")).toHaveText("测");
  await expect(drawer.getByRole("button", { name: "查看球衣背面" })).toBeVisible();
  await expect(drawer.getByText("本赛季暂无数据变动")).toBeVisible();
  await expect(drawer.getByText("赛季积分")).toBeVisible();
  expect(await drawer.evaluate(node => node.scrollWidth === node.clientWidth)).toBe(true);
});

test("one shared number can have both a custom shirt name and a number-only shirt", async ({ page }) => {
  const source = overview("0");
  await page.route("**/api/public/overview*", route => route.fulfill({ json: {
    ...source,
    players: players.map((p, index) => index < 2
      ? { ...p, jerseyNumber: 17, jerseyName: index ? "" : "K.Fox" } : p)
  }}));
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/");
  const lookup = page.getByLabel("查找球员", { exact: true });
  const results = page.locator(".club-lookup-item");
  const drawer = page.getByRole("dialog");
  await lookup.fill("k.fox");
  await expect(results).toHaveCount(1);
  await results.click();
  await expect(drawer.locator("h2")).toHaveText("队员1");
  await expect(drawer.locator(".jersey-name")).toHaveText("K.Fox");
  await expect(drawer.locator(".jersey-back b")).toHaveText("17");
  await drawer.locator(".ant-drawer-close").click();
  await expect(drawer).toBeHidden();
  await lookup.fill("#17");
  await expect(results).toHaveCount(2);
  await results.filter({ hasText: "队员2" }).click();
  await expect(drawer.locator("h2")).toHaveText("队员2");
  await expect(drawer.locator(".jersey-back b")).toHaveText("17");
  await expect(drawer.locator(".jersey-name")).toHaveCount(0);
});

test("public search prioritizes numbers and lets teammates recover from empty filters", async ({ page }) => {
  const source = overview("0");
  const roster = [
    { ...players[0], jerseyNumber: 17, position: " 门将 " },
    { ...players[1], jerseyNumber: 7, jerseyName: "River.7" },
    { ...players[2], jerseyNumber: 7, status: "INACTIVE" }
  ];
  await page.route("**/api/public/overview*", route => route.fulfill({ json: { ...source, players: roster } }));
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/");
  const lookup = page.getByLabel("查找球员", { exact: true });
  await lookup.fill("７");
  const results = page.locator(".club-lookup-item");
  await expect(results).toHaveCount(3);
  await expect(results.first()).toContainText("River.7");
  await lookup.fill("＃７");
  await expect(results).toHaveCount(2);
  await page.keyboard.press("Escape");
  const search = page.getByLabel("搜索球员", { exact: true });
  const cards = page.locator(".public-player-card");
  await search.fill("7号");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("队员2");
  await search.fill("队员3");
  await page.getByRole("button", { name: "显示停用球员" }).click();
  await expect(cards).toContainText("停用");
  await search.fill("不存在");
  await page.getByRole("button", { name: "清空筛选" }).click();
  await expect(search).toHaveValue("");
  await expect(cards).toHaveCount(2);
  await page.locator(".public-roster-toolbar .ant-select-selector").click();
  await page.getByRole("option", { name: "门将" }).click();
  await expect(cards).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("a teammate can share just the selected ranking or player on a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const data = overview("1");
  await page.route("**/api/public/overview*", route => route.fulfill({ json: {
    ...data, seasons: data.seasons.map(s => ({ ...s, name: "2026 " + s.name }))
  } }));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "clipboard", { value: undefined });
  });
  await page.goto("/?season=1&ranking=internal-goals-rate&source=private#latest");
  const origin = new URL(page.url()).origin;
  await page.getByRole("button", { name: "分享榜单" }).click();
  await expect(page.getByLabel("榜单链接", { exact: true })).toHaveValue(origin + "/?season=1&ranking=internal-goals-rate#rankings");
  await page.getByRole("button", { name: /完\s*成/ }).click();
  await page.locator(".public-ranking-row").first().click();
  const drawer = page.getByRole("dialog", { name: "队员2的球员档案" });
  await expect(drawer.locator(".player-drawer-season")).toHaveText("2026 夏季联赛");
  expect(await drawer.locator(".ant-drawer-header").evaluate(header => {
    const season = header.querySelector<HTMLElement>(".player-drawer-season")!;
    const buttons = Array.from(header.querySelectorAll("button"), button => button.getBoundingClientRect())
      .sort((a, b) => a.left - b.left);
    return season.clientHeight <= parseFloat(getComputedStyle(season).lineHeight) + 1 &&
      buttons.length === 2 && buttons.every(box => box.width >= 44 && box.height >= 44) && buttons[0].right <= buttons[1].left;
  })).toBe(true);
  await drawer.getByRole("button", { name: "分享球员档案" }).click();
  const link = page.getByLabel("球员档案链接", { exact: true });
  const sharedUrl = origin + "/?season=1&ranking=internal-goals-rate&player=1#rankings";
  await expect(link).toHaveValue(sharedUrl);
  await page.getByRole("button", { name: /完\s*成/ }).click();
  await expect(drawer).toBeVisible();
  await page.goto(sharedUrl);
  await expect(drawer.locator("h2")).toHaveText("队员2");
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("tabpanel", { name: "队内场均进球" })).toBeInViewport();
  await expect(page).toHaveURL(origin + "/?season=1&ranking=internal-goals-rate#rankings");
});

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
    await expect(page.getByRole("button", { name: "分享榜单" })).toBeInViewport({ ratio: 1 });
    expect(await page.locator(".club-ranking-controls").evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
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
  await more.click();
  await choices.getByRole("button", { name: "取消" }).click();
  await expect(choices).toBeHidden();
  await expect(more).toHaveText("门将榜");
  await more.click();
  await expect(choices.getByRole("button", { name: "门将榜" })).toBeFocused();
  await page.mouse.click(5, 5);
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

test("going back to a plain homepage restores the default season and malformed links recover", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 800 });
  await page.route("**/api/public/overview*", route => {
    const id = new URL(route.request().url()).searchParams.get("seasonId") || "0";
    if (id.length > 128) return route.fulfill({ status: 400, json: { message: "赛季参数无效" } });
    const data = overview(id);
    data.stats[0].totalGoals = id === "2" ? 32 : 14;
    return route.fulfill({ json: data });
  });
  await page.goto("/");
  const select = page.getByLabel("选择赛季", { exact: true });
  const leader = page.locator(".public-rank-value").first();
  await expect(select).toHaveValue("0");
  await page.getByRole("link", { name: "球员阵容" }).click();
  await select.selectOption("2");
  await expect(leader).toContainText("32");
  await expect(page).toHaveURL(/season=2#players/);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(select).toHaveValue("0");
  await expect(leader).toContainText("14");
  await page.goForward();
  await expect(select).toHaveValue("2");
  await expect(leader).toContainText("32");
  await page.goto("/?season=" + "x".repeat(200) + "&ranking=all-assists");
  await expect(page).toHaveURL(/\?season=0&ranking=all-assists$/);
  await expect(page.getByRole("tabpanel", { name: "总助攻榜" })).toBeVisible();
  await expect(select).toHaveValue("0");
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
  const started = page.waitForRequest(/overview.*seasonId=1/);
  await select.selectOption("1");
  const slow = await started;
  const cancelled = page.waitForEvent("requestfailed", request => request === slow);
  await select.selectOption("2");
  await expect(page).toHaveURL(/season=2/);
  release();
  await cancelled;
  expect(slow.failure()?.errorText).toContain("ABORTED");
  await expect(select).toHaveValue("2");
  await select.selectOption("0");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("暂时无法切换赛季");
  await expect(select).toHaveValue("2");
  await page.getByRole("button", { name: "重新加载" }).click();
  await expect(page).toHaveURL(/season=0/);
  await expect(page.getByRole("tab", { name: "总助攻榜" })).toHaveAttribute("aria-selected", "true");
});

test("photo cover, namesakes, direct links and roster details survive season changes", async ({ page }, info) => {
  const cover = await sharp({ create: { width: 800, height: 400, channels: 3, background: "#1252a5" } }).png().toBuffer();
  await page.route("**/api/uploads?*", route => route.fulfill({ body: cover, contentType: "image/png" }));
  await page.route("**/api/public/overview*", route => {
    const id = new URL(route.request().url()).searchParams.get("seasonId") ?? "0";
    const source = overview(id);
    const names = ["林峰", "林峰", "欧阳明远"];
    return route.fulfill({ json: {
      ...source,
      seasons: source.seasons.map((season) => ({ ...season, name: season.name + " · 球队联赛常规赛" })),
      stats: source.stats.slice(0, 3).map((player, i) => ({ ...player, name: names[i] })),
      players: source.players.slice(0, 3).map((player, i) => ({ ...player, name: names[i] })),
      photos: [{ id: "cover", imageUrl: "/uploads/team-photos/cover.png", caption: "球队合影" }]
    } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?season=1&player=1");
  const drawer = page.getByRole("dialog");
  const season = page.getByLabel("选择赛季", { exact: true });
  await expect(season).toHaveValue("1");
  await expect(drawer.locator(".public-player-profile")).toContainText("#2");
  await page.reload();
  await expect(drawer.locator(".public-player-profile")).toContainText("#2");
  await drawer.locator(".ant-drawer-close").click();
  await expect(drawer).toBeHidden();
  await expect(page).not.toHaveURL(/player=/);
  await page.getByLabel("查找球员").fill("林峰");
  await page.locator(".club-lookup-item").filter({ hasText: "#1" }).click();
  await expect(drawer.locator(".public-player-profile")).toContainText("#1");
  await drawer.locator(".ant-drawer-close").click();
  await expect(drawer).toBeHidden();
  await page.locator(".public-player-card").filter({ hasText: "#2" }).click();
  await expect(drawer.locator(".public-player-profile")).toContainText("#2");
  await drawer.locator(".ant-drawer-close").click();
  await expect(drawer).toBeHidden();
  await season.selectOption("2");
  await expect(page).toHaveURL(/season=2/);
  await expect(page.getByRole("button", { name: "查看全部 1 张" })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  for (const width of [360, 390, 921, 1001, 1101, 1366]) {
    await page.setViewportSize({ width, height: width === 360 ? 800 : 844 });
    await expect(page.locator(".club-cover")).toHaveJSProperty("naturalWidth", 800);
    await expect(season).toBeInViewport({ ratio: 1 });
    await expect(page.getByLabel("查找球员")).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".public-ranking-row").nth(2)).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width === 390) await page.screenshot({ path: info.outputPath("home-with-photo.png"), animations: "disabled" });
  }
});
