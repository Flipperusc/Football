import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const prisma = new PrismaClient({ datasources: { db: { url: process.env.E2E_DATABASE_URL } } });

test.afterAll(async () => { await prisma.$disconnect(); });

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("mobile gallery displays a local thumbnail and falls back to the original animated image", async ({ page }) => {
  const id = randomUUID();
  const folder = path.join(process.env.UPLOAD_DIR || path.join(process.cwd(), "public", "uploads"), "team-photos");
  const jpg = id + ".jpg";
  const gif = id + ".gif";
  // Two one-pixel frames. Animated uploads use their originals, not a static thumbnail.
  const animated = Buffer.from("47494638396101000100800000000000ffffff21f90400010000002c000000000100010000020244010021f90400010000002c00000000010001000002024c01003b", "hex");
  const captions = [id + " photo", id + " animation"];
  const photoIds: string[] = [];
  try {
    await mkdir(folder, { recursive: true });
    await sharp({ create: { width: 800, height: 400, channels: 3, background: "#327bc8" } }).jpeg().toFile(path.join(folder, jpg));
    await writeFile(path.join(folder, gif), animated);

    for (const [i, name] of [jpg, gif].entries()) {
      const row = await prisma.teamPhoto.create({
        data: { imageUrl: "/uploads/team-photos/" + name, caption: captions[i], sortOrder: -1000 + i }
      });
      photoIds.push(row.id);
    }
    await page.goto("/");
    for (const [i, name] of [jpg, gif].entries()) {
      const tile = page.locator(".public-gallery-item").filter({ hasText: captions[i] });
      await tile.scrollIntoViewIfNeeded();
      const image = tile.getByRole("button", { name: captions[i] }).locator("img");
      await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(i === 0 ? 640 : 1);
      const response = await page.request.get("/api/uploads", { params: { path: "team-photos/" + name, variant: "gallery" } });
      expect(response.ok()).toBeTruthy();
      expect(response.headers()["content-type"]).toBe(i === 0 ? "image/webp" : "image/gif");
    }
    await page.locator(".public-gallery-item").filter({ hasText: captions[0] }).click();
    const original = page.getByRole("dialog").getByRole("img", { name: captions[0] });
    await expect.poll(() => original.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(800);
  } finally {
    await prisma.teamPhoto.deleteMany({ where: { id: { in: photoIds } } });
    await Promise.all([jpg, gif].map((name) => unlink(path.join(folder, name)).catch(() => {})));
  }
});
