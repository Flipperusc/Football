import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { getDisplayImageUrl } from "../lib/image-url";
import { saveAdminData, signInAdmin } from "./support/admin";

const db = new PrismaClient({ datasources: { db: { url: process.env.E2E_DATABASE_URL } } });
test.afterAll(() => db.$disconnect());
test.use({ viewport: { width: 1366, height: 900 }, hasTouch: true });

test("preview stays local, a large original survives upload, and the cover is independent of gallery order", async ({ page }, info) => {
  const tag = randomUUID().slice(0, 6);
  const before = await db.teamSetting.findUnique({ where: { id: "default" } });
  const errors: string[] = [];
  let uploads = 0;
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (request.url().endsWith("/api/uploads/team-photo")) uploads++;
  });
  const original = await sharp({
    create: { width: 3400, height: 2250, channels: 3, background: "#164799" }
  }).png({ compressionLevel: 0 }).toBuffer();
  expect(original.length).toBeGreaterThan(20 * 1024 * 1024);
  const striped = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#09824d" } })
    .composite([{ input: { create: { width: 1200, height: 400, channels: 3, background: "#f4af24" } }, top: 0, left: 0 }])
    .png().toBuffer();
  const file = { name: "training.png", mimeType: "image/png", buffer: striped };
  const response = (endpoint: string) => page.waitForResponse((r) => r.url().endsWith(endpoint) && r.request().method() !== "GET");
  const dialog = page.getByRole("dialog");
  const chooseFile = (buffer: Buffer) => dialog.locator('input[type="file"]').setInputFiles({ ...file, buffer });
  const savePhoto = async (caption: string) => {
    await dialog.getByLabel("展示文案").fill(caption);
    const saved = response("/api/team-photos");
    await dialog.getByRole("button", { name: "保存照片" }).click();
    const photo = await (await saved).json();
    await expect(dialog).toBeHidden();
    return photo;
  };
  const cover = page.locator(".club-cover");
  try {
    await signInAdmin(page);
    await page.goto("/team-photos");
    const add = page.getByRole("button", { name: "新增照片" });
    await add.click();
    await chooseFile(striped);
    await expect(dialog.getByAltText("裁剪预览")).toBeVisible();
    await dialog.getByRole("button", { name: "1:1" }).click();
    await expect(dialog.getByText("裁剪后 800 × 800")).toBeVisible();
    await dialog.getByRole("slider", { name: "缩放照片" }).press("End");
    await expect(dialog.getByText("裁剪后 200 × 200")).toBeVisible();
    await dialog.getByRole("button", { name: "恢复原图" }).click();
    await expect(dialog.getByText("原图 1200 × 800")).toBeVisible();
    await dialog.getByRole("button", { name: /取\s*消/ }).click();
    await expect(dialog).toBeHidden();
    expect(uploads).toBe(0);

    await add.click();
    await chooseFile(original);
    await expect(dialog.getByText("原图 3400 × 2250")).toBeVisible();
    const first = await savePhoto(tag + " 赛前");
    expect(uploads).toBeGreaterThan(1);
    const full = await page.request.get(getDisplayImageUrl(first.imageUrl));
    expect((await full.body()).equals(original)).toBe(true);

    await add.click();
    await chooseFile(striped);
    await dialog.getByRole("button", { name: "1:1" }).click();
    await page.screenshot({ path: info.outputPath("gallery-editor.png"), animations: "disabled" });
    const second = await savePhoto(tag + " 合影");
    const cropped = await page.request.get(getDisplayImageUrl(second.imageUrl));
    expect(await sharp(await cropped.body()).metadata()).toMatchObject({ width: 800, height: 800 });
    await page.getByRole("button", { name: "从相册选择" }).click();
    await dialog.getByRole("button", { name: tag + " 合影" }).click();
    await page.screenshot({ path: info.outputPath("choose-cover.png"), animations: "disabled" });
    await dialog.getByRole("button", { name: "保存封面" }).click();
    await expect(dialog).toBeHidden();
    await page.reload();
    const panel = page.getByRole("region", { name: "首页封面" });
    await expect(panel.getByText("已指定照片")).toBeVisible();
    await page.screenshot({ path: info.outputPath("cover-settings.png"), animations: "disabled" });
    const overview = async () => (await page.request.get("/api/public/overview")).json();
    const data = await overview();
    expect(data.photos.map((p: { id: string }) => p.id)).toEqual([first.id, second.id]);
    expect(data.settings.coverUrl).toBe(second.imageUrl);
    await page.goto("/");
    await expect(cover).toHaveAttribute("src", getDisplayImageUrl(second.imageUrl, "cover"));

    await saveAdminData(page, "/api/team-photos/" + second.id, "PATCH", { isActive: false });
    expect((await overview()).settings.coverUrl).toBeNull();
    await expect(saveAdminData(page, "/api/team-settings", "PATCH", { coverUrl: null, coverPhotoId: second.id }))
      .rejects.toThrow("409");
    await page.reload();
    await expect(cover).toHaveAttribute("src", getDisplayImageUrl(first.imageUrl, "cover"));
    await saveAdminData(page, "/api/team-photos/" + second.id, "DELETE");
    expect((await db.teamSetting.findUniqueOrThrow({ where: { id: "default" } })).coverPhotoId).toBeNull();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/team-photos");
    await panel.getByRole("button", { name: "上传封面" }).click();
    await chooseFile(striped);
    await expect(dialog.getByText("裁剪后 1200 × 400")).toBeVisible();
    const frame = dialog.locator(".photo-crop");
    const bounds = (await frame.boundingBox())!;
    const touch = await page.context().newCDPSession(page);
    for (const [index, distance] of [0.1, 0.5, 0.9].entries()) {
      await touch.send("Input.dispatchTouchEvent", { type: index ? "touchMove" : "touchStart",
        touchPoints: [{ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height * distance }] });
    }
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await touch.detach();
    await expect(frame.locator("img")).toHaveCSS("top", "0px");
    await expect(dialog.getByAltText("手机封面预览")).toBeVisible();
    await expect(dialog.getByAltText("电脑封面预览")).toBeVisible();
    await page.screenshot({ path: info.outputPath("mobile-editor.png"), animations: "disabled" });
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const persisted = response("/api/team-settings");
    await dialog.getByRole("button", { name: "保存封面" }).click();
    const dedicated = (await (await persisted).json()).coverUrl;
    await expect(dialog).toBeHidden();
    const stored = await page.request.get(getDisplayImageUrl(dedicated));
    const crop = sharp(await stored.body());
    expect(await crop.metadata()).toMatchObject({ width: 1200, height: 400 });
    expect((await crop.stats()).channels[0].min).toBe(244);
    const standalone = await overview();
    expect(standalone.photos.map((p: { id: string }) => p.id)).toEqual([first.id]);
    expect(standalone.settings.coverUrl).toBe(dedicated);
    await saveAdminData(page, "/api/team-settings", "PATCH", { logoUrl: first.imageUrl });
    expect((await overview()).settings).toMatchObject({ logoUrl: first.imageUrl, coverUrl: dedicated });
    await page.goto("/");
    await expect(cover).toHaveAttribute("src", getDisplayImageUrl(dedicated, "cover"));
    await expect.poll(() => cover.evaluate((el: HTMLImageElement) => el.currentSrc)).toContain("variant=gallery");
    await page.route("**/api/uploads?*", (route) => route.request().url().includes(dedicated.split("/").pop())
      ? route.abort() : route.continue());
    await page.reload();
    await expect(cover).toHaveAttribute("src", getDisplayImageUrl(first.imageUrl, "cover"));
    await page.goto("/team-photos");
    await panel.getByRole("button", { name: "恢复自动" }).click();
    await page.locator(".ant-popconfirm").getByRole("button", { name: "恢复自动" }).click();
    await expect(panel.getByText("自动选择")).toBeVisible();
    expect((await overview()).settings).toMatchObject({ logoUrl: first.imageUrl, coverUrl: null });
    expect(errors).toEqual([]);
  } finally {
    if (before) await db.teamSetting.update({ where: { id: "default" }, data: before });
    else await db.teamSetting.deleteMany({ where: { id: "default" } });
    await db.teamPhoto.deleteMany({ where: { caption: { startsWith: tag + " " } } });
  }
});
