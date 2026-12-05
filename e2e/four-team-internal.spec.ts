import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";

const prisma = new PrismaClient({ datasources: { db: { url: process.env.E2E_DATABASE_URL } } });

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

test("four-team internal match parses, confirms and awards 4/3/2/1 points", async ({ page }) => {
  const tag = randomUUID().slice(0, 8);
  const names = {
    red: `红队球员${tag}`,
    green: `绿队球员${tag}`,
    blue: `蓝队球员${tag}`,
    white: `白队球员${tag}`
  };
  const players = await Promise.all(
    Object.values(names).map((name) => prisma.player.create({ data: { name } }))
  );
  const season = await prisma.season.create({
    data: { name: `四队 E2E ${tag}`, startDate: new Date("2026-12-01"), endDate: new Date("2026-12-31") }
  });
  const match = await prisma.matchDay.create({
    data: {
      seasonId: season.id,
      date: new Date("2026-12-05"),
      type: "INTERNAL",
      internalFormat: "FOUR_TEAM",
      assignments: {
        create: [
          { playerId: players[0].id, teamColor: "RED" },
          { playerId: players[1].id, teamColor: "GREEN" },
          { playerId: players[2].id, teamColor: "BLUE" },
          { playerId: players[3].id, teamColor: "WHITE" }
        ]
      }
    }
  });

  try {
    await login(page);
    await page.goto("/matchdays/internal-four");
    await expect(page.getByRole("heading", { name: "队内四队录入" })).toBeVisible();
    await expect(page.getByText("绿队", { exact: true })).toBeVisible();

    const rawText = [
      `第一节红绿1:0${names.red}进球`,
      `第二节红蓝1:0${names.red}进球`,
      `第三节红白1:0${names.red}进球`,
      `第四节绿蓝1:0${names.green}进球`,
      `第五节绿白1:0${names.green}进球`,
      `第六节蓝白1:0${names.blue}进球`
    ].join("\n");
    const parseResponse = await page.request.post(`/api/matchdays/${match.id}/parse`, {
      data: { matchType: "INTERNAL", internalFormat: "FOUR_TEAM", rawText }
    });
    expect(parseResponse.ok()).toBeTruthy();

    await page.goto(`/matchdays/${match.id}/confirm`);
    await expect(page.getByText("队内赛（四队）", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "确认入库", exact: true }).click();
    await page.waitForURL(`**/matchdays/${match.id}/share`);

    const results = await prisma.teamMatchdayResult.findMany({
      where: { matchDayId: match.id },
      orderBy: { rank: "asc" }
    });
    expect(results.map((row) => [row.teamColor, row.seasonPointsAwarded])).toEqual([
      ["RED", 4],
      ["GREEN", 3],
      ["BLUE", 2],
      ["WHITE", 1]
    ]);
    const points = await prisma.playerMatchdayPoint.findMany({ where: { matchDayId: match.id } });
    expect(points.map((row) => row.basePoints).sort((a, b) => b - a)).toEqual([4, 3, 2, 1]);
    await expect(page.locator(".match-share-table thead").getByText("绿队", { exact: true })).toBeVisible();
  } finally {
    await prisma.matchDay.deleteMany({ where: { seasonId: season.id } });
    await prisma.season.delete({ where: { id: season.id } });
    await prisma.player.deleteMany({ where: { id: { in: players.map((player) => player.id) } } });
  }
});
