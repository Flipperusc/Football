import { readFile } from "fs/promises";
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
    const file = thumbnail ?? await readFile(filePath);
    return new NextResponse(new Uint8Array(file), {
      headers: {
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
