import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { getDisplayImageUrl } from "../lib/image-url";
import { saveAdminData, signInAdmin } from "./support/admin";

const db = new PrismaClient({ datasources: { db: { url: process.env.E2E_DATABASE_URL } } });
test.afterAll(() => db.$disconnect());
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

async function swipe(page: Page, direction: "left" | "right") {
  const session = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x: number) =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: 320 }] });
  const start = direction === "left" ? 300 : 80;
  await touch("touchStart", start);
  await touch("touchMove", 190);
  await touch("touchMove", 380 - start);
  await touch("touchEnd", 0);
  await session.detach();
}

test("desktop photo previews fill every row with two to seven photos", async ({ page }) => {
  const photos = Array.from({ length: 7 }, (_, i) => ({ id: "photo-" + i, imageUrl: "/icon.svg", caption: "比赛 " + i }));
  let count = 2;
  await page.route("**/api/public/overview*", route => route.fulfill({ json: {
    seasons: [], players: [], settings: {}, photos: photos.slice(0, count), matches: [], activities: [], stats: []
  } }));
  await page.setViewportSize({ width: 1366, height: 900 });
  for (; count <= 7; count++) {
    if (count === 2) await page.goto("/#gallery");
    else await page.reload();
    const gallery = page.locator(".public-gallery-grid");
    await expect(gallery.locator(".public-gallery-item")).toHaveCount(count);
    const filled = await gallery.evaluate(grid => {
      const { top, bottom, left, right } = grid.getBoundingClientRect();
      const tiles = Array.from(grid.children).map(el => el.getBoundingClientRect());
      const middle = (top + bottom) / 2;
      return [top + 5, middle + 8, bottom - 5].every(y => {
        const row = tiles.filter(rect => rect.top <= y && rect.bottom >= y);
        return row.length && Math.abs(row[0].left - left) < 1 && Math.abs(row[row.length - 1].right - right) < 1;
      });
    });
    expect(filled, "gallery with " + count + " previews").toBe(true);
  }
});

test("gallery works with zero, one, seven and eight photos without removing broken thumbnails", async ({ page }) => {
  const items = Array.from({ length: 8 }, (_, i) => ({
    id: "photo-" + i, caption: "训练 " + (i + 1), imageUrl: "/uploads/team-photos/" + i + ".png"
  }));
  let count = 0;
  await page.route("**/api/public/overview*", route => route.fulfill({ json: {
    seasons: [], players: [], settings: {}, photos: items.slice(0, count), matches: [], activities: [], stats: []
  } }));
  const picture = await sharp({ create: { width: 600, height: 900, channels: 3, background: "#155eef" } }).png().toBuffer();
  await page.route("**/api/uploads?*", route => route.request().url().includes("variant=")
    ? route.fulfill({ status: 404 }) : route.fulfill({ body: picture, contentType: "image/png" }));
  await page.goto("/");
  await expect(page.getByText("球队精彩瞬间正在整理")).toBeVisible();
  await expect(page.locator(".gallery-open")).toHaveCount(0);
  for (count of [1, 7, 8]) {
    await page.reload();
    const all = page.getByRole("button", { name: "查看全部 " + count + " 张" });
    await expect(all).toBeVisible();
    await expect(page.locator("#gallery .gallery-thumbnail")).toHaveCount(Math.min(count, 7));
    await expect(page.locator(".public-gallery-more")).toHaveCount(count > 7 ? 1 : 0);
    await all.click();
    const album = page.getByRole("dialog", { name: /全部照片/ });
    await expect(album.locator(".gallery-thumbnail")).toHaveCount(count);
    await expect(album.locator(".gallery-placeholder").first()).toBeVisible();
    await album.getByRole("button", { name: /查看第 1 张/ }).click();
    const viewer = page.getByRole("dialog", { name: /球队风采/ });
    await expect(viewer.getByRole("link", { name: "保存图片" })).toBeVisible();
    await expect(viewer.getByRole("button", { name: "上一张" })).toHaveCount(count === 1 ? 0 : 1);
    if (count > 1) await expect(viewer.getByRole("button", { name: "上一张" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
    await expect(album.getByRole("button", { name: /查看第 1 张/ })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(album).toBeHidden();
    await expect(all).toBeFocused();
  }
});

test("admin hides one of thirteen photos and a visitor can swipe, recover, and save the current original", async ({ browser, page }, info) => {
  const admin = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const photos: { id: string; imageUrl: string; caption: string }[] = [];
  const files: Buffer[] = [];
  try {
    await signInAdmin(admin);
    for (let i = 0; i <= 12; i++) {
      const file = await sharp({ create: {
        width: i % 2 ? 768 : 1280, height: i % 2 ? 1280 : 768, channels: 3,
        background: { r: 15 + i * 8, g: 70 + i * 10, b: 166 - i * 6 }
      } }).png().toBuffer();
      files.push(file);
      const imageUrl = await admin.evaluate(async (image) => {
        const form = new FormData();
        const blob = await (await fetch("data:image/png;base64," + image)).blob();
        form.append("file", blob, "team.png");
        const upload = await fetch("/api/uploads/team-photo", { method: "POST", body: form });
        if (!upload.ok) throw new Error("Photo upload failed with " + upload.status);
        return (await upload.json()).url;
      }, file.toString("base64"));
      const added = await saveAdminData<typeof photos[number]>(admin, "/api/team-photos", "POST", {
        imageUrl, caption: i ? "冬训合影 " + i : "暂不公开", sortOrder: i
      });
      photos.push(added);
    }
    await admin.goto("/team-photos");
    const hiddenRow = admin.getByRole("row").filter({ has: admin.getByAltText("暂不公开") });
    await hiddenRow.getByRole("switch").click();
    const update = admin.waitForResponse(r => r.url().endsWith("/api/team-photos/" + photos[0].id) && r.request().method() === "PATCH");
    await hiddenRow.getByRole("button", { name: /保\s*存/ }).click();
    expect((await update).ok()).toBeTruthy();
    const overview = await (await page.request.get("/api/public/overview")).json();
    expect(overview.photos.map((photo: { id: string }) => photo.id)).toEqual(photos.slice(1).map(photo => photo.id));
    await page.goto("/");
    await expect(page.getByRole("button", { name: "查看全部 12 张" })).toBeVisible();
    const more = page.getByRole("button", { name: "还有 5 张，查看全部照片" });
    await expect(more).toHaveText("+5");
    await more.click();
    const album = page.getByRole("dialog", { name: /全部照片/ });
    const seventh = album.getByRole("button", { name: /查看第 7 张/ });
    await expect(album.locator(".gallery-thumbnail")).toHaveCount(12);
    await expect(album).not.toContainText("暂不公开");
    await expect(album).toHaveCSS("transform", "none");
    await page.screenshot({ path: info.outputPath("album.png"), animations: "disabled" });
    await album.locator(".gallery-album-grid").evaluate(el => { el.scrollTop = 170; });
    const scrollTop = await album.locator(".gallery-album-grid").evaluate(el => el.scrollTop);
    expect(scrollTop).toBeGreaterThan(0);
    await seventh.click();
    const viewer = page.getByRole("dialog", { name: /球队风采/ });
    const save = viewer.getByRole("link", { name: "保存图片" });
    await expect(viewer).toContainText("7 / 12");
    await expect(viewer).toContainText("冬训合影 7");
    await expect(save).toBeVisible();
    await viewer.getByRole("button", { name: "放大" }).click();
    await swipe(page, "left");
    await expect(viewer).toContainText("7 / 12");
    await viewer.getByRole("button", { name: "还原" }).click();
    await swipe(page, "left");
    await expect(viewer).toContainText("8 / 12");
    await swipe(page, "right");
    await expect(viewer).toContainText("7 / 12");
    await swipe(page, "left");
    const original = getDisplayImageUrl(photos[8].imageUrl);
    await expect(save).toHaveAttribute("href", original);
    await expect(viewer.getByRole("link", { name: "打开原图" })).toHaveAttribute("href", original);
    const pending = page.waitForEvent("download");
    await save.click();
    const bytes = await readFile(await (await pending).path());
    expect(files[8].equals(bytes)).toBe(true);
    expect(await sharp(bytes).metadata()).toMatchObject({ width: 1280, height: 768, format: "png" });
    await page.screenshot({ path: info.outputPath("viewer.png"), animations: "disabled" });
    const ninth = "**" + getDisplayImageUrl(photos[9].imageUrl);
    await page.route(ninth, route => route.fulfill({ status: 404 }));
    await page.keyboard.press("ArrowRight");
    await expect(viewer.getByText("原图加载失败")).toBeVisible();
    await expect(save).toHaveCount(0);
    await expect(viewer.locator(".gallery-stage img")).toHaveCount(0);
    await viewer.getByRole("button", { name: "下一张" }).click();
    await expect(save).toHaveAttribute("href", getDisplayImageUrl(photos[10].imageUrl));
    await page.keyboard.press("ArrowLeft");
    await expect(viewer.getByText("原图加载失败")).toBeVisible();
    await page.unroute(ninth);
    await viewer.getByRole("button", { name: "重新加载" }).click();
    await expect(save).toHaveAttribute("href", getDisplayImageUrl(photos[9].imageUrl));
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
    await expect(viewer).toContainText("12 / 12");
    await expect(viewer.getByRole("button", { name: "下一张" })).toBeDisabled();
    await expect(save).toHaveAttribute("href", getDisplayImageUrl(photos[12].imageUrl));
    for (let i = 11; i >= 7; i--) {
      await swipe(page, "right");
      await expect(viewer).toContainText(i + " / 12");
    }
    for (let i = 8; i <= 12; i++) {
      await swipe(page, "left");
      await expect(viewer).toContainText(i + " / 12");
    }
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
    await expect(seventh).toBeFocused();
    expect(await album.locator(".gallery-album-grid").evaluate(el => el.scrollTop)).toBe(scrollTop);
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.getByRole("button", { name: /查看第 7 张/ }).click();
    await expect(viewer).toContainText("7 / 12");
    await expect(save).toBeVisible();
    await expect(viewer).toHaveCSS("opacity", "1");
    await expect(viewer).toHaveCSS("transform", "none");
    await page.screenshot({ path: info.outputPath("viewer-desktop.png"), animations: "disabled" });
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
    await saveAdminData(admin, "/api/team-photos/" + photos[12].id, "PATCH", { sortOrder: 1 });
    await page.reload();
    await expect(page.locator(".gallery-thumbnail").first()).toContainText("冬训合影 12");
    await saveAdminData(admin, "/api/team-photos/" + photos[12].id, "DELETE");
    await page.reload();
    await expect(page.getByRole("button", { name: "查看全部 11 张" })).toBeVisible();
    await expect(page.locator(".gallery-thumbnail").first()).toContainText("冬训合影 1");
  } finally {
    await admin.close();
    await db.teamPhoto.deleteMany({ where: { id: { in: photos.map(photo => photo.id) } } });
  }
});
