import type { ImageVariant } from "./image-url";

export const imageTypes = {
  "image/jpeg": { extension: ".jpg", format: "jpeg", label: "JPG" },
  "image/png": { extension: ".png", format: "png", label: "PNG" },
  "image/webp": { extension: ".webp", format: "webp", label: "WEBP" },
  "image/gif": { extension: ".gif", format: "gif", label: "GIF" }
} as const;

const stillTypes = ["image/jpeg", "image/png", "image/webp"] as const;
const withGif = [...stillTypes, "image/gif"] as const;

// Leave room for multipart headers even on a reverse proxy with a 1 MiB request limit.
export const teamPhotoChunkSize = 768 * 1024;

export const adminImages = {
  "player-avatar": {
    label: "头像", folder: "players", maxMB: 5, accept: withGif, variants: ["portrait", "avatar"]
  },
  "team-photo": {
    label: "球队照片", folder: "team-photos", maxMB: null, accept: withGif, variants: ["gallery", "cover"]
  },
  "team-logo": {
    label: "球队 Logo", folder: "team-brand", maxMB: 4, accept: stillTypes, variants: ["logo"]
  }
} as const satisfies Record<string, {
  label: string; folder: string; maxMB: number | null;
  accept: readonly (keyof typeof imageTypes)[]; variants: readonly ImageVariant[];
}>;

export type AdminImageKind = keyof typeof adminImages;

export function imageRequirements(kind: AdminImageKind) {
  const { accept, maxMB } = adminImages[kind];
  const formats = accept.map((type) => imageTypes[type].label).join("、");
  return maxMB === null ? `支持 ${formats}` : `支持 ${formats}，最大 ${maxMB}MB`;
}

export function imageInputError(kind: AdminImageKind, file: Pick<File, "type" | "size">) {
  const spec = adminImages[kind];
  if (!spec.accept.some((type) => type === file.type)) return imageRequirements(kind);
  if (!file.size) return "图片为空，请重新选择";
  if (spec.maxMB !== null && file.size > spec.maxMB * 1024 * 1024) return `${spec.label}不能超过 ${spec.maxMB}MB`;
}
