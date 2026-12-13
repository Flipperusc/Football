import { mkdtemp, readdir, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import sharp from "sharp";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/uploads/route";
import { getDisplayImageUrl } from "@/lib/image-url";
import { ensureUploadFolder } from "@/lib/server/upload-storage";

let root: string;
let source: string;
const load = (query = "") => GET(new Request("http://localhost/api/uploads?path=players%2Ftest.png" + query));

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "football-images-"));
  vi.stubEnv("UPLOAD_DIR", root);
  source = path.join(await ensureUploadFolder("players"), "test.png");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

it("caches a shared WebP thumbnail while preserving original previews", async () => {
  const original = await sharp({ create: { width: 900, height: 700, channels: 3, background: "blue" } }).png().toBuffer();
  await writeFile(source, original);
  const responses = await Promise.all([load("&variant=avatar"), load("&variant=avatar")]);
  expect(responses[0].headers.get("content-type")).toBe("image/webp");
  expect(responses[0].headers.get("cache-control")).toContain("immutable");
  const bytes = Buffer.from(await responses[0].arrayBuffer());
  expect(await sharp(bytes).metadata()).toMatchObject({ width: 96, height: 96 });
  expect(Buffer.from(await responses[1].arrayBuffer())).toEqual(bytes);
  expect(await readdir(path.join(root, ".thumbnails", "v1"))).toHaveLength(1);
  expect(Buffer.from(await (await load()).arrayBuffer()).equals(original)).toBe(true);
  await writeFile(source, "invalid");
  expect((await load("&variant=avatar")).headers.get("content-type")).toBe("image/png");
});

it("only transforms local uploads at supported sizes", async () => {
  expect(getDisplayImageUrl("/uploads/players/test.png", "avatar")).toBe("/api/uploads?path=players%2Ftest.png&variant=avatar");
  expect(getDisplayImageUrl("https://example.com/a.jpg", "cover")).toBe("https://example.com/a.jpg");
  expect((await load("&variant=avatar")).status).toBe(404);
  await writeFile(source, "invalid");
  expect((await load("&variant=8000")).status).toBe(404);
});
