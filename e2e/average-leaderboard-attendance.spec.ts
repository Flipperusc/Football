import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";

const prisma = new PrismaClient({ datasources: { db: { url: process.env.E2E_DATABASE_URL } } });
const chineseDigits = "甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳";

type Fixture = {
  names: { short: string; regular: string };
  ids: Record<"short" | "regular", string>;
  seasonId: string;
  players: { id: string }[];
};

function suffix() {
  return [...randomUUID().slice(0, 8)]
    .map((char) => chineseDigits[Number.parseInt(char, 16)])
    .join("");
}

async function createFixture(withRegular: boolean): Promise<Fixture> {
  const tag = suffix();
  const names = withRegular
    ? { short: `短勤${tag}`, regular: `达标${tag}` }
    : { short: `短勤${tag}`, regular: `空榜${tag}` };
  const players = await Promise.all(
    Object.values(names).map((name) => prisma.player.create({ data: { name } }))
  );
  const season = await prisma.season.create({
    data: { name: `场均门槛 E2E ${tag}`, startDate: new Date("2026-12-01"), endDate: new Date("2026-12-31") }
  });
  const ids = {
    short: players[0].id,
    regular: players[1].id
  };

  for (let index = 0; index < 3; index += 1) {
    const date = new Date(`2026-12-0${index + 1}T00:00:00Z`);
    const assignedPlayers = index < 2
      ? players.slice(0, withRegular ? 2 : 1)
      : withRegular ? [players[1]] : [];
    const match = await prisma.matchDay.create({
      data: {
        seasonId: season.id,
        date,
        type: "INTERNAL",
        parseStatus: "CONFIRMED",
        confirmedAt: date,
        assignments: {
          create: assignedPlayers.map((player, playerIndex) => ({
            playerId: player.id,
            teamColor: playerIndex === 0 ? "RED" : "BLUE"
          }))
        }
      }
    });
    const scorerId = index < 2 ? ids.short : withRegular ? ids.regular : undefined;
    if (scorerId) {
      await prisma.goalEvent.create({
        data: {
          matchDayId: match.id,
          matchType: "INTERNAL",
          teamColor: "RED",
          scorerId,
          scorerRosterTeam: "RED",
          count: 1
        }
      });
    }
  }

  return { names, ids, seasonId: season.id, players };
}

async function cleanup(data: Fixture) {
  await prisma.matchDay.deleteMany({ where: { seasonId: data.seasonId } });
  await prisma.season.delete({ where: { id: data.seasonId } });
  await prisma.player.deleteMany({ where: { id: { in: data.players.map((player) => player.id) } } });
}

async function login(page: Page) {
  const response = await page.request.post("/api/admin/login", {
    data: { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD }
  });
  expect(response.ok()).toBeTruthy();
  if (process.env.E2E_USE_BUILD === "1") {
    await page.context().setExtraHTTPHeaders({ Cookie: response.headers()["set-cookie"].split(";")[0] });
  }
}

test.afterAll(async () => {
  await prisma.$disconnect();
});

test("average leaderboards ignore players with fewer than three appearances", async ({ page }) => {
  const data = await createFixture(true);
  try {
    await login(page);

    const rankings = await (await page.request.get(`/api/stats/season/${data.seasonId}/rankings`)).json();
    expect(rankings.goalsPerAppearance.map((row: { playerId: string }) => row.playerId)).toEqual([data.ids.regular]);

    const stats = await (await page.request.get(`/api/stats/season/${data.seasonId}/players`)).json();
    expect(stats.find((row: { playerId: string }) => row.playerId === data.ids.short)).toMatchObject({
      totalAppearances: 2,
      goalsPerAppearance: 1
    });

    await page.goto(`/rankings?seasonId=${data.seasonId}`);
    await page.getByRole("tab", { name: "场均" }).click();
    const table = page.locator(".ant-table-wrapper").filter({ hasText: "场均进球" }).last();
    await expect(table).toContainText(data.names.regular);
    await expect(table).not.toContainText(data.names.short);

    await page.goto(`/?season=${data.seasonId}#rankings`);
    await page.getByRole("tab", { name: "场均进球" }).click();
    const board = page.locator(".public-ranking-board");
    await expect(board).toContainText(data.names.regular);
    await expect(board).not.toContainText(data.names.short);

    // An ineligible player can still be found from the home page.
    await page.getByLabel("查找球员", { exact: true }).fill(data.names.short);
    await page.getByRole("option", { name: data.names.short, exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText(data.names.short);
    expect(new URL(page.url()).searchParams.get("player")).toBe(data.ids.short);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByRole("tab", { name: "场均进球" })).toHaveAttribute("aria-selected", "true");
    await expect(board).not.toContainText(data.names.short);

    await page.getByRole("button", { name: "规则", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "榜单规则" });
    await expect(dialog.getByRole("heading", { name: "场均进球", exact: true })).toBeVisible();
    await dialog.getByText("队内赛", { exact: true }).click();
    await dialog.getByRole("button", { name: "场均积分", exact: true }).click();
    await expect(dialog).toContainText("出勤不少于 3 次");
  } finally {
    await cleanup(data);
  }
});

test("average leaderboards show a clear empty state below the attendance threshold", async ({ page }) => {
  const data = await createFixture(false);
  try {
    await login(page);

    await page.goto(`/rankings?seasonId=${data.seasonId}`);
    await page.getByRole("tab", { name: "场均" }).click();
    await expect(page.getByText("暂无球员达到 3 场出勤门槛")).toBeVisible();

    await page.goto(`/?season=${data.seasonId}#rankings`);
    await page.getByRole("tab", { name: "场均进球" }).click();
    await expect(page.getByText("暂无球员达到 3 场出勤门槛")).toBeVisible();
  } finally {
    await cleanup(data);
  }
});
