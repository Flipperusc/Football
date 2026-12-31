import { createHash, randomUUID } from "crypto";
import { mkdir, readFile, rename, stat, unlink, writeFile } from "fs/promises";
import path from "path";
import sharp from "sharp";
import type { ImageVariant } from "@/lib/image-url";
import { getUploadRoot } from "./upload-storage";

const sizes: Record<ImageVariant, number> = {
  avatar: 96, portrait: 200, logo: 128, gallery: 640, cover: 1280
};
const pending = new Map<string, Promise<Buffer | null>>();

async function generate(source: string, target: string, variant: ImageVariant) {
  const size = sizes[variant];
  const square = variant === "avatar" || variant === "portrait";
  const image = sharp(source, variant === "cover" || variant === "gallery" ? {} : { limitInputPixels: 64_000_000 });
  if (((await image.metadata()).pages ?? 1) > 1) return null;
  const bytes = await image.rotate()
    .resize(size, size, { fit: square ? "cover" : "inside", withoutEnlargement: true })
    .webp({ quality: 80 }).toBuffer();

  // Publish complete files only, including when several server processes share storage.
  const temp = target + "." + randomUUID();
  try {
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(temp, bytes);
    await rename(temp, target);
  } catch {
    await unlink(temp).catch(() => {});
  }
  return bytes;
}

export async function getThumbnail(source: string, variant: ImageVariant) {
  const info = await stat(source);
  const key = createHash("sha256").update(JSON.stringify([source, info.size, info.mtimeMs, variant])).digest("hex");
  const target = path.join(getUploadRoot(), ".thumbnails", "v1", key + ".webp");
  try {
    return await readFile(target);
  } catch {
    // Both older uploads and newly requested sizes may have no cached copy yet.
    const existing = pending.get(target);
    if (existing) return existing;
    const task = generate(source, target, variant)
      .catch(() => null)
      .finally(() => pending.delete(target));
    pending.set(target, task);
    return task;
  }
}
