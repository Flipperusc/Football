import { teamPhotoChunkSize } from "./admin-images";
import { requestJson } from "./client-types";
import type { PhotoCrop } from "./team-photo-crop";

export type PhotoSelection = { file: File; image: HTMLImageElement; crop: PhotoCrop };

async function croppedFile({ file, image, crop }: PhotoSelection) {
  const { left, top, width, height } = crop;
  if (image.naturalWidth === width && image.naturalHeight === height) return file;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器无法裁剪，请使用原图或更换浏览器");
  context.drawImage(image, left, top, width, height, 0, 0, width, height);
  const type = file.type === "image/gif" ? "image/png" : file.type;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.96));
  if (!blob?.size) throw new Error("无法生成裁剪图片，请调整裁剪范围或使用原图");
  return new File([blob], "photo", { type: blob.type });
}

type UploadResult = { url: string } | { uploadId: string; offset: number };

export async function uploadTeamPhoto(selection: PhotoSelection, signal: AbortSignal, progress: (percent: number) => void) {
  const file = await croppedFile(selection);
  let uploadId: string | undefined;
  for (let offset = 0; offset < file.size; offset += teamPhotoChunkSize) {
    const end = Math.min(offset + teamPhotoChunkSize, file.size);
    const body = new FormData();
    if (file.size > teamPhotoChunkSize) {
      body.set("file", file.slice(offset, end, file.type), "photo");
      body.set("total", String(file.size));
      body.set("offset", String(offset));
      if (uploadId) body.set("uploadId", uploadId);
    } else {
      body.set("file", file);
    }
    const result = await requestJson<UploadResult>("/api/uploads/team-photo", { method: "POST", body, signal });
    if ("url" in result) {
      if (end !== file.size) break;
      progress(100);
      return result.url;
    }
    if (result.offset !== end || !result.uploadId) break;
    uploadId = result.uploadId;
    progress(Math.floor(end / file.size * 100));
  }
  throw new Error("照片上传不完整，请重新上传");
}
