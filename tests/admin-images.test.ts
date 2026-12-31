import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { imageInputError, imageRequirements, teamPhotoChunkSize, type AdminImageKind } from "@/lib/admin-images";

const session = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server/admin-session", () => ({
  hasAdminSession: session, adminRequiredResponse: () => new Response(null, { status: 401 })
}));
import { uploadAdminImage } from "@/lib/server/admin-image-upload";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "football-admin-images-"));
  vi.stubEnv("UPLOAD_DIR", root);
  session.mockResolvedValue(true);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

function upload(kind: AdminImageKind, data: Buffer, type: string) {
  const form = new FormData();
  form.set("file", new Blob([new Uint8Array(data)], { type }), "admin.png");
  return uploadAdminImage(new Request("http://localhost/api/uploads/" + kind, { method: "POST", body: form }), kind);
}

describe("admin image uploads", () => {
  it.each([
    ["team-logo", "team-brand", 4, 1], ["team-photo", "team-photos", null, 2], ["player-avatar", "players", 5, 2]
  ] as const)("stores the original and primes the correct thumbnails for %s", async (kind, folder, limit, variants) => {
    const bytes = await sharp({ create: { width: 160, height: 120, channels: 3, background: "green" } }).png().toBuffer();
    const response = await upload(kind, bytes, "image/png");
    expect(response.status).toBe(201);
    const { url } = await response.json();
    expect(url.startsWith("/uploads/" + folder + "/")).toBe(true);
    expect(await readFile(path.join(root, folder, path.basename(url)))).toEqual(bytes);
    expect(await readdir(path.join(root, ".thumbnails", "v1"))).toHaveLength(variants);
    if (limit === null) {
      expect(imageInputError(kind, { size: Number.MAX_SAFE_INTEGER, type: "image/png" })).toBeUndefined();
      expect(imageRequirements(kind)).not.toContain("MB");
    } else {
      expect(imageInputError(kind, { size: limit * 1024 * 1024, type: "image/png" })).toBeUndefined();
      expect(imageInputError(kind, { size: limit * 1024 * 1024 + 1, type: "image/png" })).toContain(limit + "MB");
    }
  });

  it("does not write empty, corrupt, mislabeled or unauthenticated files", async () => {
    const png = await sharp({ create: { width: 80, height: 80, channels: 3, background: "blue" } }).png().toBuffer();
    expect((await upload("team-logo", Buffer.alloc(0), "image/png")).status).toBe(400);
    expect((await upload("player-avatar", Buffer.from("text"), "image/png")).status).toBe(400);
    expect((await upload("team-photo", png, "image/jpeg")).status).toBe(400);
    expect((await upload("team-logo", png, "image/gif")).status).toBe(400);
    session.mockResolvedValue(false);
    expect((await upload("team-logo", png, "image/png")).status).toBe(401);
    expect(await readdir(root)).toEqual([]);
  });
});

function part(bytes: Buffer, total: number, offset: number, uploadId?: string) {
  const form = new FormData();
  form.set("file", new Blob([new Uint8Array(bytes)], { type: "image/png" }), "part");
  form.set("offset", String(offset));
  form.set("total", String(total));
  if (uploadId) form.set("uploadId", uploadId);
  return uploadAdminImage(new Request("http://localhost/api/uploads/team-photo", { method: "POST", body: form }), "team-photo");
}

it("accepts a photo above 8 MiB and publishes exactly the original bytes after the final part", async () => {
  const bytes = await sharp({ create: { width: 2048, height: 1536, channels: 3, background: "green" } })
    .png({ compressionLevel: 0 }).toBuffer();
  expect(bytes.length).toBeGreaterThan(8 * 1024 * 1024);
  expect((await upload("team-photo", bytes, "image/png")).status).toBe(201);
  let uploadId: string | undefined;
  for (let pos = 0; pos < bytes.length; pos += teamPhotoChunkSize) {
    const end = Math.min(pos + teamPhotoChunkSize, bytes.length);
    const response = await part(bytes.subarray(pos, end), bytes.length, pos, uploadId);
    const result = await response.json();
    if (end === bytes.length) {
      expect(response.status).toBe(201);
      expect((await readFile(path.join(root, "team-photos", path.basename(result.url)))).equals(bytes)).toBe(true);
    } else {
      expect(response.status).toBe(202);
      expect(result.offset).toBe(end);
      expect(await readdir(path.join(root, "team-photos"))).toHaveLength(1);
      uploadId = result.uploadId;
    }
  }
  expect(await readdir(path.join(root, ".photo-parts"))).toEqual([]);
}, 15_000);

it("rejects unsafe or out-of-order parts and discards invalid assembled data", async () => {
  const bytes = Buffer.from("bad");
  session.mockResolvedValueOnce(false);
  expect((await part(bytes, 9, 0)).status).toBe(401);
  expect((await part(bytes, 9, 3, "../unsafe")).status).toBe(400);
  const { uploadId } = await (await part(bytes, 9, 0)).json();
  expect((await part(bytes, 9, 6, uploadId)).status).toBe(409);
  expect((await part(bytes, 12, 3, uploadId)).status).toBe(409);
  expect((await part(bytes, 9, 3, uploadId)).status).toBe(202);
  expect((await part(bytes, 9, 3, uploadId)).status).toBe(409);
  expect((await part(bytes, 9, 6, uploadId)).status).toBe(400);
  expect(await readdir(root)).toEqual([".photo-parts"]);
  expect(await readdir(path.join(root, ".photo-parts"))).toEqual([]);
});
