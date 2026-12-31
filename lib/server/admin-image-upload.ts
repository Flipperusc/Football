import { randomUUID } from "node:crypto";
import { rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { adminImages, imageInputError, imageTypes, type AdminImageKind } from "@/lib/admin-images";
import { adminRequiredResponse, hasAdminSession } from "./admin-session";
import { receiveTeamPhotoPart } from "./team-photo-parts";
import { getThumbnail } from "./thumbnails";
import { ensureUploadFolder } from "./upload-storage";

function invalid(message: string) {
  return NextResponse.json({ message }, { status: 400 });
}

export async function uploadAdminImage(request: Request, kind: AdminImageKind) {
  if (!(await hasAdminSession())) return adminRequiredResponse();
  const spec = adminImages[kind];
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return invalid(`请选择${spec.label}图片`);
  const error = imageInputError(kind, file);
  if (error) return invalid(error);

  const type = imageTypes[file.type as keyof typeof imageTypes];
  let staged: string | undefined;
  try {
    if (kind === "team-photo" && form?.has("offset")) {
      const result = await receiveTeamPhotoPart(form, file, type.extension);
      if (typeof result !== "string") return result;
      staged = result;
    }
    // Validate assembled images directly on disk. Keep the decoder's pixel safety guard.
    const input = staged ?? Buffer.from(await file.arrayBuffer());
    const options = kind === "team-photo" ? {} : { limitInputPixels: 64_000_000 };
    const image = await sharp(input, options).metadata().catch(() => null);
    if (!image || image.format !== type.format || !image.width || !image.height) {
      return invalid("图片无法读取或与文件格式不符，请重新选择");
    }
    const dir = await ensureUploadFolder(spec.folder);
    const name = `${Date.now()}-${randomUUID()}${type.extension}`;
    const source = path.join(dir, name);
    if (typeof input === "string") {
      await rename(input, source);
      staged = undefined;
    } else {
      await writeFile(source, input, { flag: "wx" });
    }
    await Promise.allSettled(spec.variants.map((variant) => getThumbnail(source, variant)));
    return NextResponse.json({ url: `/uploads/${spec.folder}/${name}` }, { status: 201 });
  } catch {
    return NextResponse.json({ message: "图片上传失败，请稍后重试" }, { status: 500 });
  } finally {
    if (staged) await unlink(staged).catch(() => {});
  }
}
