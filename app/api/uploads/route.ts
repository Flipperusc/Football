import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import path from "path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { imageVariants } from "@/lib/image-url";
import { getThumbnail } from "@/lib/server/thumbnails";
import { getSafeUploadFilePath, uploadContentTypes } from "@/lib/server/upload-storage";

export const runtime = "nodejs";
const variantSchema = z.enum(imageVariants).nullable();

function notFound() {
  return NextResponse.json({ message: "Image not found" }, { status: 404 });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const variant = variantSchema.safeParse(searchParams.get("variant"));
  if (!variant.success) return notFound();
  const filePath = getSafeUploadFilePath(searchParams.get("path"));
  if (!filePath) return notFound();

  const extension = path.extname(filePath).toLowerCase();
  const contentType = uploadContentTypes.get(extension);
  if (!contentType) return notFound();

  try {
    const thumbnail = variant.data ? await getThumbnail(filePath, variant.data) : null;
    const info = thumbnail ? null : await stat(filePath);
    if (info && !info.isFile()) return notFound();
    const body = thumbnail ? new Uint8Array(thumbnail) : Readable.toWeb(createReadStream(filePath)) as ReadableStream;
    return new NextResponse(body, {
      headers: {
        "Content-Length": String(thumbnail?.length ?? info?.size),
        "Content-Type": thumbnail ? "image/webp" : contentType,
        "Cache-Control": variant.data && !thumbnail ? "public, max-age=300" : "public, max-age=31536000, immutable"
      }
    });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR" || code === "EISDIR") return notFound();
    throw error;
  }
}
