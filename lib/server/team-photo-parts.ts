import { randomUUID } from "node:crypto";
import { appendFile, mkdir, readdir, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { teamPhotoChunkSize } from "@/lib/admin-images";
import { getUploadRoot } from "./upload-storage";

const byteCount = z.string().regex(/^\d+$/).pipe(z.coerce.number().int().safe().nonnegative());
const partSchema = z.object({
  offset: byteCount, total: byteCount, uploadId: z.string().uuid().nullable()
});

// Disconnected clients may never send a final part. Keep partial data out of public image folders.
async function removeAbandonedParts(dir: string) {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  for (const name of await readdir(dir)) {
    if (!name.endsWith(".part")) continue;
    const file = path.join(dir, name);
    const info = await stat(file).catch(() => null);
    if (info && info.mtimeMs < cutoff) await unlink(file).catch(() => {});
  }
}

/** Return a private file path only when all bytes have arrived in order. */
export async function receiveTeamPhotoPart(form: FormData, file: File, extension: string) {
  const part = partSchema.safeParse({
    offset: form.get("offset"), total: form.get("total"), uploadId: form.get("uploadId")
  });
  if (!part.success || file.size > teamPhotoChunkSize ||
    (part.data.offset === 0) !== (part.data.uploadId === null) || part.data.offset + file.size > part.data.total) {
    return NextResponse.json({ message: "照片分片信息无效，请重新上传" }, { status: 400 });
  }
  const { offset, total } = part.data;
  const uploadId = part.data.uploadId ?? randomUUID();
  const dir = path.join(getUploadRoot(), ".photo-parts");
  const partial = (size: number) => path.join(dir, `${uploadId}-${total}-${size}${extension}.part`);
  const working = path.join(dir, randomUUID() + ".part");
  if (!offset) {
    await mkdir(dir, { recursive: true });
    await removeAbandonedParts(dir);
  } else {
    // Claim the expected offset atomically. Concurrent or replayed parts cannot append twice.
    try {
      await rename(partial(offset), working);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return NextResponse.json({ message: "照片上传已中断，请重新上传" }, { status: 409 });
    }
  }
  try {
    await appendFile(working, new Uint8Array(await file.arrayBuffer()), { flag: offset ? "a" : "wx" });
    const next = offset + file.size;
    if (next === total) return working;
    await rename(working, partial(next));
    return NextResponse.json({ uploadId, offset: next }, { status: 202 });
  } catch (error) {
    await unlink(working).catch(() => {});
    throw error;
  }
}
