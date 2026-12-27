import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { signInAdmin } from "./support/admin";

const db = new PrismaClient({ datasources: { db: { url: process.env.E2E_DATABASE_URL } } });
test.afterAll(() => db.$disconnect());

test("per-photo saves preserve other drafts and a changed photo rolls back the complete batch", async ({ page }) => {
  const prefix = randomUUID();
  const ids = ["a", "b", "c"].map((letter) => prefix + letter);
  try {
    await db.teamPhoto.createMany({
      data: ids.map((id, index) => ({ id, imageUrl: "/icon.svg", caption: "训练 " + index, sortOrder: index - 100 }))
    });
    await signInAdmin(page);
    let reads = 0;
    page.on("request", (request) => {
      if (request.url().endsWith("/api/team-photos?all=1")) reads++;
    });
    await page.goto("/team-photos");
    const row = (index: number) => page.locator(`.photos-list tr[data-row-key="${ids[index]}"]`);
    const caption = (index: number) => row(index).getByLabel("展示文案");
    await caption(0).fill("上午训练");
    await caption(1).fill("下午训练");
    await row(0).getByRole("button", { name: /保\s*存/ }).click();
    await expect(page.getByText("1 张未保存")).toBeVisible();
    await expect(caption(1)).toHaveValue("下午训练");
    expect((await db.teamPhoto.findUniqueOrThrow({ where: { id: ids[0] } })).caption).toBe("上午训练");
    expect((await db.teamPhoto.findUniqueOrThrow({ where: { id: ids[1] } })).caption).toBe("训练 1");
    expect(reads).toBe(1);

    await row(2).getByRole("switch").click();
    await db.teamPhoto.update({ where: { id: ids[2] }, data: { caption: "另一位管理员修改" } });
    const batch = page.getByRole("button", { name: /保存全部/ });
    const pending = page.waitForResponse((res) => res.url().endsWith("/api/team-photos") && res.request().method() === "PATCH");
    await batch.click();
    expect((await pending).status()).toBe(409);
    await expect(row(2).getByRole("button", { name: "核对更新" })).toBeVisible();
    await expect(caption(1)).toHaveValue("下午训练");
    await expect(batch).toBeDisabled();
    expect((await db.teamPhoto.findUniqueOrThrow({ where: { id: ids[1] } })).caption).toBe("训练 1");
    await row(2).getByRole("button", { name: "撤销修改" }).click();
    await expect(caption(2)).toHaveValue("另一位管理员修改");
    await row(2).getByRole("switch").click();
    await batch.click();
    await expect(batch).toBeHidden();
    expect((await db.teamPhoto.findUniqueOrThrow({ where: { id: ids[1] } })).caption).toBe("下午训练");
    expect(await db.teamPhoto.findUnique({ where: { id: ids[2] } })).toMatchObject({
      caption: "另一位管理员修改", isActive: false
    });
    expect(reads).toBe(2);
  } finally {
    await db.teamPhoto.deleteMany({ where: { id: { in: ids } } });
  }
});
